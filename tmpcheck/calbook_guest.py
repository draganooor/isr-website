# One-off (23.12.2026), read only: guest items in calbook (PR 447).
import sys
sys.path.insert(0, "scripts")
import sync_calendar as sc
from paypal_donations import FS
s, project = sc.session()
fsb = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"
fs = FS(s, project)
tok = None
while True:
    j = s.get(fsb + "/calbook", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=30).json()
    for d in j.get("documents", []):
        uid = d["name"].rsplit("/", 1)[1]
        items = [x["mapValue"]["fields"] for x in d.get("fields", {}).get("items", {}).get("arrayValue", {}).get("values", [])]
        g = [f'{x["date"]["stringValue"]} {int(x["hour"]["integerValue"]):02d}' for x in items if x.get("guest", {}).get("booleanValue")]
        if g:
            print("GUEST", (fs.get(f"access/{uid}") or {}).get("name"), "|", ", ".join(g), "| updated", d.get("fields", {}).get("updated", {}).get("timestampValue"))
    tok = j.get("nextPageToken")
    if not tok: break
