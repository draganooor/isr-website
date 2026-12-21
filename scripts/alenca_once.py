"""One-off read: why John Alenca has two slots in the week of 21.12.2026 (access, spins, calbook, slots, activity)."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session
from paypal_donations import FS
from booking_rules import _all
s, project = session()
fs = FS(s, project)
out = {}
uids = [u for u, a in _all(s, fs, "access") if a.get("slug") == "john-alenca" or "alenca" in str(a.get("email", "")).lower()]
for u in uids:
    a = fs.get(f"access/{u}") or {}
    out[u] = {
        "access": {k: a.get(k) for k in ("slug", "tier", "profile", "profileBy", "role", "disabled", "created", "createdAt")},
        "spins": [f for _, f in _all(s, fs, "spins") if f.get("uid") == u],
        "calbook": fs.get(f"calbook/{u}"),
        "slots": [dict(f, id=i) for i, f in _all(s, fs, "slots") if f.get("uid") == u],
        "bookrules_max": (fs.get(f"bookrules/{u}") or {}).get("max"),
        "activity": [f for _, f in _all(s, fs, "activity") if f.get("uid") == u][-80:],
    }
json.dump(out, open("/tmp/report.json", "w"), default=str)
print("uids", len(uids))
