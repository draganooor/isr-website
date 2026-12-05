"""One-off: brings tracks a resident sent through the old "Releases" Google Form into the website's track submissions
(Firestore "tracks", status "new"), so ISR can listen, accept or decline them on the admin page like any upload from
"Your Tracks". Nothing is accepted here and no email goes out.

For each matching sheet row: MP3 and cover are read from ISR's Drive, the cover is cut to a square JPEG (max 1400 px),
the audio becomes MP3 192 kbps constant with title, artist and cover inside (same as portal/convert.js), both go to
Firebase Storage under tracks/<uid>/, and a "tracks" document is added. driveId, coverLink and sheetRow point at the
existing form uploads and row, so accepting a track later does not copy it a second time into the Releases sheet.
Running it again skips tracks that are already there (same resident and title).

Env: GCP_SA_KEY, GOOGLE_OAUTH_SECRET, IMPORT_SLUG (resident slug), IMPORT_ARTIST (column C), IMPORT_SINCE (MM/DD/YYYY)."""
import datetime as dt, os, re, subprocess, sys, tempfile, unicodedata
from zoneinfo import ZoneInfo
import requests
sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session
from archive_drive import Archive, DRIVE, SHEETS, RELEASE_SHEET_ID, OPEN
from paypal_donations import FS, _enc as _fenc

BUCKET = os.environ.get("STORAGE_BUCKET", "isr-chat.firebasestorage.app")
TZ = ZoneInfo("Europe/Madrid")


def file_id(link):
    m = re.search(r"(?:id=|/d/)([\w-]+)", link or "")
    return m.group(1) if m else None


def safe(s):  # portal/fb.js safeName
    s = unicodedata.normalize("NFKD", str(s))
    return re.sub(r"-+", "-", re.sub(r"[^\w.-]+", "-", s, flags=re.A))[-80:]


def enc(x):  # whole numbers as integers, like the browser writes them (sheetRow ends up in an A1 range)
    return {"integerValue": str(x)} if isinstance(x, int) and not isinstance(x, bool) else _fenc(x)


def upload(s, path, local, mime):
    with open(local, "rb") as f:
        r = s.post(f"https://storage.googleapis.com/upload/storage/v1/b/{BUCKET}/o", params={"uploadType": "media", "name": path},
                   headers={"Content-Type": mime}, data=f, timeout=600)
    r.raise_for_status()


def main():
    slug, artist_col, since = os.environ["IMPORT_SLUG"], os.environ["IMPORT_ARTIST"], os.environ["IMPORT_SINCE"]
    s, project = session()
    fs, a = FS(s, project), Archive(s, project)
    if not a.connect():
        sys.exit("Google Drive is not connected (admin page) or GOOGLE_OAUTH_SECRET missing")

    accs = [x for x in fs.query("access", "slug", slug) if not x[1].get("disabled")]
    email = os.environ.get("IMPORT_EMAIL", "").strip()
    if not accs and email:
        # the DJ has no login yet: a stand-in entry (no Firebase account behind it, so nobody can sign in with it) keeps the
        # tracks alive (track_plays.run removes tracks without an active login) and gives "Annehmen" the address for the mail.
        # Writing it sends no email.
        fs.set(f"access/releases-{slug}", {"slug": slug, "name": os.environ["IMPORT_ARTIST"], "email": email, "isNew": False,
                                           "disabled": False, "via": "releases-import", "t": dt.datetime.now(dt.timezone.utc)})
        print("no login yet: stand-in login created")
        accs = [x for x in fs.query("access", "slug", slug) if not x[1].get("disabled")]
    if len(accs) != 1:
        r = s.get(f"{fs.base}/access", params={"pageSize": 300, "mask.fieldPaths": ["slug", "name", "disabled"]}, timeout=30); r.raise_for_status()
        print("logins:", [(d["fields"].get("slug", {}).get("stringValue"), d["fields"].get("name", {}).get("stringValue"),
                           "disabled" in d["fields"]) for d in r.json().get("documents", [])])
        sys.exit(f"resident login for '{slug}': found {len(accs)} active, need exactly 1; nothing imported")
    uid, acc = accs[0]
    print("resident:", acc.get("name"), uid)
    have = {x.get("title", "").strip().lower() for _, x in fs.query("tracks", "uid", uid)}

    r = a.g.get(f"{SHEETS}/v4/spreadsheets/{RELEASE_SHEET_ID}/values/'Form Responses 1'!A:J", timeout=30); r.raise_for_status()
    since_d = dt.datetime.strptime(since, "%m/%d/%Y")
    rows = []
    for n, row in enumerate(r.json().get("values", []), start=1):
        if n == 1 or len(row) < 6 or row[2].strip().lower() != artist_col.lower():
            continue
        t = dt.datetime.strptime(row[0], "%m/%d/%Y %H:%M:%S")
        if t >= since_d:
            rows.append((n, t.replace(tzinfo=TZ), row))
    print(f"{len(rows)} sheet rows for {artist_col} since {since}")

    done = 0
    for n, t, row in rows:
        artist, title = row[2].strip(), row[3].strip()
        if title.lower() in have:
            print(f"row {n}: '{title}' already in tracks, skipped"); continue
        mp3_id, cover_id = file_id(row[4]), file_id(row[5])
        with tempfile.TemporaryDirectory() as d:
            meta = a.g.get(f"{DRIVE}/drive/v3/files/{mp3_id}", params={"fields": "name"}, timeout=30); meta.raise_for_status()
            orig = meta.json()["name"]
            for fid, out in ((mp3_id, "in.audio"), (cover_id, "in.img")):
                with a.g.get(f"{DRIVE}/drive/v3/files/{fid}", params={"alt": "media"}, stream=True, timeout=300) as g:
                    g.raise_for_status()
                    with open(f"{d}/{out}", "wb") as f:
                        for c in g.iter_content(1 << 20):
                            f.write(c)
            # square cover, center-cropped, at most 1400 px (resident/tracks.js)
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f"{d}/in.img", "-vf",
                            "crop='min(iw,ih)':'min(iw,ih)',scale='min(1400,iw)':-1", "-q:v", "3", f"{d}/cover.jpg"], check=True)
            br = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_name,bit_rate",
                                 "-of", "csv=p=0", f"{d}/in.audio"], capture_output=True, text=True, check=True).stdout.strip()
            copy = br == "mp3,192000"
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f"{d}/in.audio", "-i", f"{d}/cover.jpg", "-map", "0:a:0", "-map", "1:0",
                            "-c:v", "copy", "-disposition:v", "attached_pic", "-metadata:s:v", "title=Album cover", "-metadata:s:v", "comment=Cover (front)",
                            "-map_metadata", "-1", *(["-c:a", "copy"] if copy else ["-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "192k"]),
                            "-id3v2_version", "3", "-metadata", f"title={title}", "-metadata", f"artist={artist}", "-metadata", "album=Ibiza Stardust Radio",
                            f"{d}/out.mp3"], check=True)
            base = re.sub(r"\s+", " ", re.sub(r"[^\w .()&-]+", "", unicodedata.normalize("NFKD", f"{artist} - {title}"), flags=re.A)).strip()[:100] or "track"
            name = base + ".mp3"
            stamp = int(t.timestamp() * 1000)
            path, cover_path = f"tracks/{uid}/{stamp}-{safe(name)}", f"tracks/{uid}/{stamp}-cover.jpg"
            upload(s, cover_path, f"{d}/cover.jpg", "image/jpeg")
            upload(s, path, f"{d}/out.mp3", "audio/mpeg")
            size = os.path.getsize(f"{d}/out.mp3")
        doc = {
            "uid": uid, "slug": slug, "name": acc.get("name") or artist, "artist": artist, "title": title, "path": path,
            "fileName": name, "size": size, "coverPath": cover_path, "converted": not copy, "origName": orig[-200:], "status": "new",
            "t": t, "source": "releases-form",
            # already in the Releases sheet and its Drive folders: accepting must not add a second row (archive_drive.tracks)
            "driveId": mp3_id, "driveLink": f"https://drive.google.com/file/d/{mp3_id}/view", "coverLink": OPEN + cover_id,
            "sheetRow": n, "sheetStatus": "new", "sheetPlays": 0}
        s.post(f"{fs.base}/tracks", json={"fields": {k: enc(v) for k, v in doc.items()}}, timeout=30).raise_for_status()
        done += 1
        print(f"row {n}: '{title}' imported ({'tags only' if copy else 'converted from ' + br}, {size // 1024} KB)")
    print(f"done: {done} imported")


if __name__ == "__main__":
    main()
