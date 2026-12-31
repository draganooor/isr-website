"""Brings the open guest submissions of the old Google Form into the admin page (tab "Gäste").

The old form ("3. Guest Submissions") keeps collecting mixes until the new /guest page replaces it.
Every WHITE row from 2026 on (white = nobody has looked at it yet) becomes one document in "guests"
with status "new", so ISR can listen and accept or decline on the admin page like any new guest.

Rules:
- The sheet is only read, never written or recoloured, and nothing in Drive is changed or deleted.
- Each row becomes a document only once (document id "gs-" + the Drive id of the mix). A guest declined or
  accepted on the admin page stays so, even if the row is still white.
- The mix and the photo already sit in "GS MP3"/"GS Photo" and the row already exists, so the document gets
  driveId/driveLink/photoLink right away: archive_drive.guests() then never copies it again and never adds a
  second sheet row when ISR accepts it. It also gets no "archive" field, so the sheet sync never touches the row.
- To play the mix on the admin page, a copy goes into Firebase Storage (guests/import/…), a few per run. The
  admin page deletes that copy on decline or once the show is aired; the Drive original always stays.
- A row that is no longer white (handled in the sheet the old way) while its document is still "new" leaves
  the "Neu" list (status "sheet") and its Storage copy is deleted.
- Rows that ISR's own page wrote (an accepted guest from /guest, archive_drive.guests()) are no submissions of the old
  form, although they are white too: they are never imported. Copies made before this rule (31.12.2026: accepted guests
  were back in the "Neu" list an hour later) leave the list the same way, without any mail.
Values are taken over exactly as the DJ typed them (copy & paste rule)."""
import datetime as dt, re, time
from zoneinfo import ZoneInfo
import requests

TZ = ZoneInfo("Europe/Madrid")
FIRST_YEAR = 2026
EVERY = 3600          # read the sheet once an hour
COPY_SECONDS = 180    # at most 3 minutes of copying per sync run
ID = re.compile(r"[?&]id=([\w-]+)|/d/([\w-]+)")


def drive_ids(cell):
    return [a or b for a, b in ID.findall(cell or "")]


def white(cell):
    c = (cell.get("effectiveFormat") or {}).get("backgroundColor") or {}
    if not c:
        return True
    return all(float(c.get(k, 0)) >= 0.95 for k in ("red", "green", "blue"))  # white or the light grey table stripe


def stamp(s):
    try:
        return dt.datetime.strptime(s.strip(), "%d.%m.%Y %H:%M:%S").replace(tzinfo=TZ)
    except ValueError:
        return None


class Importer:
    def __init__(self, a, conf):
        self.a, self.conf = a, conf
        from archive_drive import GUEST_SHEET_ID
        self.sheet = conf.get("guestSheetId") or GUEST_SHEET_ID
        self.tab = conf.get("guestSheetTab") or "Form Responses 1"

    def rows(self):
        """(row number, values, is white) of every row from FIRST_YEAR on."""
        from archive_drive import SHEETS
        g = self.a.g
        r = g.get(f"{SHEETS}/v4/spreadsheets/{self.sheet}/values/'{self.tab}'!A:A", timeout=60); r.raise_for_status()
        col = r.json().get("values", [])
        first = next((i + 1 for i, v in enumerate(col) if v and (stamp(v[0]) or dt.datetime.min.replace(tzinfo=TZ)).year >= FIRST_YEAR), 0)
        if not first:
            return []
        r = g.get(f"{SHEETS}/v4/spreadsheets/{self.sheet}", timeout=120, params={
            "ranges": f"'{self.tab}'!A{first}:P{len(col)}", "includeGridData": "true",
            "fields": "sheets.data(startRow,rowData.values(formattedValue,effectiveFormat.backgroundColor))"})
        r.raise_for_status()
        data = r.json()["sheets"][0]["data"][0]
        out = []
        for i, row in enumerate(data.get("rowData", [])):
            cells = row.get("values", [])
            vals = [(c.get("formattedValue") or "") for c in cells] + [""] * 16
            if not cells or not (stamp(vals[0]) and stamp(vals[0]).year >= FIRST_YEAR):
                continue
            out.append((data.get("startRow", first - 1) + i + 1, vals[:16], white(cells[0])))
        return out

    def sync(self):
        a = self.a
        have = {gid: g for gid, g in a.query("guests", "imported", True)}
        # rows first, then the guests they may belong to: a row written in between is recognised too
        rows = self.rows()
        own = {g["driveId"] for st in ("new", "done") for _, g in a.query("guests", "archive", st) if g.get("driveId")}
        made = left = 0
        for n, v, is_white in rows:
            mp3 = drive_ids(v[14])
            if not mp3:
                continue
            gid = "gs-" + mp3[0]
            if gid in have:
                g = have[gid]
                if (not is_white or mp3[0] in own) and g.get("status") == "new":
                    for p in (g.get("path"), g.get("photoPath")):
                        if p:
                            a.s.delete(f"{a.gcs_obj(p)}", timeout=30)
                    a.patch(f"guests/{gid}", {"status": "sheet", "path": "", "photoPath": ""}); left += 1
                continue
            if not is_white or mp3[0] in own:
                continue
            photos = drive_ids(v[13])
            # columns of the old form: A time stamp, B e-mail, C first name, D surname, E Instagram, F DJ name, H set title,
            # I e-mail, J bio, K genre, L country, M tracklist, N photo, O mix, P experience
            doc = {"imported": True, "status": "new", "importRow": n, "uid": "",
                   "email": (v[1] or v[8]).strip().lower(), "firstName": v[2], "lastName": v[3], "instagram": v[4],
                   "name": v[5], "title": v[7], "bio": v[9], "genre": v[10], "country": v[11], "tracklist": v[12],
                   "experience": v[15], "caption": "",
                   "driveId": mp3[0], "driveLink": "https://drive.google.com/open?id=" + mp3[0],
                   "photoLink": ("https://drive.google.com/open?id=" + photos[0]) if photos else "",
                   "photoDriveId": photos[0] if photos else "", "path": "", "photoPath": "", "copy": "pending"}
            a.create(f"guests/{gid}", doc, ts={"t": stamp(v[0])})
            made += 1
        return made, left

    def copy_files(self):
        """Puts the Drive files of imported guests into Firebase Storage so the admin page can play them."""
        from archive_drive import DRIVE
        a, t0, done = self.a, time.time(), 0
        for gid, g in sorted(a.query("guests", "copy", "pending"), key=lambda x: x[1].get("t") or ""):  # oldest first, like the admin list
            if time.time() - t0 > COPY_SECONDS:
                break
            if g.get("status") != "new":
                a.patch(f"guests/{gid}", {"copy": "skipped"}); continue
            upd = {"copy": "done"}
            try:
                for key, fid in (("photoPath", g.get("photoDriveId")), ("path", g.get("driveId"))):
                    if not fid or g.get(key):
                        continue
                    m = a.g.get(f"{DRIVE}/drive/v3/files/{fid}", params={"fields": "name,size,mimeType", "supportsAllDrives": "true"}, timeout=30)
                    if m.status_code == 404:
                        upd["copy"] = "missing"; continue
                    m.raise_for_status(); m = m.json()
                    name = re.sub(r"[^\w.-]+", "_", m.get("name") or "file")[-80:]
                    path = f"guests/import/{gid}-{key}-{name}"
                    mime = m.get("mimeType") or "application/octet-stream"
                    src = a.g.get(f"{DRIVE}/drive/v3/files/{fid}", params={"alt": "media", "supportsAllDrives": "true"}, stream=True, timeout=120)
                    src.raise_for_status()
                    a.upload(path, src.iter_content(1024 * 1024), int(m.get("size") or 0), mime)
                    upd[key] = path
                    if key == "path":
                        upd.update({"size": int(m.get("size") or 0), "fileName": m.get("name") or ""})
                    else:
                        upd["photoName"] = m.get("name") or ""
                    a.patch(f"guests/{gid}", {key: path})  # keep progress if the run stops
                done += 1
            except requests.RequestException as e:
                print("guest import copy failed:", gid, e)
                continue
            a.patch(f"guests/{gid}", upd)
        return done


def run(a, conf):
    imp = Importer(a, conf)
    made = left = 0
    last = float(conf.get("guestImportAt") or 0)
    if time.time() - last > EVERY:
        made, left = imp.sync()
        a.patch("config/drive", {"guestImportAt": int(time.time())})
    copied = imp.copy_files()
    return f"guest import: new {made}, handled in sheet {left}, files copied {copied}"
