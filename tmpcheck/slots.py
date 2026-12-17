import sys, os, datetime as dt
sys.path.insert(0, "scripts")
from sync_calendar import session
from paypal_donations import FS, _val
from sync_patreon import members
for m in members(os.environ["PATREON_TOKEN"]):
    if m["email"] == "fpmongiovi@gmail.com" or any("mongiov" in (n or "").lower() or "storm" in (n or "").lower() for n in m["names"]):
        print("PATREON", {k: m[k] for k in ("status","tier","tier_cents","paid","cadence","joined","charge","charge_status","next","currency")}, "names", m["names"], "mailMatch", m["email"] == "fpmongiovi@gmail.com")
s, project = session(); fs = FS(s, project)
def coll(name):
    token = None
    while True:
        r = s.get(f"{fs.base}/{name}", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            yield d["name"].rsplit("/",1)[1], {k: _val(v) for k, v in d.get("fields", {}).items()}
        token = j.get("nextPageToken")
        if not token: break
SL = "francesco-paolo-mongiovi"
acc = dict(coll("access"))
print("ACCESS docs:", len(acc))
for uid, f in acc.items():
    if f.get("slug") == SL or "mongiov" in (f.get("name") or "").lower() or "storm" in (f.get("name") or "").lower():
        print("STORM ACCESS", uid[:8], {k: f.get(k) for k in ("slug","name","role","tier","profile","profileBy","disabled","plan")})
        print("STORM CALBOOK", fs.get(f"calbook/{uid}"))
slots = dict(coll("slots"))
print("SLOTS:", len(slots))
for sid, f in sorted(slots.items()):
    if f.get("slug") == SL or "mongiov" in (f.get("name") or "").lower() or sid.startswith("2027-01-06_15"):
        print("STORM SLOT", sid, {k: (str(v)[:8] if k=="uid" else v) for k, v in f.items() if k in ("uid","slug","name","date","hour","kind")}, "uid has access:", f.get("uid") in acc, "access slug:", acc.get(f.get("uid"),{}).get("slug"))
bad = 0
for sid, f in sorted(slots.items()):
    if f.get("guestKey") or f.get("kind") in ("guest","supporter") or (f.get("date") or "") < "2026-12-01": continue
    a = acc.get(f.get("uid"))
    if not a or a.get("slug") != f.get("slug") or a.get("disabled"):
        bad += 1; print("MISMATCH", sid, f.get("slug"), "access:", (a or {}).get("slug"), "disabled:", (a or {}).get("disabled"))
print("mismatches:", bad)
from collections import Counter
print("hour types", Counter(type(f.get("hour")).__name__ for f in slots.values()), "date types", Counter(type(f.get("date")).__name__ for f in slots.values()))
