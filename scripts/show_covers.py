"""Covers of the coming resident shows for "Coming up" on the homepage (Dragan, 09.12.2026: every resident show is
uploaded with a cover, so Coming up should always show it). Since 26.12.2026 the homepage shows the resident page photo
first when the DJ has a visible page (covers are for the player); this list serves guests and everyone else.

RadioKing's public "next" list only reaches about 2 hours ahead, so for the days after that the cover comes from the
sheet "4. Resident Upload" (column H, the cover the DJ uploaded with the show; read via mixcloud_archive.Mixcloud.sheet).
Each cover of a show between today and next Monday is copied once into Firebase Storage under photos/covers/ (the
photos/ path is public, see storage.rules) with a download token, and the list {"YYYY-MM-DDTHH:MM": url} (Ibiza time)
goes to the public Firestore document public/covers. The homepage looks up a slot's start there.
Only the image and the air time are published: no names, e-mails or other details from the sheet.

Every show in Coming up gets a picture (Dragan, 19.12.2026: "endlich dauerhaft lösen"). For each slot of the calendar
between today and next Monday, in this order:
  1. the cover uploaded for exactly that air time (sheet above),
  2. a cover the same DJ uploaded for that day at another time (DJ typed a wrong time; the calendar is the law),
  3. guests: the portrait sent in with the mix (Firestore "guests": booked for that air time, else same e-mail,
     Instagram handle or DJ name; else the newest row in "3. Guest Submissions", column N),
then "<key>|f" entries, which the homepage only uses when the DJ has no visible resident page with a photo:
  4. the newest cover this DJ uploaded for an earlier show,
  5. a portrait the DJ once sent in as a guest,
  6. the resident page photo (photos/<slug>.jpg) found by the Instagram handle of the booking (calendar names such as
     "Bookings Yugothebishop" do not match the page name), unless that page is hidden for a weak photo.
The calendar events come from sync_calendar.py (same run). Slots still without a picture are printed in the log.
"""
import datetime as dt, json, os, re, unicodedata, uuid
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

    def run(self, events=None):
        if not archive_drive.Archive.connect(self):
            return "covers: not connected"
        now = dt.datetime.now(TZ); today = now.date()
        last = today + dt.timedelta(days=7 - today.weekday() + 1)  # up to and including next Monday, like the schedule
        old = json.loads((self.get("public/covers") or {}).get("json") or "{}")
        out, new = {}, 0

        def put(key, cid):
            nonlocal new
            url = _DONE.get(cid) or next((u for k, u in old.items() if k == key and cid in u), "")
            if not url:
                try:
                    url = self.copy(cid, key.replace("|", "")); new += 1
                except Exception as e:
                    print(f"covers: {key} not copied: {e}")
            if url:
                _DONE[cid] = url
                out[key] = url
            return bool(url)

        rows = list(self.sheet().values())
        for row in rows:  # 1. the cover uploaded for that air time; a later row (re-upload) for the same air time wins
            day, time, cid = row.get("day"), row.get("time"), row.get("cover")
            if day and time and cid and today.isoformat() <= day <= last.isoformat():
                put(f"{day}T{time}", cid)
        missing = []
        for e in events or []:
            st = (e.get("start") or {}).get("dateTime")
            if e.get("status") == "cancelled" or not st:
                continue
            a = dt.datetime.fromisoformat(st).astimezone(TZ)
            if not (today <= a.date() <= last) or a < now - dt.timedelta(hours=1):
                continue
            key, who = a.strftime("%Y-%m-%dT%H:%M"), who_of(e)
            if key in out:
                continue
            mine = [r for r in rows if r.get("cover") and who["name"] and nkey(r.get("dj")) == who["name"]]
            same = [r for r in mine if r.get("day") == key[:10]]
            if same and put(key, same[-1]["cover"]):  # 2. same DJ, same day, other time
                continue
            cid = self.portrait(who, key)
            guest = re.search(r"guest|supporter", e.get("description", "") or "", re.I) and not re.search(r"resident", e.get("description", "") or "", re.I)
            if guest and cid and put(key, cid):  # 3. guest portrait
                continue
            earlier = sorted((r for r in mine if (r.get("day") or "") < key[:10]), key=lambda r: (r.get("day") or "", r.get("time") or ""))
            if earlier and put(key + "|f", earlier[-1]["cover"]):  # 4. older show cover
                continue
            if cid and put(key + "|f", cid):  # 5. portrait from an earlier guest show
                continue
            page = self.page_photo(who)
            if page:  # 6. resident page photo found by handle
                out[key + "|f"] = page
                continue
            missing.append(f"{key} {e.get('summary', '')}")
        if missing:
            print("covers: no picture yet (homepage shows the resident page photo if there is one, else the logo):", "; ".join(missing))
        data = json.dumps(dict(sorted(out.items())), ensure_ascii=False)
        if data != json.dumps(dict(sorted(old.items())), ensure_ascii=False):
            self.patch("public/covers", {"json": data})
        return f"covers: {len(out)} pictures, {new} new"

    def guests(self):
        if not hasattr(self, "_guests"):
            self._guests = []
            try:
                r = self.s.post(self.fs + ":runQuery", json={"structuredQuery": {"from": [{"collectionId": "guests"}]}}, timeout=60)
                r.raise_for_status()
                g = [{k: archive_drive._val(v) for k, v in d["document"].get("fields", {}).items()} for d in r.json() if d.get("document")]
                g = [x for x in g if x.get("status") != "declined" and photo_id(x)]
                self._guests = sorted(g, key=lambda x: str(x.get("t") or ""), reverse=True)  # newest first
            except Exception as e:
                print("covers: guests not readable:", e)
        return self._guests

    def guest_sheet(self):
        """[(name key, handle, {e-mails}, Drive id of the portrait)] from "3. Guest Submissions", oldest row first."""
        if not hasattr(self, "_gs"):
            self._gs = []
            try:
                conf = self.get("config/drive") or {}
                sid = conf.get("guestSheetId") or archive_drive.GUEST_SHEET_ID
                tab = conf.get("guestSheetTab") or archive_drive.SHEET_TAB
                r = self.g.get(f"{archive_drive.SHEETS}/v4/spreadsheets/{sid}/values/'{tab}'!A:N", timeout=90); r.raise_for_status()
                for v in r.json().get("values", []):
                    v = (v + [""] * 14)[:14]
                    cid = photo_id({"photoLink": v[13]})
                    if cid:
                        self._gs.append((nkey(v[5]), handle(v[4]), {v[1].strip().lower(), v[8].strip().lower()} - {""}, cid))
            except Exception as e:
                print("covers: guest sheet not readable:", e)
        return self._gs

    def portrait(self, who, key=""):
        """Drive id of a portrait this DJ sent in as a guest, or ""."""
        day, hm = (key.split("T") + [""])[:2] if key else ("", "")
        g = self.guests()
        hit = (key and next((x for x in g if x.get("airDate") == day and (x.get("airTime") or "")[:5] == hm), None)) \
            or next((x for x in g if (x.get("email") or "").lower() in who["emails"]), None) \
            or next((x for x in g if who["handle"] and handle(x.get("instagram")) == who["handle"]), None) \
            or next((x for x in g if who["name"] and nkey(x.get("name")) == who["name"]), None)
        if hit:
            return photo_id(hit)
        for n, h, mails, cid in reversed(self.guest_sheet()):
            if mails & who["emails"] or (who["handle"] and h == who["handle"]) or (who["name"] and n == who["name"]):
                return cid
        return ""

    def page_photo(self, who):
        """Site path of the resident page photo, found by the booking's Instagram handle (or name), or ""."""
        if not hasattr(self, "_pages"):
            root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
            load = lambda f, d: json.load(open(os.path.join(root, f), encoding="utf-8")) if os.path.exists(os.path.join(root, f)) else d
            ig = {**load("residents-instagram.json", {}), **load("residents-instagram-manual.json", {})}
            hidden = load("photo-hidden.json", {})
            self._pages = [(r["slug"], nkey(r.get("name")), handle(ig.get(r["slug"])), r.get("photo") or "")
                           for r in load("residents.json", []) if r.get("photo") and r.get("slug") not in hidden]
        hit = next((p for p in self._pages if who["handle"] and p[2] == who["handle"]), None) \
            or next((p for p in self._pages if who["name"] and p[1] == who["name"]), None)
        return hit[3] if hit and re.fullmatch(r"[a-z0-9/_.-]+", hit[3], re.I) else ""


def who_of(e):
    """Identity of a calendar event: name key, Instagram handle, e-mails (only used here, never published)."""
    desc = e.get("description", "") or ""
    h = re.search(r"instagram\.com/([A-Za-z0-9_.]+)", desc) or re.search(r"(?m)^@([A-Za-z0-9_.]+)\s*$", desc)
    return {"name": nkey(e.get("summary")), "handle": (h.group(1).lower().rstrip(".") if h else ""),
            "emails": {m.lower() for m in re.findall(r"[\w.+-]+@[\w-]+\.[\w.-]+", desc)}}


def handle(x):
    x = str(x or "").strip()
    m = re.search(r"instagram\.com/([A-Za-z0-9_.]+)", x)
    return (m.group(1) if m else x.lstrip("@").split("?")[0].strip("/ ")).lower().rstrip(".")


def nkey(x):
    """Name key like the homepage's: no case, accents, dots or spaces, no leading "DJ"."""
    k = re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", str(x or "")).encode("ascii", "ignore").decode().lower())
    return re.sub(r"^dj", "", k) or k


def photo_id(g):
    m = re.search(r"(?:id=|/d/)([\w-]{20,})", g.get("photoLink") or "")
    return g.get("photoDriveId") or (m.group(1) if m else "")


def run(s, project, events=None):
    return Covers(s, project).run(events)
