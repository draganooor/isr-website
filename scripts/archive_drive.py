"""Archive of every show upload in ISR's own Google Drive, with a Google Sheet to find each mix.

Runs inside the calendar sync loop (every 5 minutes, see sync_calendar.py):
1. Every uploaded show (and the DJ's portrait photo) is copied from Firebase Storage into
   Drive: "ISR Mixes/<year>/<DJ>/2026-12-11_0600_DJ-Name_Show-title.mp3". The original file
   name the DJ used is kept in the sheet, so every mix can be found again.
2. Each show gets one row in the sheet "ISR Uploads" (inside "ISR Mixes"): air date, time, DJ,
   title, link to the mix, original file name, photo link, caption, upload time, status.
   When ISR marks the show as aired in the admin page, the status turns to "Eingespielt".
The Firebase copy stays until the show is marked as aired (the admin page deletes it then).

Google access: ISR connects its Google account once on the admin page ("Mit Google Drive
verbinden", only the drive.file scope: the app sees only the files it created). The page leaves
a one-time code in config/driveConnect; this script swaps it for a refresh token, kept in
private/google, which no browser can read (Firestore rules deny it). Needs the repository
secret GOOGLE_OAUTH_SECRET (client secret of the OAuth client whose ID is in config/drive)."""
import datetime as dt, os, re, unicodedata
import requests

TZ_NAME = "Europe/Madrid"
BUCKET = os.environ.get("STORAGE_BUCKET", "isr-chat.firebasestorage.app")
GCS = os.environ.get("GCS_BASE", "https://storage.googleapis.com")
DRIVE = os.environ.get("DRIVE_BASE", "https://www.googleapis.com")
SHEETS = os.environ.get("SHEETS_BASE", "https://sheets.googleapis.com")
TOKEN_URL = os.environ.get("TOKEN_URL", "https://oauth2.googleapis.com/token")
FOLDER = "application/vnd.google-apps.folder"
HEAD = ["Sendetermin", "Uhrzeit", "DJ", "Showtitel", "Mix", "Originaldatei", "Foto", "Caption", "Hochgeladen", "Status"]
CHUNK = 64 * 256 * 1024  # 16 MB, Drive wants multiples of 256 KB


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
    return "'" + x if x[:1] in "=+-@" else x  # keep captions like "@artist …" as text


def link(url, label):
    return f'=HYPERLINK("{url}","{label.replace(chr(34), chr(39))}")' if url else ""


class Archive:
    def __init__(self, s, project):
        self.s = s  # service-account session (Firestore + Storage)
        self.fs = os.environ.get("FS_BASE", "https://firestore.googleapis.com/v1") + f"/projects/{project}/databases/(default)/documents"
        self.root = self.fs.split("/projects/")[0]
        self.g = requests.Session()  # ISR's Google account (Drive + Sheets)
        self.folders = {}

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
    def folder(self, name, parent):
        key = (name, parent)
        if key in self.folders:
            return self.folders[key]
        q = f"name = '{name.replace(chr(92), '').replace(chr(39), chr(92) + chr(39))}' and mimeType = '{FOLDER}' and trashed = false" + (f" and '{parent}' in parents" if parent else "")
        r = self.g.get(f"{DRIVE}/drive/v3/files", params={"q": q, "fields": "files(id)", "spaces": "drive"}, timeout=30); r.raise_for_status()
        f = r.json().get("files")
        fid = f[0]["id"] if f else self.g.post(f"{DRIVE}/drive/v3/files", params={"fields": "id"}, timeout=30,
                                             json={"name": name, "mimeType": FOLDER, **({"parents": [parent]} if parent else {})}).json()["id"]
        self.folders[key] = fid
        return fid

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

    def sheet(self, priv, root):
        if priv.get("sheet"):
            return priv["sheet"]
        body = {"properties": {"title": "ISR Uploads", "timeZone": TZ_NAME, "locale": "en_GB"},
                "sheets": [{"properties": {"title": "Uploads", "gridProperties": {"frozenRowCount": 1}},
                            "data": [{"rowData": [{"values": [{"userEnteredValue": {"stringValue": h},
                                                               "userEnteredFormat": {"textFormat": {"bold": True}}} for h in HEAD]}]}]}]}
        r = self.g.post(f"{SHEETS}/v4/spreadsheets", json=body, timeout=30); r.raise_for_status()
        sid = r.json()["spreadsheetId"]
        par = self.g.get(f"{DRIVE}/drive/v3/files/{sid}", params={"fields": "parents"}, timeout=30).json().get("parents", [])
        self.g.patch(f"{DRIVE}/drive/v3/files/{sid}", params={"addParents": root, "removeParents": ",".join(par)}, timeout=30).raise_for_status()
        self.patch("private/google", {"sheet": sid})
        self.patch("config/drive", {"sheetUrl": f"https://docs.google.com/spreadsheets/d/{sid}/edit",
                                    "folderUrl": f"https://drive.google.com/drive/folders/{root}"})
        priv["sheet"] = sid
        return sid

    def run(self):
        priv = self.connect()
        if not priv:
            return "drive: not connected"
        root = self.folder("ISR Mixes", None)
        sid = self.sheet(priv, root)
        dj_dir = lambda year, name: self.folder(name or "Unbekannt", self.folder(year, root))
        copied = rows = 0

        # portrait photos first: the photo is uploaded just before its show, so the show row can link it
        for pid, p in self.query("promo", "status", "new"):
            if p.get("archived"):
                continue
            day = p.get("showDate") or (p.get("t") or "")[:10] or dt.date.today().isoformat()
            links = []
            for i, f in enumerate(p.get("files") or []):
                ext = (f.get("name") or "").rsplit(".", 1)[-1].lower() if "." in (f.get("name") or "") else "jpg"
                nm = f"{day}_{slug(p.get('name'))}_Foto{'' if i == 0 else '-' + str(i + 1)}.{ext}"
                links.append(self.copy(f["path"], nm, dj_dir(day[:4], p.get("name")), f.get("type") or "image/jpeg")[1]); copied += 1
            self.patch(f"promo/{pid}", {"archived": True, "driveLink": links[0] if links else ""})

        promos = {}
        for sid_, sh in self.query("shows", "status", "new"):
            if sh.get("driveId") or not sh.get("path"):
                continue
            uid, day = sh.get("uid"), sh.get("airDate") or ""
            if uid not in promos:
                promos[uid] = self.query("promo", "uid", uid)
            photo = next((p.get("driveLink") for _, p in promos[uid] if p.get("showDate") == day and p.get("driveLink")), "")
            ext = (sh.get("fileName") or "mix.mp3").rsplit(".", 1)[-1].lower()
            nm = f"{day}_{(sh.get('airTime') or '').replace(':', '')}_{slug(sh.get('name'))}_{slug(sh.get('title'))}.{ext}".replace("__", "_")
            fid, url = self.copy(sh["path"], nm, dj_dir(day[:4] or str(dt.date.today().year), sh.get("name")), "audio/mpeg"); copied += 1
            row = [cell(day), cell(sh.get("airTime")), cell(sh.get("name")), cell(sh.get("title")), link(url, nm),
                   cell(sh.get("origName") or sh.get("fileName")), link(photo, "Foto"), cell(sh.get("caption")),
                   cell((sh.get("t") or "")[:16].replace("T", " ")), "Neu"]
            r = self.g.post(f"{SHEETS}/v4/spreadsheets/{sid}/values/Uploads!A1:append",
                            params={"valueInputOption": "USER_ENTERED", "insertDataOption": "INSERT_ROWS"}, json={"values": [row]}, timeout=30)
            r.raise_for_status()
            n = int(re.search(r"(\d+)$", r.json()["updates"]["updatedRange"].split(":")[0]).group(1))
            self.patch(f"shows/{sid_}", {"driveId": fid, "driveLink": url, "sheetRow": n, "archive": "new"}); rows += 1

        # aired shows: status column
        for sid_, sh in self.query("shows", "archive", "new"):
            if sh.get("status") != "new" and sh.get("sheetRow"):
                self.g.put(f"{SHEETS}/v4/spreadsheets/{sid}/values/Uploads!J{sh['sheetRow']}", params={"valueInputOption": "RAW"},
                           json={"values": [["Eingespielt"]]}, timeout=30).raise_for_status()
                self.patch(f"shows/{sid_}", {"archive": "done"})
        return f"drive: files copied {copied}, sheet rows {rows}"


def run(s, project):
    return Archive(s, project).run()
