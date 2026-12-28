"""One-off read (28.12.2026): Pkb upload vs. calendar slot of Pako Barba."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session
from paypal_donations import FS
s, project = session()
fs = FS(s, project)
sh = fs.get("shows/ZjvDdfEmc3yVkYhp8yQX") or {}
u = sh.get("uid")
a = fs.get(f"access/{u}") or {}
out = {"show": {k: sh.get(k) for k in ("uid", "slug", "name", "title", "airDate", "airTime", "status", "t")},
       "access": {k: a.get(k) for k in ("slug", "name", "tier", "role", "email")}, "calbook": fs.get(f"calbook/{u}")}
json.dump(out, open("/tmp/report.json", "w"), default=str)
print("ok")
