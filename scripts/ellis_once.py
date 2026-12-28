"""One-off read (28.12.2026): DJ Ellis Dee show upload for 31.12. 18:00 without a calendar slot; upcoming shows of all DJs."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session
from paypal_donations import FS
from booking_rules import _all
s, project = session()
fs = FS(s, project)
out = {"ellis": {}}
uids = [u for u, a in _all(s, fs, "access") if a.get("slug") == "dj-ellis-dee" or "djellisdee" in str(a.get("email", "")).lower()]
shows = list(_all(s, fs, "shows"))
for u in uids:
    a = fs.get(f"access/{u}") or {}
    out["ellis"][u] = {
        "access": {k: a.get(k) for k in ("slug", "tier", "role", "disabled", "name")},
        "calbook": fs.get(f"calbook/{u}"),
        "slots": [dict(f, id=i) for i, f in _all(s, fs, "slots") if f.get("uid") == u],
        "bookrules": fs.get(f"bookrules/{u}"),
        "shows": [dict({k: v for k, v in f.items() if k not in ("caption",)}, id=i) for i, f in shows if f.get("uid") == u],
        "activity": [f for _, f in _all(s, fs, "activity") if f.get("uid") == u][-60:],
    }
out["slot_2026-12-31_18"] = fs.get("slots/2026-12-31_18")
keys = ("uid", "slug", "name", "djName", "airDate", "airHour", "hour", "date", "slot", "status", "created", "createdAt", "formAir")
out["upcoming_shows"] = [dict({k: f.get(k) for k in keys if k in f}, id=i) for i, f in shows
                         if str(f.get("airDate") or f.get("date") or "") >= "2026-12-29"]
out["show_keys_sample"] = sorted({k for _, f in shows[-30:] for k in f})
json.dump(out, open("/tmp/report.json", "w"), default=str)
print("uids", len(uids), "upcoming", len(out["upcoming_shows"]))
