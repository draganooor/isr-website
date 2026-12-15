"""One-off READ-ONLY audit: dumps tier/profile of every login, Mission Control bookings and calendar bookings (calbook)."""
import json
from sync_calendar import session
s, project = session()
fs = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"
def dec(v):
    if "mapValue" in v: return {k: dec(x) for k, x in v["mapValue"].get("fields", {}).items()}
    if "arrayValue" in v: return [dec(x) for x in v["arrayValue"].get("values", [])]
    for k in ("stringValue", "integerValue", "booleanValue", "doubleValue", "timestampValue"):
        if k in v: return v[k]
    return None
def lst(c):
    out, tok = [], None
    while True:
        r = s.get(f"{fs}/{c}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=60); r.raise_for_status(); j = r.json()
        out += [(d["name"].split("/")[-1], {k: dec(v) for k, v in d.get("fields", {}).items()}) for d in j.get("documents", [])]
        tok = j.get("nextPageToken")
        if not tok: return out
cfg = {k: dec(v) for k, v in s.get(f"{fs}/config/slots", timeout=30).json().get("fields", {}).items()}
acc = {i: {k: f.get(k) for k in ("name", "tier", "profile", "profileBy", "disabled")} for i, f in lst("access")}
slots = [{k: f.get(k) for k in ("uid", "date", "hour", "blocked")} for i, f in lst("slots")]
cal = {i: f.get("items") or [] for i, f in lst("calbook")}
json.dump({"cfg": cfg, "acc": acc, "slots": slots, "cal": cal}, open("/tmp/audit.json", "w"))
