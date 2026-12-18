"""One-off (18.12.2026, Dragan asked): find the Mission Control test logins. Read-only. Dumps every access/ doc and
every Firebase Auth user (email, dates, providers) plus which emails are Patreon members, to /tmp/lookup.json
(encrypted in the workflow, nothing personal in the log)."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session
from sync_patreon import members
s, P = session()
base = f"https://firestore.googleapis.com/v1/projects/{P}/databases/(default)/documents"
def plain(v):
    for k in ("stringValue", "booleanValue", "integerValue", "doubleValue", "timestampValue"):
        if k in v: return v[k]
    if "mapValue" in v: return {k: plain(x) for k, x in v["mapValue"].get("fields", {}).items()}
    if "arrayValue" in v: return [plain(x) for x in v["arrayValue"].get("values", [])]
    return None
def coll(name):
    out, tok = [], None
    while True:
        r = s.get(f"{base}/{name}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=60); r.raise_for_status(); j = r.json()
        out += [{"id": d["name"].rsplit("/", 1)[1], "created": d.get("createTime"), **{k: plain(v) for k, v in d.get("fields", {}).items()}} for d in j.get("documents", [])]
        tok = j.get("nextPageToken")
        if not tok: return out
users, tok = [], None
while True:
    r = s.get(f"https://identitytoolkit.googleapis.com/v1/projects/{P}/accounts:batchGet", params={"maxResults": 1000, **({"nextPageToken": tok} if tok else {})}, timeout=60); r.raise_for_status(); j = r.json()
    users += [{"uid": u["localId"], "email": u.get("email"), "createdAt": u.get("createdAt"), "lastLoginAt": u.get("lastLoginAt"),
               "providers": [p.get("providerId") for p in u.get("providerUserInfo", [])], "disabled": u.get("disabled", False)} for u in j.get("users", [])]
    tok = j.get("nextPageToken")
    if not tok: break
ms = members(os.environ["PATREON_TOKEN"])
pat = {m["email"]: m["status"] for m in ms if m.get("email")}
admins = [a["id"] for a in coll("admins")]
json.dump({"access": coll("access"), "users": users, "patreon": pat, "admins": admins}, open("/tmp/lookup.json", "w"))
print("access", "users", len(users), "patreon", len(pat))
