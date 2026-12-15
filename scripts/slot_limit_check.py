"""One-off READ-ONLY check: booking profiles in config/slots and what every paying resident's monthly limit resolves to."""
import re, json
from sync_calendar import session, val
s, project = session()
fs = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"
def get(p):
    r = s.get(f"{fs}/{p}", timeout=30); r.raise_for_status(); return r.json()
def lst(c):
    out, tok = [], None
    while True:
        r = s.get(f"{fs}/{c}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=60); r.raise_for_status(); j = r.json()
        out += j.get("documents", []); tok = j.get("nextPageToken")
        if not tok: return out
cfg = {k: val(v) for k, v in get("config/slots").get("fields", {}).items()}
tiers = cfg.get("tiers") or {}
print("cfg.max =", cfg.get("max"), "| cfg keys:", sorted(k for k in cfg if k != "tiers"))
for k in sorted(tiers): print("TIER", k, "max=", (tiers[k] or {}).get("max"), "days=", sorted((tiers[k] or {}).get("hours", {}).keys()))
acc = lst("access")
for d in acc:
    f = {k: val(v) for k, v in d.get("fields", {}).items()}
    if "noir" in json.dumps(f).lower() or f.get("profile"):
        print("ACCESS", d["name"].split("/")[-1][:6], {k: f.get(k) for k in ("slug", "name", "tier", "profile", "active", "paying")})
for d in lst("spins"):
    f = {k: val(v) for k, v in d.get("fields", {}).items()}
    if f.get("spun"): print("SPIN", str(f.get("uid"))[:6], f.get("prize"), f.get("charge"), f.get("test"))
