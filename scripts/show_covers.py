"""Covers of the coming resident shows for "Coming up" on the homepage (Dragan, 09.12.2026: every resident show is
uploaded with a cover, so Coming up should always show it).

RadioKing's public "next" list only reaches about 2 hours ahead, so for the days after that the cover comes from the
sheets: residents from "4. Resident Upload" (column H, the cover the DJ uploaded with the show; read via
mixcloud_archive.Mixcloud.sheet), guests and supporters from "3. Guest Submissions" (column N, the DJ photo).
Each calendar show (public/schedule) gets the cover of the same DJ, see Covers.pick. Each cover of a show between today and next Monday is copied once into Firebase Storage under photos/covers/ (the
photos/ path is public, see storage.rules) with a download token, and the list {"YYYY-MM-DDTHH:MM": url} (Ibiza time)
goes to the public Firestore document public/covers. The homepage looks up a slot's start there.
Only the image and the air time are published: no names, e-mails or other details from the sheet.
"""
import datetime as dt, json, re, unicodedata, uuid
import requests
import archive_drive
import mixcloud_archive

TZ = mixcloud_archive.TZ
MAX_BYTES = 10 * 1024 * 1024
_DONE = {}  # Drive id of a cover -> public URL (this job's memory; the list in public/covers survives restarts)
_guests = {"t": None, "rows": []}
GUEST_MINUTES = 15  # how long the guest sheet is reused
MAX_DAYS = 10  # a resident upload counts for a show up to this many days from the date typed in the sheet
_fid = lambda x: (re.search(r"(?:id=|/d/)([\w-]{20,})", x or "") or [None, None])[1]


def nkey(x):
    """A DJ name for matching, like the homepage's nkey(): no case, accents, dots or spaces, no leading "DJ"."""
    k = re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", str(x or "")).encode("ascii", "ignore").decode().lower())
    return re.sub(r"^dj", "", k) or k


def same_dj(a, b):
    """Same DJ: equal keys, or one starts with the other (e.g. "KHAERIS" and "KHAERIS feat. by St:rM", "Dj G.I.O." and "DJ G.I.O.  Giovanni")."""
    return bool(a and b) and (a == b or (min(len(a), len(b)) >= 3 and (a.startswith(b) or b.startswith(a))))


class Covers(mixcloud_archive.Mixcloud):
    def public_url(self, path, token):
        return (f"https://firebasestorage.googleapis.com/v0/b/{archive_drive.BUCKET}/o/"
                f"{requests.utils.quote(path, safe='')}?alt=media&token={token}")

    def copy(self, cid, key):
        """Copies the Drive image cid into photos/covers/<key>-<cid>.<ext>; returns its public URL or ""."""
        m = self.g.get(f"{archive_drive.DRIVE}/drive/v3/files/{cid}", params={"fields": "mimeType,size", "supportsAllDrives": "true"}, timeout=30)
        m.raise_for_status(); m = m.json()
        mime = m.get("mimeType", "")
        if not mime.startswith("image/") or mime in ("image/heic", "image/heif") or int(m.get("size") or 0) > MAX_BYTES:  # browsers show no HEIC
            return ""
        b = self.g.get(f"{archive_drive.DRIVE}/drive/v3/files/{cid}", params={"alt": "media", "supportsAllDrives": "true"}, timeout=60)
        b.raise_for_status()
        ext = {"image/png": "png", "image/webp": "webp", "image/gif": "gif"}.get(mime, "jpg")
        path, token = f"photos/covers/{key.replace(':', '')}-{cid}.{ext}", str(uuid.uuid4())
        up = self.s.post(f"{archive_drive.GCS}/upload/storage/v1/b/{archive_drive.BUCKET}/o", params={"uploadType": "multipart"},
                         files={"meta": (None, json.dumps({"name": path, "contentType": mime, "cacheControl": "public, max-age=604800",
                                                           "metadata": {"firebaseStorageDownloadTokens": token}}), "application/json"),
                                "file": (None, b.content, mime)}, timeout=60)
        up.raise_for_status()
        return self.public_url(path, token)

    def guest_rows(self):
        """[{"dj", "ig", "cover"}] from "3. Guest Submissions", in sheet order: F DJ name, E Instagram, N the DJ photo
        (the picture of the guest's poster). Guest rows carry no air date: the calendar alone says when a guest plays."""
        now = dt.datetime.now(TZ)
        if _guests["t"] and now - _guests["t"] < dt.timedelta(minutes=GUEST_MINUTES):
            return _guests["rows"]
        conf = self.get("config/drive") or {}
        sheet = conf.get("guestSheetId") or archive_drive.GUEST_SHEET_ID
        tab = "'" + (conf.get("guestSheetTab") or archive_drive.SHEET_TAB) + "'"
        try:
            r = self.g.get(f"{archive_drive.SHEETS}/v4/spreadsheets/{sheet}/values/{tab}!A:N", timeout=60); r.raise_for_status()
        except Exception as e:
            print("covers: the guest sheet is not readable:", e)
            return _guests["rows"]
        out = []
        for row in r.json().get("values", [])[1:]:
            row = (row + [""] * 14)[:14]
            cid = _fid(row[13])
            if cid and row[5].strip():
                out.append({"dj": row[5].strip(), "ig": row[4].strip(), "cover": cid})
        _guests.update(t=now, rows=out)
        return out

    def slots(self, today, last):
        """The calendar's shows from today to next Monday (public/schedule, written by sync_calendar.py): the calendar is
        the law for who plays when (Dragan), so covers are looked up for these slots, not for the date a DJ typed in a sheet."""
        try:
            sched = json.loads((self.get("public/schedule") or {}).get("json") or "{}")
        except ValueError:
            return []
        return [x for x in sched.get("slots", []) if x.get("name") and x.get("start")
                and today.isoformat() <= x["start"][:10] <= last.isoformat()]

    @staticmethod
    def pick(slot, res_rows, guest_rows):
        """Drive id of the cover for one calendar slot, or "". Matched by DJ name, never by time alone: before 14.12.2026
        the cover was keyed by the day and time in "4. Resident Upload", so a show whose sheet date differed from the
        calendar got no cover (or the cover of whoever else had that sheet time), and guests (sheet "3. Guest Submissions",
        no air date) never got one.
        1. a resident upload of that DJ for this air time or the nearest day within MAX_DAYS (a later row wins a tie),
        2. else the latest guest/supporter submission of that DJ with a photo."""
        k, key = nkey(slot["name"]), slot["start"][:16]
        day = dt.date.fromisoformat(key[:10])
        best, rank = "", None
        for i, row in enumerate(res_rows):
            if not (row.get("cover") and row.get("day") and same_dj(k, nkey(row.get("dj")))):
                continue
            try:
                gap = abs((dt.date.fromisoformat(row["day"]) - day).days)
            except ValueError:
                continue
            if gap > MAX_DAYS:
                continue
            r = (0 if f"{row['day']}T{row.get('time')}" == key else 1, gap, -i)
            if rank is None or r < rank:
                best, rank = row["cover"], r
        if best:
            return best
        ig = nkey(slot.get("instagram") or "")
        for row in reversed(guest_rows):
            if same_dj(k, nkey(row["dj"])) or (ig and nkey(row["ig"].rstrip("/").rsplit("/", 1)[-1]) == ig):
                return row["cover"]
        return ""

    def run(self):
        if not archive_drive.Archive.connect(self):
            return "covers: not connected"
        today = dt.datetime.now(TZ).date()
        last = today + dt.timedelta(days=7 - today.weekday() + 1)  # up to and including next Monday, like the schedule
        old = json.loads((self.get("public/covers") or {}).get("json") or "{}")
        res_rows, guest_rows = list(self.sheet().values()), self.guest_rows()
        out, new, missing = {}, 0, []
        for slot in self.slots(today, last):
            key, cid = slot["start"][:16], self.pick(slot, res_rows, guest_rows)
            if not cid:
                missing.append(f"{key} {slot['name']}")
                continue
            url = _DONE.get(cid) or next((u for k, u in old.items() if k == key and cid in u), "")
            if not url:
                try:
                    url = self.copy(cid, key); new += 1
                except Exception as e:
                    print(f"covers: {key} not copied: {e}")
                    continue
            if url:
                _DONE[cid] = url
                out[key] = url
        data = json.dumps(dict(sorted(out.items())), ensure_ascii=False)
        if data != json.dumps(dict(sorted(old.items())), ensure_ascii=False):
            self.patch("public/covers", {"json": data})
        return f"covers: {len(out)} shows, {new} new" + (f", no cover: {', '.join(missing)}" if missing else "")


def run(s, project):
    return Covers(s, project).run()
