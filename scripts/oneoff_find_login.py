"""One-off, read-only (17.12.2026): find a resident's logins, Patreon membership and sign-up attempts by name. Report encrypted."""
import json, os, sys, datetime as dt
sys.path.insert(0, os.path.dirname(__file__))
import requests, sync_patreon as sp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
KEYS = os.environ["NAMEKEYS"].split(",")
hit = lambda *xs: any(k in sp.nkey(" ".join(map(str, xs))) for k in KEYS)
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/identitytoolkit"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
idt = f"https://identitytoolkit.googleapis.com/v1/projects/{info['project_id']}"
def coll(c):
    out, t = [], None
    while True:
        r = s.get(f"{fs}/{c}", params={"pageSize": 300, **({"pageToken": t} if t else {})}); r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            f = {k: str(list(v.values())[0])[:80] for k, v in d.get("fields", {}).items()}; f["_id"] = d["name"].rsplit("/", 1)[1]; f["_created"] = d.get("createTime"); out.append(f)
        t = j.get("nextPageToken")
        if not t: return out
out = {}
acc = coll("access"); out["access"] = [a for a in acc if hit(a.get("slug"), a.get("name"), a.get("email"))]
out["requests"] = [r for r in coll("requests") if hit(json.dumps(r))]
out["pages"] = [p for p in coll("pages") if hit(p["_id"], p.get("name"))]
users, t = [], None
while True:
    r = s.get(f"{idt}/accounts:batchGet", params={"maxResults": 1000, **({"nextPageToken": t} if t else {})}); r.raise_for_status(); j = r.json()
    users += j.get("users", []); t = j.get("nextPageToken")
    if not t: break
uid_acc = {a["_id"] for a in acc}
cut = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=14)).timestamp() * 1000
pick = lambda u: {k: u.get(k) for k in ("localId", "email", "displayName", "disabled", "emailVerified", "lastLoginAt", "createdAt", "passwordUpdatedAt")}
out["auth_name_hits"] = [pick(u) for u in users if hit(u.get("email"), u.get("displayName"))]
out["auth_without_access_recent_with_email"] = [pick(u) for u in users if u["localId"] not in uid_acc and u.get("email") and float(u.get("createdAt") or 0) > cut]
amails = {str(a.get("email")).lower() for a in out["access"]}
out["auth_for_access"] = [pick(u) for u in users if str(u.get("email", "")).lower() in amails or u["localId"] in {a["_id"] for a in out["access"]}]
r = s.get(f"{fs}/public/patreon"); out["public_patreon_has_slug"] = '"itchy-lemon"' in r.text or "itchy-lemon" in r.text
mm = []
for em in amails:
    q = {"structuredQuery": {"from": [{"collectionId": "mail"}], "where": {"fieldFilter": {"field": {"fieldPath": "to"}, "op": "EQUAL", "value": {"stringValue": em}}}}}
    for d in s.post(f"{fs}:runQuery", json=q).json():
        if "document" in d:
            f = d["document"]["fields"]; mm.append({"to": em, "kind": f.get("kind", {}).get("stringValue"), "created": d["document"].get("createTime"), "state": f.get("delivery", {}).get("mapValue", {}).get("fields", {}).get("state", {}).get("stringValue")})
out["mail"] = mm
ms = sp.members(os.environ["PATREON_TOKEN"])
out["patreon"] = [{**{k: m[k] for k in ("id", "status", "email", "tier", "start", "charge", "charge_status", "names")}, "paying": sp.paying(m)} for m in ms if hit(*m["names"], m["email"])]
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done", len(users))
