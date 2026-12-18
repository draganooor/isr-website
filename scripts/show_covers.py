"""Covers of the coming resident shows for "Coming up" on the homepage (Dragan, 09.12.2026: every resident show is
uploaded with a cover, so Coming up should always show it).

RadioKing's public "next" list only reaches about 2 hours ahead, so for the days after that the cover comes from the
sheet "4. Resident Upload" (column H, the cover the DJ uploaded with the show; read via mixcloud_archive.Mixcloud.sheet).
Each cover of a show between today and next Monday is copied once into Firebase Storage under photos/covers/ (the
photos/ path is public, see storage.rules) with a download token, and the list {"YYYY-MM-DDTHH:MM": url} (Ibiza time)
goes to the public Firestore document public/covers. The homepage looks up a slot's start there.
Only the image and the air time are published: no names, e-mails or other details from the sheet.

Guest shows have no row in that sheet, so a guest slot of the public schedule (public/schedule, type "Guest") gets the
portrait the guest sent in with the mix (Firestore "guests", Drive id in photoDriveId/photoLink): first the guest booked
for exactly that air time, else the newest guest whose DJ name is the calendar name, else the newest row of that name in
"3. Guest Submissions" (column N). Dragan, 18.12.2026: the guest MMZ showed only the station logo.
"""
import datetime as dt, json, re, unicodedata, uuid
import requests
import archive_drive
import mixcloud_archive

TZ = mixcloud_archive.TZ
MAX_BYTES = 10 * 1024 * 1024
_DONE = {}  # Drive id of a cover -> public URL (this job's memory; the list in public/covers survives restarts)


class Covers(mixcloud_archive.Mixcloud):
    def public_url(self, path, token):
        return (f"https://firebasestorage.googleapis.com/v0/b/{archive_drive.BUCKET}/o/"
                f"{requests.utils.quote(path, safe='')}?alt=media&token={token}")

    def copy(self, cid, key):
        """Copies the Drive image cid into photos/covers/<key>-<cid>.<ext>; returns its public URL or ""."""
        m = self.g.get(f"{archive_drive.DRIVE}/drive/v3/files/{cid}", params={"fields": "mimeType,size", "supportsAllDrives": "true"}, timeout=30)
        m.raise_for_status(); m = m.json()
        mime = m.get("mimeType", "")
        if not mime.startswith("image/") or mime in ("image/heic", "image/heif") or int(m.get("size") or 0) > MAX_BYTES:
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

    def run(self):
        if not archive_drive.Archive.connect(self):
            return "covers: not connected"
        today = dt.datetime.now(TZ).date()
        last = today + dt.timedelta(days=7 - today.weekday() + 1)  # up to and including next Monday, like the schedule
        old = json.loads((self.get("public/covers") or {}).get("json") or "{}")
        out, new = {}, 0
        for row in self.sheet().values():
            day, time, cid = row.get("day"), row.get("time"), row.get("cover")
            if not (day and time and cid) or not (today.isoformat() <= day <= last.isoformat()):
                continue
            key = f"{day}T{time}"
            url = _DONE.get(cid) or next((u for k, u in old.items() if k == key and cid in u), "")
            if not url:
                try:
                    url = self.copy(cid, key); new += 1
                except Exception as e:
                    print(f"covers: {key} not copied: {e}")
                    continue
            if url:
                _DONE[cid] = url
                out[key] = url  # a later row (re-upload) for the same air time wins
        for key, cid in self.guest_covers(today, last, set(out)):
            url = _DONE.get(cid) or next((u for k, u in old.items() if k == key and cid in u), "")
            if not url:
                try:
                    url = self.copy(cid, key); new += 1
                except Exception as e:
                    print(f"covers: guest {key} not copied: {e}")
                    continue
            if url:
                _DONE[cid] = url
                out[key] = url
        data = json.dumps(dict(sorted(out.items())), ensure_ascii=False)
        if data != json.dumps(dict(sorted(old.items())), ensure_ascii=False):
            self.patch("public/covers", {"json": data})
        return f"covers: {len(out)} shows, {new} new"

    def guest_covers(self, today, last, have):
        """[(air time "YYYY-MM-DDTHH:MM", Drive id of the guest's portrait)] for guest slots between today and next Monday
        that have no cover yet."""
        try:
            slots = json.loads((self.get("public/schedule") or {}).get("json") or "{}").get("slots") or []
        except Exception:
            return []
        want = [(x["start"][:16], x.get("name") or "") for x in slots if (x.get("type") or "").lower() == "guest"
                and today.isoformat() <= (x.get("start") or "")[:10] <= last.isoformat() and x["start"][:16] not in have]
        if not want:
            return []
        r = self.s.post(self.fs + ":runQuery", json={"structuredQuery": {"from": [{"collectionId": "guests"}]}}, timeout=60)
        r.raise_for_status()
        guests = [{k: archive_drive._val(v) for k, v in d["document"].get("fields", {}).items()} for d in r.json() if d.get("document")]
        guests = [g for g in guests if g.get("status") != "declined" and photo_id(g)]
        guests.sort(key=lambda g: str(g.get("t") or ""), reverse=True)  # newest first
        out = []
        for key, name in want:
            day, hm = key.split("T")
            g = next((g for g in guests if g.get("airDate") == day and (g.get("airTime") or "")[:5] == hm), None) \
                or next((g for g in guests if nkey(g.get("name")) and nkey(g.get("name")) == nkey(name)), None)
            cid = photo_id(g) if g else self.sheet_photo(name)
            if cid:
                out.append((key, cid))
        return out

    def sheet_photo(self, name):
        """Portrait of a guest only handled in "3. Guest Submissions" (old way, no document in "guests"): the newest row
        whose DJ name (column F) is the calendar name, photo link in column N."""
        if not hasattr(self, "_gs"):
            self._gs = []
            try:
                conf = self.get("config/drive") or {}
                sid = conf.get("guestSheetId") or archive_drive.GUEST_SHEET_ID
                tab = conf.get("guestSheetTab") or archive_drive.SHEET_TAB
                r = self.g.get(f"{archive_drive.SHEETS}/v4/spreadsheets/{sid}/values/'{tab}'!F:N", timeout=60); r.raise_for_status()
                self._gs = [(nkey(v[0]), photo_id({"photoLink": v[8]})) for v in r.json().get("values", []) if len(v) > 8]
            except Exception as e:
                print("covers: guest sheet not readable:", e)
        k = nkey(name)
        return next((cid for n, cid in reversed(self._gs) if k and n == k and cid), "")


def nkey(x):
    """Name key like the homepage's: no case, accents, dots or spaces, no leading "DJ"."""
    k = re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", str(x or "")).encode("ascii", "ignore").decode().lower())
    return re.sub(r"^dj", "", k) or k


def photo_id(g):
    m = re.search(r"(?:id=|/d/)([\w-]{20,})", g.get("photoLink") or "")
    return g.get("photoDriveId") or (m.group(1) if m else "")


def run(s, project):
    return Covers(s, project).run()
