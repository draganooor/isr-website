"""Declines tracks waiting in "Your Tracks" (Dragan, 19.12.2026: Claude pre-selects and declines clear cases himself),
exactly like "Ablehnen" on the admin page: no mail, audio and cover deleted, status "declined".
TRACK_IDS: Firestore ids, separated by commas or spaces. Only tracks still "new" are touched."""
import datetime as dt, os, re, sys
import requests
sys.path.insert(0, os.path.dirname(__file__))
from track_review import session, BUCKET, GCS, val

ids = [x for x in re.split(r"[,\s]+", os.environ.get("TRACK_IDS", "")) if re.fullmatch(r"[A-Za-z0-9]{10,40}", x)]
s, project = session()
base = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"
now = dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")
for tid in ids:
    r = s.get(f"{base}/tracks/{tid}", timeout=30)
    if not r.ok:
        print(tid, "not found"); continue
    t = {k: val(v) for k, v in r.json().get("fields", {}).items()}
    if t.get("status") != "new":
        print(tid, "skipped, status", t.get("status")); continue
    for p in (t.get("path"), t.get("coverPath")):
        if p:
            d = s.delete(f"{GCS}/storage/v1/b/{BUCKET}/o/{requests.utils.quote(p, safe='')}", timeout=30)
            if d.status_code not in (200, 204, 404):
                print("could not delete", p, d.status_code)
    s.patch(f"{base}/tracks/{tid}", params=[("updateMask.fieldPaths", k) for k in ("status", "path", "coverPath", "doneAt", "doneBy")],
            json={"fields": {"status": {"stringValue": "declined"}, "path": {"stringValue": ""}, "coverPath": {"stringValue": ""},
                             "doneAt": {"timestampValue": now}, "doneBy": {"stringValue": "claude"}}}, timeout=30).raise_for_status()
    print("declined:", t.get("artist") or t.get("name"), "-", t.get("title"))
