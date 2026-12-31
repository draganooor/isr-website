"""Copies every show upload from the resident area into ISR's Google Drive and its resident sheet.

Runs inside the calendar sync loop (every 5 minutes, see sync_calendar.py), and keeps ISR's old
Google Form places, so everything is found where it always was:
1. The mix goes into the Drive folder "RE MP3 File", named by its air date and time (Ibiza time):
   "2026-12-11_0600_DJ-Name_Show-title.mp3". The DJ's portrait photo goes into "RE Mix-Cover", and
   so does the cover: the one the DJ sent (optional), else the main photo of their page (Archive.cover_of).
2. Each show gets a row in the sheet "4. Resident Upload" with the same columns the form filled
   (time stamp, DJ name, mix name, broadcasting day and time, MP3 link, cover link, e-mail), plus
   the caption and a status in columns L and M ("Neu", then "Programmiert" once ISR marks the
   show as aired on the admin page).
3. Guest DJs (from /guest) are copied once they have an air date (booked in Koalendar): mix and
   portrait into the old "Guest submissions" form folders, named the same way, and one row in
   "3. Guest Submissions" with the form's columns, plus air date, caption and status in Q–S.
3a. Booked guests send caption + portrait for their Instagram post in Mission Control (guestPromo/{gid}, since the old
   "Guest Promotion" Google Form closed on 19.12.2026): one row in "1. Guest Promotion" in that form's columns (see
   Archive.guest_promotion), read by the poster run like every form row.
3b. Each new show with a caption also gets a row in "2. Resident Promotion" (the old promotion form's sheet, read by
   ISR's hourly poster run), with the post time the resident chose (column J, Ibiza time; empty = standard,
   3 days before the show at the show time), the portrait photo (K) and "Mission Control" (L). See Archive.promotion.
   Shows from the old Google Form (status "form") get such a row too, and later captions/photos from Mission Control
   are written into it (Archive.promotion_more).
4. Residents' rotation tracks (tab "Your Tracks") are copied once ISR accepts them, into the folders and the sheet of the
   old "Releases" Google Form (see Archive.tracks).
5. Mixcloud and SoundCloud: shows ticked for them in the show upload (Archive.from_shows, after they aired), requests from
   the tabs "Mixcloud" / "SoundCloud" (Archive.publish), and hiding them when a residency ends (Archive.visibility).
The Firebase copy stays until the show is marked as aired (the admin page deletes it then).

Google access: ISR connects its Google account once on the admin page ("Mit Google Drive
verbinden"). The page leaves a one-time code in config/driveConnect; this script swaps it for a
refresh token, kept in private/google, which no browser can read (Firestore rules deny it).
Needs the repository secret GOOGLE_OAUTH_SECRET (client secret of the OAuth client whose ID is
in config/drive)."""
import datetime as dt, json, os, re, unicodedata
from zoneinfo import ZoneInfo
import requests
import audio_check
try:  # photos from iPhones (HEIC) as covers, here and in mixcloud_archive.py
    import pillow_heif; pillow_heif.register_heif_opener()
except ImportError:
    pass

TZ_NAME = "Europe/Madrid"
SITE = os.environ.get("SITE_BASE", "https://ibizastardustradio.com")
BUCKET = os.environ.get("STORAGE_BUCKET", "isr-chat.firebasestorage.app")
GCS = os.environ.get("GCS_BASE", "https://storage.googleapis.com")
DRIVE = os.environ.get("DRIVE_BASE", "https://www.googleapis.com")
SHEETS = os.environ.get("SHEETS_BASE", "https://sheets.googleapis.com")
TOKEN_URL = os.environ.get("TOKEN_URL", "https://oauth2.googleapis.com/token")
# guest DJs: the places of the old "Guest submissions" Google Form
GUEST_SHEET_ID = "1SER3NP1XxMiv-U-8jNdrI9graD_1BOewIuEy2Y64Fw4"  # "3. Guest Submissions"
GUEST_MP3_FOLDER = "0B-IaqS7I8imjflg2VGtpWnFMNVQzeThhTWpUbkxndWxkdXdZSlZvLVp3RTY2MVk3X2ptMzA"  # "GS MP3"
GUEST_PHOTO_FOLDER = "0B-IaqS7I8imjfmxHVWNDdUk2QVdFUURFaTMzRDFBQ0xGN0l4YkdwS2ZFRmlCQ0dVOEJTcTg"  # "GS Photo"
# residents' rotation tracks: the places of the old "Releases" Google Form
RELEASE_SHEET_ID = "1b16ArX5u9X2S1AcnaXwpqeyPezieYm2Vgd9TyT8EPY0"  # "Releases"
RELEASE_MP3_FOLDER = "14eFhkJZ36hto2oGqsGSJcnlQOApmzKa_fY_7ygc0zn3MAYOdfwJMGSanZwa4oM4vdBatkkDq"  # MP3 uploads of the form
RELEASE_COVER_FOLDER = "1mHjViBVdDAcvHqDFoKnd0vCw0q7kMFnPl9QPl6ZptZRoS-H_fnHTiLLJMdPxdc6MLTeJpT9w"  # cover uploads of the form
# Mixcloud upload, SoundCloud upload and SoundCloud repost: the places of the old Google Forms, read by ISR's uploader
# on the server (C:\ISR-Uploader, hourly), which uploads every white row and writes the link into "Bot-Status"
PUBLISH = {
    "mixcloud": {"sheet": "1ZUdHO1kimQwDRGLt_1mJN5AfsCs8Eudajhwj1p3uNxI", "ts": "%d.%m.%Y %H:%M:%S", "bot": "J",
                 "mp3": "0B-IaqS7I8imjfmZJcnZsVHpNMWxRdlFUd1IydUFNbFdWeGUxbWIzZ1ZsR3h2aEN3RkxUd2M",
                 "cover": "0B-IaqS7I8imjfjFEdGxWQl9kaE1wcFMwUWhJLWdpNkZyRENTcFM1aE9LOHF0V202Y0ZnRFE"},
    "soundcloud": {"sheet": "1y9xNimH6BIngXRyhYCHV70KYijssA_SrY-hgtxxcWwo", "ts": "%m/%d/%Y %H:%M:%S", "bot": "J",
                   "mp3": "1EZ8ol7_xrsxUFxD_ddiZ9lCJhcO5rih0LrWG-dNTb9C6RbNvVE2CFyFNHBdfmoQ4kdeBb67u",
                   "cover": "1kjdm2NpVOSs4EHbYndK0cDd77eRyjqsV57acPDySE7cXxViX8iyxh4FIqUdYqTcWDXA-Gq5w"},
    "repost": {"sheet": "1iVLKrW4NoLuF1Xh90h5UOeGeXJHoyxPKPWMham8ogrw", "ts": "%m/%d/%Y %H:%M:%S", "bot": "H"},
}
# ISR's existing places from the old resident Google Form (can be changed in config/drive)
SHEET_ID = "1D7x5wbcreTAvV5OQy3Aos4t2BdkjGn4UIW4kqOwKVS8"  # "4. Resident Upload"
PROMO_SHEET_ID = "1sMMysAoCbQJRnBNwKO2Ul9C00ODhU-LLXxSq3X-DL40"  # "2. Resident Promotion" (poster run → Buffer)
GUEST_PROMO_SHEET_ID = "1Pz5HKOWjc-HcPIZXCfY8NZOyFNNltvinKvYiiQ2jhec"  # "1. Guest Promotion" (poster run; rows from Mission Control, see guest_promotion)
GUEST_PORTRAIT_FOLDER = "1g0sWffLiRGewyTQ-f1pqq_J4wYpGjMEL_LcNxUeE2dere0jrRmVZkNYPZi7RfuKCwg1LwG6H"  # "Your portrait for the poster (File responses)"
PROMO_SINCE = "2026-12-13"  # shows uploaded before this went live are not added to the promotion sheet
SHEET_TAB = "Form Responses 1"
MP3_FOLDER = "0B-IaqS7I8imjfjNqVGlGM1lrcnhhTjVBQjFGOEl6WHBQSmRCM0U3QW9jeHRyOS1nSG5mMm8"  # "RE MP3 File"
COVER_FOLDER = "0B-IaqS7I8imjfmQ1RFkxUkxNNkRqNjhLclpicTBsSnhsd2I2UHNfeXNuZDVTNVNLX1FtNzQ"  # "RE Mix-Cover"
PUBLISH_AFTER = 90  # minutes after a show was heard on air (shows run 60) until it goes on Mixcloud/SoundCloud
VISIBILITY_EDITS = 4  # uploads hidden or shown again per run
HOSTS_PER_RUN, HOST_HOURS, HOST_DAYS = 2, 12, 90  # host tags on Mixcloud: tries per run, pause between two tries, how long
OPEN = "https://drive.google.com/open?id="
CHUNK = 64 * 256 * 1024  # 16 MB, Drive wants multiples of 256 KB


def photo_id(url):
    """Stable id of a resident photo: its file name in Firebase Storage without extension (same as portal/photos.js)."""
    try:
        return requests.utils.unquote(url.split("/o/")[1].split("?")[0]).rsplit("/", 1)[-1].rsplit(".", 1)[0]
    except Exception:
        return ""


def _val(v):
    for k in ("stringValue", "integerValue", "booleanValue", "doubleValue", "timestampValue"):
        if k in v:
            return v[k]
    if "arrayValue" in v:
        return [_val(x) for x in v["arrayValue"].get("values", [])]
    if "mapValue" in v:
        return {k: _val(x) for k, x in v["mapValue"].get("fields", {}).items()}
    return None


def _enc(x):
    if isinstance(x, dict):
        return {"mapValue": {"fields": {k: _enc(v) for k, v in x.items()}}}
    if isinstance(x, list):
        return {"arrayValue": {"values": [_enc(v) for v in x]}}
    if isinstance(x, bool):
        return {"booleanValue": x}
    if isinstance(x, int):
        return {"integerValue": str(x)}
    return {"stringValue": str(x)}


def _chunks(it):
    buf = b""
    for part in it:
        buf += part
        while len(buf) >= CHUNK:
            yield buf[:CHUNK]; buf = buf[CHUNK:]
    if buf:
        yield buf


def slug(x, n=60):
    x = unicodedata.normalize("NFKD", str(x or "")).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Za-z0-9]+", "-", x).strip("-")[:n] or "x"


def cell(x):
    x = str(x or "")
    return "'" + x if x[:1] and x[:1] in "=+-@" else x  # keep captions like "@artist …" as text


def air_start(sh):
    """The show's air time (Ibiza time) as the DJ entered it, or None."""
    try:
        return dt.datetime.fromisoformat(f"{sh.get('airDate')}T{sh.get('airTime') or '00:00'}").replace(tzinfo=ZoneInfo(TZ_NAME))
    except ValueError:
        return None


class Archive:
    def __init__(self, s, project):
        self.s = s  # service-account session (Firestore + Storage)
        self.fs = os.environ.get("FS_BASE", "https://firestore.googleapis.com/v1") + f"/projects/{project}/databases/(default)/documents"
        self.root = self.fs.split("/projects/")[0]
        self.g = requests.Session()  # ISR's Google account (Drive + Sheets)

    # Firestore helpers
    def get(self, path):
        r = self.s.get(f"{self.fs}/{path}", timeout=30)
        if r.status_code == 404:
            return None
        r.raise_for_status()
        return {k: _val(v) for k, v in r.json().get("fields", {}).items()}

    def patch(self, path, data):
        self.s.patch(f"{self.fs}/{path}", params=[("updateMask.fieldPaths", k) for k in data],
                     json={"fields": {k: _enc(v) for k, v in data.items()}}, timeout=30).raise_for_status()

    def create(self, path, data, ts=None):
        """New document only (never overwrites one that exists); ts: fields to store as Firestore timestamps."""
        fields = {k: _enc(v) for k, v in data.items()}
        for k, v in (ts or {}).items():
            if v:
                fields[k] = {"timestampValue": v.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
        r = self.s.patch(f"{self.fs}/{path}", params={"currentDocument.exists": "false"}, json={"fields": fields}, timeout=30)
        if r.status_code not in (409, 412):  # already there
            r.raise_for_status()

    def gcs_obj(self, path):
        return f"{GCS}/storage/v1/b/{BUCKET}/o/{requests.utils.quote(path, safe='')}"

    def upload(self, path, it, size, mime):
        """Streams bytes into Firebase Storage (resumable upload, so big mixes work)."""
        up = self.s.post(f"{GCS}/upload/storage/v1/b/{BUCKET}/o", params={"uploadType": "resumable", "name": path},
                         headers={"X-Upload-Content-Type": mime, **({"X-Upload-Content-Length": str(size)} if size else {})},
                         json={"contentType": mime}, timeout=30); up.raise_for_status()
        loc, sent, res = up.headers["Location"], 0, None
        pieces = _chunks(it)
        piece = next(pieces, b"")
        while True:
            nxt = next(pieces, None)
            end = sent + len(piece)
            total = str(end) if nxt is None else "*"
            rng = f"bytes {sent}-{end - 1}/{total}" if piece else f"bytes */{total}"
            res = requests.put(loc, data=piece, headers={"Content-Range": rng}, timeout=300)
            if res.status_code in (200, 201):
                return
            if res.status_code != 308:
                res.raise_for_status()
            if nxt is None:
                raise RuntimeError(f"upload of {path} ended early")
            sent, piece = end, nxt

    def query(self, coll, field, value):
        q = {"structuredQuery": {"from": [{"collectionId": coll}], "where": {"fieldFilter": {
            "field": {"fieldPath": field}, "op": "EQUAL", "value": _enc(value)}}}}
        r = self.s.post(self.fs + ":runQuery", json=q, timeout=30); r.raise_for_status()
        return [(d["document"]["name"].rsplit("/", 1)[1], {k: _val(v) for k, v in d["document"].get("fields", {}).items()})
                for d in r.json() if d.get("document")]

    # Google account
    def connect(self):
        conf = self.get("config/drive") or {}
        priv = self.get("private/google") or {}
        cid, secret = conf.get("clientId"), os.environ.get("GOOGLE_OAUTH_SECRET", "").strip()
        if not cid or not secret:
            return None
        code = (self.get("config/driveConnect") or {}).get("code")
        if code:
            r = requests.post(TOKEN_URL, data={"code": code, "client_id": cid, "client_secret": secret,
                                               "redirect_uri": "postmessage", "grant_type": "authorization_code"}, timeout=30)
            self.s.delete(f"{self.fs}/config/driveConnect", timeout=30)
            if r.ok and r.json().get("refresh_token"):
                priv["refresh"] = r.json()["refresh_token"]
                self.patch("private/google", {"refresh": priv["refresh"]})
                self.patch("config/drive", {"status": "connected", "error": "", "pending": False})
            elif r.ok and priv.get("refresh"):
                self.patch("config/drive", {"status": "connected", "error": "", "pending": False})
            else:
                self.patch("config/drive", {"status": "error", "pending": False, "error": f"Verbinden hat nicht geklappt ({r.status_code}). Bitte nochmal tippen."})
                return None
        if not priv.get("refresh"):
            return None
        r = requests.post(TOKEN_URL, data={"refresh_token": priv["refresh"], "client_id": cid, "client_secret": secret,
                                           "grant_type": "refresh_token"}, timeout=30)
        if not r.ok:
            self.patch("config/drive", {"status": "error", "error": "Google-Zugang abgelaufen. Bitte im Admin nochmal mit Google Drive verbinden."})
            return None
        self.g.headers["Authorization"] = "Bearer " + r.json()["access_token"]
        return priv

    # Drive helpers
    def copy(self, path, name, parent, mime):
        """Streams one file from Firebase Storage into a Drive folder; returns (id, link)."""
        q = name.replace(chr(92), "").replace(chr(39), chr(92) + chr(39))
        r = self.g.get(f"{DRIVE}/drive/v3/files", params={"q": f"name = '{q}' and '{parent}' in parents and trashed = false",
                                                          "fields": "files(id,webViewLink)"}, timeout=30); r.raise_for_status()
        if r.json().get("files"):  # already copied in an earlier run
            f = r.json()["files"][0]; return f["id"], f.get("webViewLink", "")
        obj = f"{GCS}/storage/v1/b/{BUCKET}/o/{requests.utils.quote(path, safe='')}"
        meta = self.s.get(obj, timeout=30); meta.raise_for_status()
        size = int(meta.json()["size"])
        up = self.g.post(f"{DRIVE}/upload/drive/v3/files", params={"uploadType": "resumable", "fields": "id,webViewLink"},
                         headers={"X-Upload-Content-Type": mime, "X-Upload-Content-Length": str(size)},
                         json={"name": name, "parents": [parent]}, timeout=30); up.raise_for_status()
        loc = up.headers["Location"]
        src = self.s.get(obj, params={"alt": "media"}, stream=True, timeout=120); src.raise_for_status()
        sent, res = 0, None
        for piece in _chunks(src.iter_content(1024 * 1024)):
            end = sent + len(piece)
            res = requests.put(loc, data=piece, headers={"Content-Range": f"bytes {sent}-{end - 1}/{size}"}, timeout=300)
            if res.status_code in (200, 201):
                break
            if res.status_code != 308:
                res.raise_for_status()
            sent = end
        if res is None or res.status_code not in (200, 201):
            raise RuntimeError(f"upload of {path} ended early")
        f = res.json(); return f["id"], f.get("webViewLink", "")

    def copy_cut(self, path, name, parent, cut):
        """Like copy(), but the photo cut to ISR's standard frame first (cut = [left, top, width, height] as parts of the
        photo, photo-std.json, Dragan 19.12.2026). Returns (id, link)."""
        q = name.replace(chr(92), "").replace(chr(39), chr(92) + chr(39))
        r = self.g.get(f"{DRIVE}/drive/v3/files", params={"q": f"name = '{q}' and '{parent}' in parents and trashed = false",
                                                          "fields": "files(id,webViewLink)"}, timeout=30); r.raise_for_status()
        if r.json().get("files"):
            f = r.json()["files"][0]; return f["id"], f.get("webViewLink", "")
        import io
        from PIL import Image, ImageOps
        obj = f"{GCS}/storage/v1/b/{BUCKET}/o/{requests.utils.quote(path, safe='')}"
        src = self.s.get(obj, params={"alt": "media"}, timeout=120); src.raise_for_status()
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(src.content))).convert("RGB")
        W, H = img.size
        l, t, w, h = cut
        img = img.crop((round(l * W), round(t * H), round((l + w) * W), round((t + h) * H)))
        buf = io.BytesIO(); img.save(buf, "JPEG", quality=92); data = buf.getvalue()
        up = self.g.post(f"{DRIVE}/upload/drive/v3/files", params={"uploadType": "resumable", "fields": "id,webViewLink"},
                         headers={"X-Upload-Content-Type": "image/jpeg", "X-Upload-Content-Length": str(len(data))},
                         json={"name": name, "parents": [parent]}, timeout=30); up.raise_for_status()
        res = requests.put(up.headers["Location"], data=data, timeout=300); res.raise_for_status()
        f = res.json(); return f["id"], f.get("webViewLink", "")

    def next_row(self, col="B"):
        r = self.g.get(f"{SHEETS}/v4/spreadsheets/{self.sheet}/values/{self.tab}!{col}:{col}", timeout=30); r.raise_for_status()
        return len(r.json().get("values", [])) + 1  # the first row after the last DJ name (column C is pre-filled further down)

    def write(self, rng, values):
        put = lambda: self.g.put(f"{SHEETS}/v4/spreadsheets/{self.sheet}/values/{self.tab}!{rng}", params={"valueInputOption": "USER_ENTERED"},
                                 json={"values": values}, timeout=30)
        r = put()
        if r.status_code == 400 and self.add_rows(int(re.search(r"\d+", rng).group())):
            r = put()
        r.raise_for_status()

    def add_rows(self, row):
        """Adds empty rows at the end when the tab is full (Google Forms did that itself until the forms were closed; on
        29.12.2026 the full uploads tab stopped every upload). False if the tab already has this row."""
        meta = self.g.get(f"{SHEETS}/v4/spreadsheets/{self.sheet}", params={"fields": "sheets.properties(sheetId,title,gridProperties)"}, timeout=30)
        meta.raise_for_status()
        pr = next(x["properties"] for x in meta.json()["sheets"] if x["properties"]["title"] == self.tab.strip("'"))
        have = pr.get("gridProperties", {}).get("rowCount", 0)
        if row <= have:
            return False
        more = row - have + 499
        self.g.post(f"{SHEETS}/v4/spreadsheets/{self.sheet}:batchUpdate", json={"requests": [{"appendDimension": {
            "sheetId": pr["sheetId"], "dimension": "ROWS", "length": more}}]}, timeout=30).raise_for_status()
        print(f"sheet {pr['title']}: was full, added {more} rows")
        return True

    def run(self):
        priv = self.connect()
        if not priv:
            return "drive: not connected"
        conf = self.get("config/drive") or {}
        self.sheet, self.tab = conf.get("sheetId") or SHEET_ID, "'" + (conf.get("sheetTab") or SHEET_TAB) + "'"
        mp3_dir, cover_dir = conf.get("mp3Folder") or MP3_FOLDER, conf.get("coverFolder") or COVER_FOLDER
        if not conf.get("sheetUrl"):
            self.write("L1:M1", [["Caption (Website)", "Status (Website)"]])
            self.patch("config/drive", {"sheetUrl": f"https://docs.google.com/spreadsheets/d/{self.sheet}/edit",
                                        "folderUrl": f"https://drive.google.com/drive/folders/{mp3_dir}"})
        copied = rows = 0

        try:  # damaged or incomplete mixes are held back and reported (audio_check.py)
            print(audio_check.run(self))
        except Exception as e:
            print("audio check failed:", e)

        # portrait photos first: the photo is uploaded just before its show, so the show row can link it
        for pid, p in self.query("promo", "status", "new"):
            if p.get("archived"):
                continue
            day = p.get("showDate") or (p.get("t") or "")[:10] or dt.date.today().isoformat()
            links = []
            for i, f in enumerate(p.get("files") or []):
                ext = (f.get("name") or "").rsplit(".", 1)[-1].lower() if "." in (f.get("name") or "") else "jpg"
                nm = f"{day}_{slug(p.get('name'))}_Foto{'' if i == 0 else '-' + str(i + 1)}.{ext}"
                fid = self.copy(f["path"], nm, cover_dir, f.get("type") or "image/jpeg")[0]; copied += 1
                links.append(OPEN + fid)
            self.patch(f"promo/{pid}", {"archived": True, "driveLink": links[0] if links else ""})

        promos = {}
        for sid_, sh in self.query("shows", "status", "new"):
            if sh.get("driveId") or not sh.get("path") or audio_check.held(sh):
                continue
            uid, day, hm = sh.get("uid"), sh.get("airDate") or "", sh.get("airTime") or ""
            if uid not in promos:
                promos[uid] = self.query("promo", "uid", uid)
            photo = next((p.get("driveLink") for _, p in promos[uid] if p.get("showDate") == day and p.get("driveLink")), "")
            cover = self.cover_of(sh, conf, cover_dir) or photo
            ext = (sh.get("fileName") or "mix.mp3").rsplit(".", 1)[-1].lower()
            nm = f"{day}_{hm.replace(':', '')}_{slug(sh.get('name'))}_{slug(sh.get('title'))}.{ext}".replace("__", "_")
            fid, url = self.copy(sh["path"], nm, mp3_dir, "audio/mpeg"); copied += 1
            acc = self.get(f"access/{uid}") or {} if uid else {}
            up = dt.datetime.fromisoformat((sh.get("t") or dt.datetime.utcnow().isoformat() + "Z").replace("Z", "+00:00")).astimezone(ZoneInfo(TZ_NAME))
            n = self.next_row()
            # same columns as the old resident form: time stamp, DJ, (C stays), mix name, day, time, MP3, cover, e-mail
            self.write(f"A{n}:B{n}", [[up.strftime("%d.%m.%Y %H:%M:%S"), cell(sh.get("name"))]])
            self.write(f"D{n}:I{n}", [[cell(sh.get("title")), ".".join(reversed(day.split("-"))) if day else "", hm + ":00" if hm else "",
                                       OPEN + fid, cover, cell(acc.get("email"))]])
            self.write(f"L{n}:M{n}", [[cell(sh.get("caption")), "Neu"]])
            self.patch(f"shows/{sid_}", {"driveId": fid, "driveLink": url, "sheetRow": n, "archive": "new", "coverLink": cover}); rows += 1

        # aired shows: status column
        for sid_, sh in self.query("shows", "archive", "new"):
            if sh.get("status") != "new" and sh.get("sheetRow"):
                self.write(f"M{sh['sheetRow']}", [["Programmiert"]])
                self.patch(f"shows/{sid_}", {"archive": "done"})
        try:
            rows += self.promotion(conf)
        except Exception as e:
            print("promotion rows failed:", e)
        g_copied, g_rows = self.guests(conf)
        try:
            gp_copied, gp_rows = self.guest_promotion(conf)
            g_copied, g_rows = g_copied + gp_copied, g_rows + gp_rows
        except Exception as e:
            print("guest promotion rows failed:", e)
        t_copied, t_rows = self.tracks(conf)
        try:
            self.from_shows()
        except Exception as e:
            print("Mixcloud/SoundCloud from shows failed:", e)
        try:
            p_copied, p_rows = self.publish(conf)
            t_copied, t_rows = t_copied + p_copied, t_rows + p_rows
        except Exception as e:
            print("publish requests failed:", e)
        try:
            self.visibility(conf)
        except Exception as e:
            print("Mixcloud/SoundCloud visibility failed:", e)
        try:  # open submissions of the old guest form → admin page (guest_import.py)
            import guest_import
            print(guest_import.run(self, conf))
        except Exception as e:
            print("guest import failed:", e)
        return f"drive: files copied {copied + g_copied + t_copied}, sheet rows {rows + g_rows + t_rows}"

    def promotion(self, conf):
        """Instagram promo of new resident shows → sheet "2. Resident Promotion", in the old form's columns
        (A time stamp, B e-mail, C caption, D Instagram, E DJ name, F broadcasting date, M/D/YYYY H:MM:SS, Ibiza time)
        plus J post time chosen in Mission Control ("YYYY-MM-DD HH:MM" Ibiza time, empty = standard 3 days before),
        K portrait photo and L "Mission Control". The poster run plans the Buffer post at J when it is filled in."""
        sheet, tab = self.sheet, self.tab
        self.sheet, self.tab = conf.get("promoSheetId") or PROMO_SHEET_ID, "'" + (conf.get("promoSheetTab") or SHEET_TAB) + "'"
        try:
            todo = [(i, sh) for i, sh in self.query("shows", "status", "new")
                    if sh.get("caption") and not sh.get("promoRow") and not audio_check.held(sh) and sh.get("airDate", "") >= dt.date.today().isoformat()
                    and (sh.get("t") or "")[:10] >= PROMO_SINCE]
            self.promo_cols()
            more = self.promotion_more(conf)
            if not todo:
                return more
            from sync_patreon import nkey
            old = self.old_promo_rows()
            used = {str(sh.get("promoRow")) for _, sh in self.query("shows", "promoOldForm", True)}
            try:
                ig = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "residents-instagram.json"), encoding="utf-8"))
            except Exception:
                ig = {}
            if not conf.get("promoHeader"):
                self.write("J1:L1", [["Post time (Ibiza) – Mission Control", "Photo (Mission Control)", "Source"]])
                self.patch("config/drive", {"promoHeader": True})
            n = 0
            for sid_, sh in todo:
                uid, day, hm = sh.get("uid"), sh.get("airDate") or "", sh.get("airTime") or "00:00"
                acc = (self.get(f"access/{uid}") or {}) if uid else {}
                hit = self.promo_match(old, sh, acc, used)
                if hit:  # the DJ also sent the old promotion form for this day: that row has the poster already (poster run, 20.12.2026)
                    self.patch(f"shows/{sid_}", {"promoRow": hit[0], "promoOldForm": True}); continue
                photo = next((p.get("driveLink") or "" for _, p in self.query("promo", "uid", uid) if p.get("showDate") == day), "") if uid else ""
                if not photo and sh.get("slug"):  # no photo with the show: the main photo of "Your page" (Dragan 26.12.2026)
                    try:
                        photo = self.poster_photo(sh["slug"], conf)
                    except Exception as e:
                        print("poster photo failed:", sh.get("slug"), e)
                up = dt.datetime.fromisoformat((sh.get("t") or dt.datetime.utcnow().isoformat() + "Z").replace("Z", "+00:00")).astimezone(ZoneInfo(TZ_NAME))
                y, m, d = day.split("-")
                row = self.next_row("A")
                self.write(f"A{row}:F{row}", [[f"{up.month}/{up.day}/{up.year} {up:%H:%M:%S}", cell(acc.get("email")), cell(sh.get("caption")),
                                               cell(ig.get(sh.get("slug") or "", "")), cell(sh.get("name")), f"{int(m)}/{int(d)}/{y} {hm}:00"]])
                self.write(f"J{row}:L{row}", [[(sh.get("postAt") or "").replace("T", " "), photo, "Mission Control"]])
                self.patch(f"shows/{sid_}", {"promoRow": row}); n += 1
                print(f"promotion row {row}: {sh.get('name')} {day} {hm} (Mission Control upload)")
            return n + more
        finally:
            self.sheet, self.tab = sheet, tab

    def promo_cols(self):
        """The promotion tab had only the form's 9 columns (A–I), so writing J–L failed from 13.12. to 20.12.2026 and no
        Mission Control upload got a row. Adds the missing columns once (nothing else in the sheet changes)."""
        if getattr(self, "_promo_cols_ok", False):
            return
        meta = self.g.get(f"{SHEETS}/v4/spreadsheets/{self.sheet}", params={"fields": "sheets.properties(sheetId,title,gridProperties)"}, timeout=30)
        meta.raise_for_status()
        tab = self.tab.strip("'")
        pr = next(x["properties"] for x in meta.json()["sheets"] if x["properties"]["title"] == tab)
        have = pr.get("gridProperties", {}).get("columnCount", 0)
        if have < 12:
            self.g.post(f"{SHEETS}/v4/spreadsheets/{self.sheet}:batchUpdate", json={"requests": [{"appendDimension": {
                "sheetId": pr["sheetId"], "dimension": "COLUMNS", "length": 12 - have}}]}, timeout=30).raise_for_status()
            print("promotion tab: added", 12 - have, "columns")
        self._promo_cols_ok = True

    def old_promo_rows(self):
        """Rows of the promotion tab: [(row, {e-mail, DJ name key}, day, caption)]. See promo_match."""
        from sync_patreon import nkey
        out, exact = [], set()  # exact: rows written by Mission Control, their day is the booked day
        # own tab: B e-mail, C caption, E DJ name, F day; "1. Guest Promotion" (residents who once sent it as guest or
        # supporter, e.g. DJ Scratch 24.12.2026): B e-mail, C DJ name, F caption, G day, rows as "G<row>"
        for sheet, tab, cols, pre in ((self.sheet, self.tab, (1, 4, 2, 5), ""), (GUEST_PROMO_SHEET_ID, "'Form Responses 1'", (1, 2, 5, 6), "G")):
            got = self.g.get(f"{SHEETS}/v4/spreadsheets/{sheet}/values/{tab}!A:L", timeout=60)
            if not got.ok:
                print("promotion rows: sheet not readable", pre or "resident", got.status_code); continue
            mail, name, cap, day = cols
            for r, row in enumerate(got.json().get("values", [])[1:], start=2):
                row = (row + [""] * 12)[:12]
                m = re.match(r"^\s*(\d{1,2})/(\d{1,2})/(\d{4})", row[day])
                if m:
                    try:
                        d = dt.date(int(m.group(3)), int(m.group(1)), int(m.group(2)))
                    except ValueError:
                        continue
                    if not pre and row[11].strip() == "Mission Control":
                        exact.add(r)
                    out.append((f"{pre}{r}" if pre else r, {k for k in (row[mail].strip().lower(), nkey(row[name])) if k}, d, row[cap]))
        self.exact_rows = exact
        return out

    def promo_match(self, old, sh, acc, used):
        """The row a show already has in the promotion tab, or None. Same DJ (login e-mail, DJ name, login name or page) and a
        day at most 3 days off: DJs often typed another day in the old promotion form than they booked (Simone P: form 21.12.,
        show 24.12.; L III V, SMBeats), and the poster run makes the poster for the booked show from that row (20.12.2026).
        A row written by Mission Control has the booked day, so it only fits a show on that very day: DJ Erikk Raphael had two
        shows on 02. and 03.01.2027, and the second one got no row (29.12.2026). The nearest row wins; a row already linked to another show is not used twice."""
        from sync_patreon import nkey
        keys = {k for k in ((acc.get("email") or "").strip().lower(), nkey(sh.get("name")), nkey(acc.get("name")), nkey(sh.get("slug"))) if k}
        try:
            day = dt.date.fromisoformat(sh.get("airDate") or "")
        except ValueError:
            return None
        best = None
        exact = getattr(self, "exact_rows", set())
        for r, ks, d, cap in old:
            off = abs((d - day).days)
            if off and r in exact:
                continue
            if off <= 3 and ks & keys and str(r) not in used and (best is None or off < best[0]):
                best = (off, r, cap)
        if best:
            used.add(str(best[1]))
            return best[1], best[2]
        return None

    def promo_photo(self, sh, conf):
        """Photo for a show's promotion row: the promo photo sent for that day, else the main photo of "Your page" (poster_photo), else
        (shows from the old Google Form) the photo the DJ sent with the form (sheet "4. Resident Upload", column H)."""
        uid, day = sh.get("uid"), sh.get("airDate") or ""
        photo = next((p.get("driveLink") or "" for _, p in sorted(self.query("promo", "uid", uid), key=lambda x: str(x[1].get("t") or ""), reverse=True)
                      if p.get("showDate") == day and p.get("driveLink")), "") if uid else ""
        if not photo and sh.get("slug"):
            try:
                photo = self.poster_photo(sh["slug"], conf)
            except Exception as e:
                print("poster photo failed:", sh.get("slug"), e)
        return photo or sh.get("cover") or ""

    def promotion_more(self, conf):
        """Promotion rows beyond new Mission Control uploads (19.12.2026, KOHAIL's show was missing):
        1. Shows brought over from the old Google Form "Resident Upload" (status "form", scripts/form_import.py) that still
           lie ahead: if the DJ also sent the old promotion form for that day, that row is theirs (its caption is copied to
           the show); otherwise they get a new row like a Mission Control upload (standard post time), with an empty caption
           when the form had none. Mission Control then asks the DJ for the caption, and for a portrait when none is found
           (noPhoto).
        2. Shows where the DJ added the caption or a photo later in Mission Control (promoDirty): caption (C) and photo (K)
           of their row are written again."""
        today = dt.date.today().isoformat()
        todo = [(i, sh) for i, sh in self.query("shows", "status", "form") if not sh.get("promoRow") and (sh.get("airDate") or "") >= today]
        n = 0
        if todo:
            from sync_patreon import nkey
            self.promo_cols()
            old = self.old_promo_rows()
            used = {str(sh.get("promoRow")) for _, sh in self.query("shows", "promoOldForm", True)}
            try:
                ig = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "residents-instagram.json"), encoding="utf-8"))
            except Exception:
                ig = {}
            for sid_, sh in todo:
                uid, day, hm = sh.get("uid"), sh.get("airDate") or "", sh.get("airTime") or "00:00"
                acc = (self.get(f"access/{uid}") or {}) if uid else {}
                hit = self.promo_match(old, sh, acc, used)
                if hit:
                    self.patch(f"shows/{sid_}", {"promoRow": hit[0], "caption": hit[1] or sh.get("caption") or "", "promoOldForm": True}); continue
                photo = self.promo_photo(sh, conf)
                up = dt.datetime.fromisoformat((sh.get("t") or dt.datetime.utcnow().isoformat() + "Z").replace("Z", "+00:00")).astimezone(ZoneInfo(TZ_NAME))
                y, m_, d = day.split("-")
                row = self.next_row("A")
                self.write(f"A{row}:F{row}", [[f"{up.month}/{up.day}/{up.year} {up:%H:%M:%S}", cell(acc.get("email")), cell(sh.get("caption")),
                                               cell(ig.get(sh.get("slug") or "", "")), cell(sh.get("name")), f"{int(m_)}/{int(d)}/{y} {hm}:00"]])
                self.write(f"J{row}:L{row}", [["", photo, "Mission Control"]])
                self.patch(f"shows/{sid_}", {"promoRow": row, "noPhoto": not photo}); n += 1
                print(f"promotion row {row}: {sh.get('name')} {day} {hm} (old upload form{', no caption' if not sh.get('caption') else ''}{', no photo' if not photo else ''})")
        for sid_, sh in self.query("shows", "promoDirty", True):
            row = str(sh.get("promoRow") or "")  # Firestore integers arrive as strings
            if not row.isdigit():
                continue  # not in the sheet yet, or linked to a row of the guest sheet ("G104", never written)  # not in the sheet yet: the first pass writes it with the caption
            uid, day = sh.get("uid"), sh.get("airDate") or ""
            if any(p.get("showDate") == day and not p.get("archived") for _, p in self.query("promo", "uid", uid)):
                continue  # the new photo is not in Drive yet (next round)
            photo = self.promo_photo(sh, conf)
            self.write(f"C{row}", [[cell(sh.get("caption"))]])
            if photo:
                self.write(f"K{row}", [[photo]])
            self.patch(f"shows/{sid_}", {"promoDirty": False, "noPhoto": not photo}); n += 1
        return n

    def put_image(self, data, name, parent):
        """Uploads JPEG bytes into a Drive folder; returns the id."""
        up = self.g.post(f"{DRIVE}/upload/drive/v3/files", params={"uploadType": "resumable", "fields": "id"},
                         headers={"X-Upload-Content-Type": "image/jpeg", "X-Upload-Content-Length": str(len(data))},
                         json={"name": name, "parents": [parent]}, timeout=30); up.raise_for_status()
        r = requests.put(up.headers["Location"], data=data, timeout=300); r.raise_for_status()
        return r.json()["id"]

    def site_json(self, name):
        """A JSON file of the website as it is live now, else the copy in this checkout. Read once per run."""
        mem = self.__dict__.setdefault("_site_json", {})
        if name not in mem:
            try:
                r = requests.get(f"{SITE}/{name}", timeout=30); r.raise_for_status()
                mem[name] = r.json()
            except Exception as e:
                print(f"{name} not readable on the website:", e)
                try:
                    mem[name] = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", name), encoding="utf-8"))
                except Exception:
                    mem[name] = {}
        return mem[name]

    def photo_state(self, slug, url):
        """"top" / "ok" / "check" / "no" / "new": ISR's own choice in the admin tab "Fotos", else the automatic check."""
        picks = (self.get(f"photoPicks/{slug}") or {}).get("v") or {}
        return picks.get(photo_id(url)) or (self.site_json("photo-quality.json").get(url) or {}).get("v") or "new"

    def cover_of(self, sh, conf, parent):
        """Drive link of a show's cover (Radio King player, "Coming up", archive): the cover the DJ sent with the show
        (optional, Dragan 26.12.2026), else the main photo of their page, unless ISR blocked it, else "". Each show gets its
        own file, because the tagger's check takes one file in several rows for a mistake."""
        name = f"{sh.get('airDate') or ''}_{(sh.get('airTime') or '').replace(':', '')}_{slug(sh.get('name'))}_{slug(sh.get('title'))}_Cover.jpg".replace("__", "_")
        if sh.get("coverPath"):
            try:
                # the name carries the upload time: the same show sent again with another cover gets that one
                stamp = re.sub(r"\D.*", "", sh["coverPath"].rsplit("/", 1)[-1])
                return OPEN + self.copy(sh["coverPath"], name.replace("_Cover.jpg", f"_Cover-{stamp}.jpg"), parent, "image/jpeg")[0]
            except Exception as e:
                print("cover failed:", sh.get("name"), sh.get("title"), e)
        try:
            who = sh.get("slug") or ""
            page = (self.get(f"pages/{who}") or {}) if who else {}
            url = page.get("photoUrl") or next((u for u in page.get("photos") or [] if u), "")
            if url and self.photo_state(who, url) == "no":
                url = ""
            if url:
                cut = (self.site_json("photo-std.json").get(url) or {}).get("b")
                path = requests.utils.unquote(url.split("/o/")[1].split("?")[0])
                return OPEN + (self.copy_cut(path, name, parent, cut) if cut else self.copy(path, name, parent, "image/jpeg"))[0]
            # no photo of their own in Mission Control yet: the older photo the website shows
            old = next((r.get("photo") for r in self.site_json("residents.json") or [] if r.get("slug") == who), "") if who else ""
            if old and not page.get("photoUrl"):
                old = (self.site_json("photo-std.json").get(old) or {}).get("p") or old
                r = requests.get(f"{SITE}/{old}", timeout=60); r.raise_for_status()
                return OPEN + self.put_image(r.content, name, parent)
        except Exception as e:
            print("page photo as cover failed:", sh.get("name"), e)
        return ""

    def poster_photo(self, slug, conf):
        """Drive link of the poster photo from the resident's "Your page" photos (up to 5, Dragan 16.12.2026), or "".
        The main photo of their page (Dragan 26.12.2026, Mission Control says so at the photo field), as long as it is good
        enough for a poster (ISR "top"/"ok", or the automatic check said "ok"). Otherwise the best of the others: photos ISR
        marked "top" in the admin tab "Fotos" take turns; without a "top" mark the approved photo with the highest score.
        Each photo is copied into "RE Mix-Cover" once (photoDrive/{slug}.drive)."""
        page = self.get(f"pages/{slug}") or {}
        photos = [u for u in (page.get("photos") or []) if u] or ([page["photoUrl"]] if page.get("photoUrl") else [])
        if not photos:
            return ""
        quality = self.site_json("photo-quality.json")
        picks = (self.get(f"photoPicks/{slug}") or {}).get("v") or {}
        st = lambda u: picks.get(photo_id(u)) or (quality.get(u) or {}).get("v") or "new"
        main = page.get("photoUrl") or photos[0]
        pool = [main] if st(main) in ("top", "ok") else [u for u in photos if st(u) == "top"]
        if not pool:
            ok = [u for u in photos if st(u) == "ok"]
            pool = [max(ok, key=lambda u: (quality.get(u) or {}).get("score", 0))] if ok else []
        if not pool:
            return ""
        mem = self.get(f"photoDrive/{slug}") or {}
        turn = int(mem.get("next") or 0)
        url = pool[turn % len(pool)]
        drive = mem.get("drive") or {}
        pid = photo_id(url)
        # the poster gets the photo cut to ISR's standard frame (photo-std.json, Dragan 19.12.2026), else the photo as is
        cut = (self.site_json("photo-std.json").get(url) or {}).get("b")
        tag = "-std" + "".join(f"{round(v * 1000):03d}" for v in cut)[:24] if cut else ""  # a new cut (better face found) = a new copy
        key = pid + tag
        if key not in drive:
            path = requests.utils.unquote(url.split("/o/")[1].split("?")[0])
            folder = conf.get("coverFolder") or COVER_FOLDER
            drive[key] = (self.copy_cut(path, f"{slug}_Foto-{pid}{tag}.jpg", folder, cut) if cut
                          else self.copy(path, f"{slug}_Foto-{pid}.jpg", folder, "image/jpeg"))[0]
        pid = key
        self.patch(f"photoDrive/{slug}", {"next": turn + 1, "drive": drive})
        return OPEN + drive[pid]

    def delete_row(self, n):
        """Removes sheet row n of the guest tab and moves the rows of later guests up by one."""
        meta = self.g.get(f"{SHEETS}/v4/spreadsheets/{self.sheet}", params={"fields": "sheets.properties(sheetId,title)"}, timeout=30)
        meta.raise_for_status()
        tab = self.tab.strip("'")
        sid = next(x["properties"]["sheetId"] for x in meta.json()["sheets"] if x["properties"]["title"] == tab)
        self.g.post(f"{SHEETS}/v4/spreadsheets/{self.sheet}:batchUpdate", json={"requests": [{"deleteDimension": {"range": {
            "sheetId": sid, "dimension": "ROWS", "startIndex": n - 1, "endIndex": n}}}]}, timeout=30).raise_for_status()
        q = {"structuredQuery": {"from": [{"collectionId": "guests"}], "where": {"fieldFilter": {
            "field": {"fieldPath": "sheetRow"}, "op": "GREATER_THAN", "value": {"integerValue": str(n)}}}}}
        r = self.s.post(self.fs + ":runQuery", json=q, timeout=30); r.raise_for_status()
        for d in r.json():
            if d.get("document"):
                gid = d["document"]["name"].rsplit("/", 1)[1]
                self.patch(f"guests/{gid}", {"sheetRow": int(_val(d["document"]["fields"]["sheetRow"])) - 1})

    GUEST_LABEL = {"new": "Neu", "approved": "Zugesagt", "booked": "Gebucht", "done": "Programmiert", "declined": "Abgelehnt",
                   "replaced": "Ersetzt durch Supporter-Slot", "expired": "Verfallen (nicht gebucht)", "resident": "Resident geworden, Extra-Slot statt Gast-Slot"}

    def guests(self, conf):
        """Accepted guest DJs from /guest: as soon as ISR taps "Annehmen", mix + portrait go into the guest folders and
        the guest gets one row in "3. Guest Submissions". Declined mixes never reach the sheet.
        Columns Q:S then follow the admin page: air date and status."""
        res_sheet, res_tab = self.sheet, self.tab
        self.sheet, self.tab = conf.get("guestSheetId") or GUEST_SHEET_ID, "'" + (conf.get("guestSheetTab") or SHEET_TAB) + "'"
        mp3_dir, photo_dir = conf.get("guestMp3Folder") or GUEST_MP3_FOLDER, conf.get("guestPhotoFolder") or GUEST_PHOTO_FOLDER
        copied = rows = 0
        try:
            if not conf.get("guestSheetInit"):
                self.write("Q1:S1", [["Sendetermin (Website)", "Caption (Website)", "Status (Website)"]])
                self.patch("config/drive", {"guestSheetInit": True})
            fresh = [x for st in ("approved", "booked") for x in self.query("guests", "status", st)]
            for gid, g in sorted(fresh, key=lambda x: x[1].get("t") or ""):
                if g.get("driveId") or not g.get("path") or audio_check.held(g):
                    continue
                up = dt.datetime.fromisoformat((g.get("t") or dt.datetime.utcnow().isoformat() + "Z").replace("Z", "+00:00")).astimezone(ZoneInfo(TZ_NAME))
                base = f"{up.date().isoformat()}_{slug(g.get('name'))}"
                photo = ""
                if g.get("photoPath"):
                    pn = g.get("photoName") or "foto.jpg"
                    ext = pn.rsplit(".", 1)[-1].lower() if "." in pn else "jpg"
                    mime = "image/heic" if ext in ("heic", "heif") else "image/png" if ext == "png" else "image/jpeg"
                    photo = OPEN + self.copy(g["photoPath"], f"{base}_Foto.{ext}", photo_dir, mime)[0]; copied += 1
                fid, url = self.copy(g["path"], f"{base}_{slug(g.get('title'))}.mp3", mp3_dir, "audio/mpeg"); copied += 1
                n = self.next_row("A")
                # same columns as the old guest form: A time stamp, B e-mail, C first name, D surname, E Instagram, F DJ name, H set title,
                # C first name, D surname, I e-mail, K genre, L country, N photo, O MP3, P experience; bio and tracklist stay empty
                self.write(f"A{n}:F{n}", [[up.strftime("%d.%m.%Y %H:%M:%S"), cell(g.get("email")), cell(g.get("firstName")),
                                           cell(g.get("lastName")), cell(g.get("instagram")), cell(g.get("name"))]])
                self.write(f"H{n}:I{n}", [[cell(g.get("title")), cell(g.get("email"))]])
                self.write(f"K{n}:L{n}", [[cell(g.get("genre")), cell(g.get("country"))]])
                self.write(f"N{n}:P{n}", [[photo, OPEN + fid, cell(g.get("experience"))]])
                self.write(f"Q{n}:S{n}", [["", cell(g.get("caption")), ""]])
                self.patch(f"guests/{gid}", {"driveId": fid, "driveLink": url, "photoLink": photo, "sheetRow": n, "archive": "new", "sheetStatus": ""})
                rows += 1
            # keep air date and status in the sheet in step with the admin page
            for gid, g in self.query("guests", "archive", "new"):
                st, n = g.get("status") or "new", g.get("sheetRow")
                if st == "declined":
                    # copied before the rule "only accepted guests" (Dec 2026): no copy of a declined mix stays, not even its sheet row
                    for fid in (g.get("driveId"), (g.get("photoLink") or "").replace(OPEN, "")):
                        if fid:
                            r = self.g.patch(f"{DRIVE}/drive/v3/files/{fid}", json={"trashed": True}, timeout=30)
                            if r.status_code not in (200, 404):
                                r.raise_for_status()
                    if n:
                        self.delete_row(int(n))
                    self.patch(f"guests/{gid}", {"archive": "done", "driveId": "", "driveLink": "", "photoLink": "", "sheetRow": 0})
                    continue
                if not n or g.get("sheetStatus") == st:
                    continue
                day, hm = g.get("airDate") or "", g.get("airTime") or ""
                when = (".".join(reversed(day.split("-"))) + (" " + hm if hm else "")) if day else ""
                self.write(f"Q{n}", [[when]])
                self.write(f"S{n}", [[self.GUEST_LABEL.get(st, st)]])
                self.patch(f"guests/{gid}", {"sheetStatus": st, **({"archive": "done"} if st in ("done", "declined") else {})})
        finally:
            self.sheet, self.tab = res_sheet, res_tab
        return copied, rows


    def guest_promotion(self, conf):
        """Caption + portrait a booked guest sent in Mission Control (guestPromo/{gid}, resident/guest.js) → one row in
        "1. Guest Promotion", in the columns of the old form: A time stamp (M/D/YYYY H:MM:SS, Ibiza time), B e-mail, C DJ name,
        D Instagram, E portrait (Drive link), F caption, G broadcasting date (M/D/YYYY HH:MM:SS, Ibiza time) and J "Mission
        Control". The air date comes from the booking (guests/{gid}.airDate/airTime, set by the calendar sync), never typed by
        the guest. The caption goes over exactly as the guest typed it. The poster run then works from the row as before:
        poster, Buffer post 3 days before the show. A guest whose show already has a row there (sent the old form before it
        closed, same e-mail or DJ name, at most 3 days off) gets no second one: the document is only linked to that row."""
        todo, void = self.query("guestPromo", "status", "new"), self.query("guestPromo", "status", "void")
        if not todo and not void:
            return 0, 0
        res_sheet, res_tab = self.sheet, self.tab
        self.sheet, self.tab = conf.get("guestPromoSheetId") or GUEST_PROMO_SHEET_ID, "'" + (conf.get("guestPromoSheetTab") or SHEET_TAB) + "'"
        folder = conf.get("guestPortraitFolder") or GUEST_PORTRAIT_FOLDER
        copied = rows = 0
        today = dt.datetime.now(ZoneInfo(TZ_NAME)).date().isoformat()
        try:
            for gid, p in void:  # guest slot cancelled, the guest is a resident now (scripts/guest_reminders.py)
                if p.get("sheetRow"):
                    self.promo_void(str(p["sheetRow"]).lstrip("G"), self.get(f"guests/{gid}") or {})
                self.patch(f"guestPromo/{gid}", {"status": "cancelled"})
            old = None
            for gid, p in sorted(todo, key=lambda x: str(x[1].get("t") or "")):
                g = self.get(f"guests/{gid}") or {}
                day, hm = g.get("airDate") or "", g.get("airTime") or ""
                if g.get("status") not in ("approved", "booked", "done") or not day or not hm:
                    continue  # no date yet: wait for the booking (the calendar sync sets it)
                if day < today:
                    self.patch(f"guestPromo/{gid}", {"status": "late"}); print(f"guest promotion {g.get('name')}: show {day} is over, no row")
                    continue
                if old is None:
                    old = self.guest_promo_rows()
                gone = str(p.get("oldRow") or "").lstrip("G")  # row with the date of a guest slot that a supporter slot replaced
                if gone:
                    self.promo_void(gone, g, day, hm)
                hit = self.promo_match(old, {"airDate": day, "name": g.get("name")}, {"email": g.get("email")}, {f"G{gone}"})
                if hit:
                    self.patch(f"guestPromo/{gid}", {"status": "exists", "sheetRow": hit[0]})
                    print(f"guest promotion {g.get('name')} {day}: row {hit[0]} of the old form already there, no second row")
                    continue
                up = dt.datetime.fromisoformat((p.get("t") or dt.datetime.utcnow().isoformat() + "Z").replace("Z", "+00:00")).astimezone(ZoneInfo(TZ_NAME))
                base = f"{day}_{slug(g.get('name'))}_Promo"
                if p.get("useSubmission"):  # the portrait from the mix submission (already in "GS Photo" once accepted)
                    photo = g.get("photoLink") or ""
                    path, pname = g.get("photoPath"), g.get("photoName") or "foto.jpg"
                else:
                    photo, path, pname = "", p.get("photoPath"), p.get("photoName") or "foto.jpg"
                if not photo and path:
                    ext = pname.rsplit(".", 1)[-1].lower() if "." in pname else "jpg"
                    mime = "image/heic" if ext in ("heic", "heif") else "image/png" if ext == "png" else "image/jpeg"
                    photo = OPEN + self.copy(path, f"{base}.{ext}", folder, mime)[0]; copied += 1
                y, m, d = day.split("-")
                n = self.next_row("A")
                self.write(f"A{n}:G{n}", [[f"{up.month}/{up.day}/{up.year} {up:%H:%M:%S}", cell(g.get("email")), cell(g.get("name")),
                                           cell(g.get("instagram")), photo, cell(p.get("caption")), f"{int(m)}/{int(d)}/{y} {hm}:00"]])
                self.write(f"J{n}", [["Mission Control"]])
                self.patch(f"guestPromo/{gid}", {"status": "done", "sheetRow": n, "photoLink": photo, "oldRow": ""})
                from sync_patreon import nkey
                old.append((f"G{n}", {k for k in ((g.get("email") or "").strip().lower(), nkey(g.get("name"))) if k}, dt.date.fromisoformat(day), p.get("caption")))
                rows += 1
                print(f"guest promotion row {n}: {g.get('name')} {day} {hm} (Mission Control)")
        finally:
            self.sheet, self.tab = res_sheet, res_tab
        return copied, rows

    def promo_void(self, row, g, day="", hm=""):
        """Marks a promotion row as void (column J), so nobody posts a poster with the old date. Only if it is still this guest's row."""
        got = self.g.get(f"{SHEETS}/v4/spreadsheets/{self.sheet}/values/{self.tab}!B{row}", timeout=60); got.raise_for_status()
        mail = str(((got.json().get("values") or [[""]])[0] or [""])[0]).strip().lower()
        if mail and mail == (g.get("email") or "").strip().lower():
            self.write(f"J{row}", [[f"ENTFÄLLT, ersetzt durch Supporter-Slot {'.'.join(reversed(day.split('-')))} {hm}" if day else "ENTFÄLLT, Gast-Slot storniert (Resident geworden)"]])

    def guest_promo_rows(self):
        """Rows of "1. Guest Promotion" as old_promo_rows gives them (B e-mail, C DJ name, F caption, G day; rows as "G<row>")."""
        from sync_patreon import nkey
        got = self.g.get(f"{SHEETS}/v4/spreadsheets/{self.sheet}/values/{self.tab}!A:G", timeout=60); got.raise_for_status()
        out = []
        for r, row in enumerate(got.json().get("values", [])[1:], start=2):
            row = (row + [""] * 7)[:7]
            m = re.match(r"^\s*(\d{1,2})/(\d{1,2})/(\d{4})", row[6])
            if m:
                try:
                    out.append((f"G{r}", {k for k in (row[1].strip().lower(), nkey(row[2])) if k},
                                dt.date(int(m.group(3)), int(m.group(1)), int(m.group(2))), row[5]))
                except ValueError:
                    pass
        return out

    TRACK_LABEL = {"approved": "Angenommen, nach Music hochladen", "rotation": "In Rotation", "ended": "Bei Radio King löschen", "removed": "Gelöscht"}

    def tracks(self, conf):
        """Residents' tracks for the daily rotation, in the places of ISR's old "Releases" Google Form: once ISR accepts a track,
        the finished MP3 (title, DJ and cover inside) goes into the form's MP3 folder, the cover into its cover folder, and the
        track gets a row in the sheet "Releases" with the form's columns (time stamp, e-mail, artist, track name, MP3, cover),
        plus status and play count in columns I and J. Column I follows the admin page, so anything that uploads to Radio King
        (folder "Music") can read there what to add and what to delete. Once a track is deleted at Radio King ("Gelöscht"),
        its Drive copies go to the bin. Declined tracks never reach Drive."""
        res_sheet, res_tab = self.sheet, self.tab
        self.sheet, self.tab = conf.get("releaseSheetId") or RELEASE_SHEET_ID, "'" + (conf.get("releaseSheetTab") or SHEET_TAB) + "'"
        mp3_dir, cover_dir = conf.get("releaseMp3Folder") or RELEASE_MP3_FOLDER, conf.get("releaseCoverFolder") or RELEASE_COVER_FOLDER
        copied = rows = 0
        try:
            if not conf.get("releaseSheetInit"):
                self.write("I1:J1", [["Status (Website)", "Gespielt (Website)"]])
                self.patch("config/drive", {"releaseSheetInit": True})
            fresh = [x for st in ("approved", "rotation") for x in self.query("tracks", "status", st)]
            for tid, t in sorted(fresh, key=lambda x: x[1].get("t") or ""):
                if t.get("driveId") or not t.get("path"):
                    continue
                acc = self.get(f"access/{t.get('uid')}") or {} if t.get("uid") else {}
                base = re.sub(r"[\\/:*?\"<>|]+", "", f"{t.get('artist') or t.get('name') or ''} - {t.get('title') or 'Track'}").strip(" -")[:150]
                cover = OPEN + self.copy(t["coverPath"], f"{base} - COVER.jpg", cover_dir, "image/jpeg")[0] if t.get("coverPath") else ""
                fid, url = self.copy(t["path"], base + ".mp3", mp3_dir, "audio/mpeg"); copied += 1 + bool(cover)
                up = dt.datetime.fromisoformat((t.get("t") or dt.datetime.utcnow().isoformat() + "Z").replace("Z", "+00:00")).astimezone(ZoneInfo(TZ_NAME))
                n = self.next_row("A")
                plays = int(float(t.get("plays") or 0))
                # same columns as the old form: A time stamp, B e-mail, C artist, D track name, E MP3, F cover (G/H release questions stay empty)
                self.write(f"A{n}:F{n}", [[up.strftime("%m/%d/%Y %H:%M:%S"), cell(acc.get("email")), cell(t.get("artist") or t.get("name")), cell(t.get("title")), OPEN + fid, cover]])
                self.write(f"I{n}:J{n}", [[self.TRACK_LABEL.get(t.get("status"), ""), plays]])
                self.patch(f"tracks/{tid}", {"driveId": fid, "driveLink": url, "coverLink": cover, "sheetRow": n, "sheetStatus": t.get("status") or "", "sheetPlays": plays})
                rows += 1
            # status and plays in step with the admin page
            for st in ("approved", "rotation", "ended", "removed"):
                for tid, t in self.query("tracks", "status", st):
                    n, plays = t.get("sheetRow"), int(float(t.get("plays") or 0))
                    if not n or (t.get("sheetStatus") == st and int(float(t.get("sheetPlays") or 0)) == plays):
                        continue
                    self.write(f"I{n}:J{n}", [[self.TRACK_LABEL.get(st, st), plays]])
                    if st == "removed":
                        for fid in (t.get("driveId"), (t.get("coverLink") or "").replace(OPEN, "")):
                            if fid:
                                r = self.g.patch(f"{DRIVE}/drive/v3/files/{fid}", json={"trashed": True}, timeout=30)
                                if r.status_code not in (200, 404):
                                    r.raise_for_status()
                    self.patch(f"tracks/{tid}", {"sheetStatus": st, "sheetPlays": plays})
        finally:
            self.sheet, self.tab = res_sheet, res_tab
        return copied, rows

    def host(self, rid, q):
        """Tags the DJ as host on the Mixcloud upload ISR's uploader made ("hosts-0-username", Mixcloud Pro). Mixcloud only takes
        usernames that accepted an invitation to host on ISR's profile and silently ignores all others, so publish/{id}.hostSeen
        is only set once Mixcloud lists the DJ as host; until then it is tried again (see hosts())."""
        tok, user, url = os.environ.get("MIXCLOUD_TOKEN", "").strip(), q["host"], q.get("url") or ""
        key = "/" + url.split("mixcloud.com/", 1)[-1].strip("/") + "/"
        if not tok or "mixcloud.com/" not in url:
            return
        api = os.environ.get("MIXCLOUD_API", "https://api.mixcloud.com")

        def listed():
            r = requests.get(f"{api}{key}", timeout=30); r.raise_for_status()
            j = r.json()
            return j, user.lower() in [str(h.get("username") or "").lower() for h in j.get("hosts") or []]
        try:
            info, seen = listed()
            if not seen:
                r = requests.post(f"{api}/upload{key}edit/", headers={"Authorization": "Bearer " + tok},
                                  data={"name": info.get("name") or "", "hosts-0-username": user}, timeout=60)
                r.raise_for_status()
                seen = listed()[1]
            self.patch(f"publish/{rid}", {"hostSeen": seen, "hostTagged": seen, "hostError": "" if seen else "not accepted on Mixcloud yet"})
            if seen:
                print(f"publish: {user} is host on {key}")
        except Exception as e:  # e.g. 404 while Mixcloud still works on a new upload
            body = getattr(getattr(e, "response", None), "text", "") or ""
            self.patch(f"publish/{rid}", {"hostError": (str(e) + " " + body)[:300]})
            print(f"publish: host tag {user} on {key} failed: {e} {body[:200]}")

    def hosts(self):
        """Host tags that Mixcloud doesn't show yet: every HOST_HOURS, HOSTS_PER_RUN per run, for HOST_DAYS after the request."""
        now, n = dt.datetime.now(dt.timezone.utc), 0
        for rid, q in self.query("publish", "status", "done"):
            if n >= HOSTS_PER_RUN:
                break
            if q.get("kind") != "mixcloud" or not q.get("host") or q.get("hostSeen"):
                continue
            iso = lambda x: dt.datetime.fromisoformat(x.replace("Z", "+00:00")) if x else None
            sent, last = iso(q.get("t")), iso(q.get("hostTry"))
            if sent and now - sent > dt.timedelta(days=HOST_DAYS) or last and now - last < dt.timedelta(hours=HOST_HOURS):
                continue
            self.patch(f"publish/{rid}", {"hostTry": now.isoformat(timespec="seconds")}); n += 1
            self.host(rid, q)

    def residency(self, uid, slug):
        """Is the residency active? True while a resident login of this page is open (patreon_logins.py locks it when the
        membership ends or a payment is declined, and unlocks it when they are back). Looked up by page too, because a
        login can move to a new account. Preview and guest logins are no residency."""
        cache = self.__dict__.setdefault("_residency", {})
        if (uid, slug) not in cache:
            logins = [self.get(f"access/{uid}")] if uid else []
            if slug:
                logins += [a for _, a in self.query("access", "slug", slug)]
            cache[uid, slug] = any(a and not a.get("disabled") and a.get("role") not in ("preview", "guest") for a in logins)
        return cache[uid, slug]

    def from_shows(self):
        """Ticks "Mixcloud" / "SoundCloud" in the show upload (shows/{id}.pub, Dragan 25.12.2026): once the show has aired,
        each tick becomes a publish request (publish/show-{id}-{kind}) with the show's title, the genre and description
        written for these channels, the mix from Drive and the show's cover. publish() below does the rest.
        Aired = heard on Radio King (airedAt, scripts/show_aired.py), or marked "Programmiert" by ISR and the air time is over."""
        now = dt.datetime.now(ZoneInfo(TZ_NAME))
        for sid, sh in self.query("shows", "pubOpen", True):
            pub, start = sh.get("pub") or {}, air_start(sh)
            if sh.get("airedAt"):
                aired = dt.datetime.fromisoformat(sh["airedAt"].replace("Z", "+00:00"))
                ready = now > aired + dt.timedelta(minutes=PUBLISH_AFTER)
            else:
                aired = start
                ready = bool(start) and sh.get("status") == "done" and now > start + dt.timedelta(hours=3)
            if not ready or not sh.get("driveId") or not self.residency(sh.get("uid"), sh.get("slug")):
                continue
            for kind in ("mixcloud", "soundcloud"):
                rid = f"show-{sid}-{kind}"
                if not pub.get(kind) or self.get(f"publish/{rid}"):
                    continue
                # the DJ already sent this mix with the form in the tab after it aired: not a second time
                same = lambda q: q.get("kind") == kind and (q.get("title") or "").strip().lower() == (sh.get("title") or "").strip().lower()
                if any(same(q) and not q.get("show") and (q.get("t") or "") >= aired.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
                       for _, q in self.query("publish", "uid", sh.get("uid"))):
                    print(f"publish: {sh.get('name')} already sent {sh.get('title')} for {kind}"); continue
                self.create(f"publish/{rid}", {"uid": sh.get("uid"), "slug": sh.get("slug"), "name": sh.get("name"), "kind": kind,
                                               "title": sh.get("title"), "genre": pub.get("genre") or "", "description": pub.get("description") or "",
                                               "show": sid, "driveId": sh["driveId"], "airDate": sh.get("airDate") or "", "status": "new",
                                               **({"host": pub["host"]} if kind == "mixcloud" and pub.get("host") else {})}, {"t": now})
                print(f"publish: {sh.get('name')} - {sh.get('title')} aired, goes on {kind}")
            self.patch(f"shows/{sid}", {"pubOpen": False})

    def copy_in_drive(self, fid, name, parent):
        """Copies a file inside Drive (no download); returns the id of the copy."""
        q = name.replace(chr(92), "").replace(chr(39), chr(92) + chr(39))
        r = self.g.get(f"{DRIVE}/drive/v3/files", params={"q": f"name = '{q}' and '{parent}' in parents and trashed = false",
                                                          "fields": "files(id)"}, timeout=30); r.raise_for_status()
        if r.json().get("files"):  # already copied in an earlier run
            return r.json()["files"][0]["id"]
        r = self.g.post(f"{DRIVE}/drive/v3/files/{fid}/copy", params={"fields": "id", "supportsAllDrives": "true"},
                        json={"name": name, "parents": [parent]}, timeout=120); r.raise_for_status()
        return r.json()["id"]

    def show_cover(self, sid, conf, name, parent):
        """Cover of a show's Mixcloud/SoundCloud upload: the show's cover (cover_of), else its promo photo, else the photo from
        "Your page", as JPEG of at most 2000 px. Returns the Drive id, or "" when there is no usable photo (then it goes up without a cover)."""
        import io
        from PIL import Image, ImageOps
        sh = self.get(f"shows/{sid}") or {}
        for pick in (lambda: sh.get("coverLink") or "", lambda: self.promo_photo(sh, conf), lambda: self.poster_photo(sh.get("slug") or "", conf)):
            try:
                link = pick()
                if not link:
                    continue
                r = self.g.get(f"{DRIVE}/drive/v3/files/{link.replace(OPEN, '')}", params={"alt": "media", "supportsAllDrives": "true"}, timeout=120)
                r.raise_for_status()
                img = ImageOps.exif_transpose(Image.open(io.BytesIO(r.content))).convert("RGB")  # not readable: next photo
                img.thumbnail((2000, 2000))
                buf = io.BytesIO(); img.save(buf, "JPEG", quality=88); data = buf.getvalue()
                return self.put_image(data, name, parent)
            except Exception as e:
                print(f"publish: cover of {sh.get('title')} not usable: {e}")
        return ""

    def visibility(self, conf):
        """Uploads on Mixcloud and SoundCloud are only visible while the residency is active (Dragan 08.12. and 25.12.2026):
        hidden when it ends, visible again when the DJ is back, never deleted. Mixcloud: set to unlisted / published here.
        SoundCloud: the wish goes into column K of the sheet, ISR's uploader on the server switches the track and answers
        in column L. publish/{id}.hidden notes the state. Reposts are the DJ's own tracks and stay as they are."""
        tok, edits = os.environ.get("MIXCLOUD_TOKEN", "").strip(), 0
        for rid, q in self.query("publish", "status", "done"):
            kind, url = q.get("kind"), q.get("url") or ""
            if kind not in ("mixcloud", "soundcloud") or not url or not q.get("sheetRow"):
                continue
            hide = not self.residency(q.get("uid"), q.get("slug"))
            if bool(q.get("hidden")) == hide:
                continue
            if edits >= VISIBILITY_EDITS:
                break
            edits += 1
            if kind == "mixcloud":
                if not tok:
                    continue
                key = "/" + url.split("mixcloud.com/", 1)[-1].strip("/") + "/"
                r = requests.post(f"{os.environ.get('MIXCLOUD_API', 'https://api.mixcloud.com')}/upload{key}edit/",
                                  headers={"Authorization": "Bearer " + tok}, data={"unlisted" if hide else "publish": "1"}, timeout=60)
                if not r.ok:  # e.g. Mixcloud's edit limit: next run
                    print(f"publish: visibility of {key} not changed: {r.status_code} {r.text[:200]}"); continue
            else:
                sheet, tab = self.sheet, self.tab
                self.sheet, self.tab = PUBLISH[kind]["sheet"], "'Form Responses 1'"
                try:
                    if not conf.get("publishVisCol"):
                        self.write("K1:L1", [["Visibility (Website)", "Visibility (Bot)"]])
                        self.patch("config/drive", {"publishVisCol": True}); conf["publishVisCol"] = True
                    self.write(f"K{q['sheetRow']}", [["private" if hide else "public"]])
                finally:
                    self.sheet, self.tab = sheet, tab
            self.patch(f"publish/{rid}", {"hidden": hide})
            print(f"publish: {q.get('name')} - {q.get('title')} on {kind} {'hidden (residency over)' if hide else 'visible again (residency active)'}")

    PUBLISH_LABEL = {"mixcloud": "Mixcloud", "soundcloud": "SoundCloud", "repost": "Repost"}

    def publish(self, conf):
        """Residents' requests from the resident area (tab Your Shows, "Mixcloud & SoundCloud"), in the places of ISR's old
        Google Forms (PUBLISH above): the mix and cover go into the form's folders, the request gets a row with the form's
        columns, and ISR's uploader on the server does the rest exactly as before. Its "Bot-Status" (link or error) is
        read back, so the resident sees the link. Everything is the DJ's own (Dragan, 10.12.2026): title, genre (tag),
        description, the audio file (MP3 or WAV etc.) and the cover; only the DJ name comes from their login. The Firebase
        copies are deleted once they are in Drive."""
        res_sheet, res_tab = self.sheet, self.tab
        copied = rows = 0
        try:
            for rid, q in sorted(self.query("publish", "status", "new"), key=lambda x: x[1].get("t") or ""):
                kind = q.get("kind"); place = PUBLISH.get(kind)
                if not place or q.get("sheetRow"):
                    continue
                self.sheet, self.tab = place["sheet"], "'Form Responses 1'"
                acc = self.get(f"access/{q.get('uid')}") or {} if q.get("uid") else {}
                up = dt.datetime.fromisoformat((q.get("t") or dt.datetime.utcnow().isoformat() + "Z").replace("Z", "+00:00")).astimezone(ZoneInfo(TZ_NAME))
                if kind == "repost":
                    n = self.next_row("A")
                    self.write(f"A{n}:B{n}", [[up.strftime(place["ts"]), cell(q.get("link"))]])
                    self.patch(f"publish/{rid}", {"status": "sent", "sheetRow": n}); rows += 1
                    continue
                base = re.sub(r"[\\/:*?\"<>|]+", "", f"{q.get('title') or 'Mix'} - {q.get('name') or ''}").strip(" -")[:150]
                if not q.get("path") and not q.get("driveId"):
                    self.patch(f"publish/{rid}", {"status": "error", "error": "no mix"}); continue
                # the DJ's own file as uploaded (MP3, or WAV/AIFF/FLAC for the better quality), name keeps its type
                ext = (q.get("fileName") or "").rsplit(".", 1)[-1].lower() if "." in (q.get("fileName") or "") else "mp3"
                mime = {"mp3": "audio/mpeg", "wav": "audio/wav", "aif": "audio/aiff", "aiff": "audio/aiff", "flac": "audio/flac", "m4a": "audio/mp4"}.get(ext, "audio/mpeg")
                if q.get("driveId"):  # from the show upload: the mix is in Drive already (from_shows)
                    base = f"{base} ({q.get('airDate')})"  # weekly shows often keep their title
                    mp3 = self.copy_in_drive(q["driveId"], f"{base}.mp3", place["mp3"])
                    cover = self.show_cover(q.get("show"), conf, base + " - COVER.jpg", place["cover"]); copied += 1
                else:
                    mp3, cover = self.copy(q["path"], f"{base}.{ext}", place["mp3"], mime)[0], ""; copied += 1
                if q.get("coverPath"):
                    cover = self.copy(q["coverPath"], base + " - COVER.jpg", place["cover"], "image/jpeg")[0]; copied += 1
                n = self.next_row("A")
                # same columns as the old forms: A time stamp, B DJ name, (C stays), D mix name, E genres, F description, G MP3, H cover, I e-mail
                self.write(f"A{n}:B{n}", [[up.strftime(place["ts"]), cell(q.get("name"))]])
                self.write(f"D{n}:I{n}", [[cell(q.get("title")), cell(q.get("genre")), cell(q.get("description")),
                                           OPEN + mp3, OPEN + cover if cover else "", cell(acc.get("email"))]])
                if kind == "mixcloud" and q.get("host"):  # host tag (set by this job once the uploader is done, see host())
                    if not conf.get("publishHostCol"):
                        self.write("K1", [["Host (Website)"]]); self.patch("config/drive", {"publishHostCol": True}); conf["publishHostCol"] = True
                    self.write(f"K{n}", [[cell(q.get("host"))]])
                self.patch(f"publish/{rid}", {"status": "sent", "sheetRow": n}); rows += 1
                for path in (q.get("path"), q.get("coverPath")):  # the Drive copies are the ones the uploader reads
                    if path:
                        self.s.delete(self.gcs_obj(path), timeout=30)
            # the uploader's answer: "OK <date> <link>" or an error, written into Bot-Status
            for rid, q in self.query("publish", "status", "sent"):
                place = PUBLISH.get(q.get("kind"))
                if not place or not q.get("sheetRow"):
                    continue
                self.sheet, self.tab = place["sheet"], "'Form Responses 1'"
                r = self.g.get(f"{SHEETS}/v4/spreadsheets/{self.sheet}/values/{self.tab}!{place['bot']}{q['sheetRow']}", timeout=30)
                r.raise_for_status()
                bot = ((r.json().get("values") or [[""]])[0] or [""])[0].strip()
                if not bot:
                    continue
                url = next((w for w in bot.split() if w.startswith("https://")), "")
                if bot.upper().startswith("OK") and url:
                    self.patch(f"publish/{rid}", {"status": "done", "url": url})
                    if q.get("kind") == "mixcloud" and q.get("show") and "mixcloud.com/" in url:
                        # the show archive plays this upload and doesn't make its own (mixcloud_archive.py)
                        self.patch(f"shows/{q['show']}", {"mixcloudKey": "/" + url.split("mixcloud.com/", 1)[1].strip("/") + "/"})
                elif q.get("bot") != bot:
                    self.patch(f"publish/{rid}", {"bot": bot[:300]})  # an error: ISR sees it in the sheet (orange) and retries
            self.hosts()
        finally:
            self.sheet, self.tab = res_sheet, res_tab
        return copied, rows


def run(s, project):
    # a failure shows up on the admin page (Archiv in Google Drive) instead of only in the job log
    a = Archive(s, project)
    try:
        out = a.run()
    except Exception as e:
        msg = str(e)
        if getattr(e, "response", None) is not None:
            msg += " " + e.response.text[:200]
        try:
            a.patch("config/drive", {"error": "Archiv-Fehler: " + msg[:400]})
        except Exception:
            pass
        raise
    if out != "drive: not connected" and (a.get("config/drive") or {}).get("error", "").startswith("Archiv-Fehler"):
        a.patch("config/drive", {"error": ""})
    return out
