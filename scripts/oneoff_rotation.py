"""One-off (Dragan, 19.12.2026):
1. lets Claude's uploader on the server (service account isr-uploader) read the sheet "Releases" and the folder with the
   accepted rotation tracks, so it can put them into Radio King's folder "Music" (read-only, Dragan approved on the card);
2. declines every track still waiting in "Your Tracks" (Dragan: "du kannst heute alles ablehnen"), exactly like
   "Ablehnen" on the admin page: no mail, audio and cover deleted, status "declined"."""
import datetime as dt, os, sys
import requests
sys.path.insert(0, os.path.dirname(__file__))
from track_review import session, fs_all, drive_session, BUCKET, GCS

SA = "isr-uploader@isr-uploader-516006.iam.gserviceaccount.com"
FILES = {"sheet Releases": "1b16ArX5u9X2S1AcnaXwpqeyPezieYm2Vgd9TyT8EPY0",
         "MP3 folder": "14eFhkJZ36hto2oGqsGSJcnlQOApmzKa_fY_7ygc0zn3MAYOdfwJMGSanZwa4oM4vdBatkkDq"}
s, project = session()
base = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"
g = drive_session(s, base)
for name, fid in FILES.items():
    r = g.post(f"https://www.googleapis.com/drive/v3/files/{fid}/permissions", params={"sendNotificationEmail": "false", "supportsAllDrives": "true"},
               json={"type": "user", "role": "reader", "emailAddress": SA}, timeout=30) if g else None
    print(name, "no Drive connection" if r is None else (r.status_code, "shared read-only" if r.ok else r.text[:200]))

now = dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")
n = 0
for tid, t in fs_all(s, base, "tracks"):
    if t.get("status") != "new":
        continue
    for p in (t.get("path"), t.get("coverPath")):
        if p:
            r = s.delete(f"{GCS}/storage/v1/b/{BUCKET}/o/{requests.utils.quote(p, safe='')}", timeout=30)
            if r.status_code not in (200, 204, 404):
                print("could not delete", p, r.status_code)
    r = s.patch(f"{base}/tracks/{tid}", params=[("updateMask.fieldPaths", k) for k in ("status", "path", "coverPath", "doneAt", "doneBy")],
                json={"fields": {"status": {"stringValue": "declined"}, "path": {"stringValue": ""}, "coverPath": {"stringValue": ""},
                                 "doneAt": {"timestampValue": now}, "doneBy": {"stringValue": "claude"}}}, timeout=30)
    r.raise_for_status(); n += 1
    print("declined:", t.get("artist") or t.get("name"), "-", t.get("title"))
print(f"{n} tracks declined")
