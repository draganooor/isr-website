"""One-off (Dragan 19.12.2026): residents with an open Mission Control login who never signed in, for an Instagram DM
reminder. Same rule as admin/signups.js. Writes /tmp/never.json (encrypted by the workflow, nothing personal logged)."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session
from paypal_donations import FS, _val

s, project = session()
fs = FS(s, project)
first = {}
for _, a in fs.query("activity", "kind", "login"):
    if a.get("uid"):
        first[a["uid"]] = 1
acc, token = {}, None
while True:
    r = s.get(f"{fs.base}/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
    j = r.json()
    for d in j.get("documents", []):
        acc[d["name"].rsplit("/", 1)[1]] = {k: _val(v) for k, v in d.get("fields", {}).items()}
    token = j.get("nextPageToken")
    if not token:
        break
res = {u: a for u, a in acc.items() if a.get("role") != "guest" and not a.get("test") and not a.get("disabled")}
out = [{"uid": u, "name": a.get("name"), "email": a.get("email"), "slug": a.get("slug"), "tier": a.get("tier"),
        "lang": a.get("lang"), "langs": a.get("langs")} for u, a in res.items() if u not in first]
json.dump({"residents": len(res), "signed_in": sum(1 for u in res if u in first), "never": out}, open("/tmp/never.json", "w"), default=str)
print(len(res), "residents,", len(out), "never signed in")
