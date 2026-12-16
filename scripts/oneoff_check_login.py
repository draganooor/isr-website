"""One-off, read-only (11.12.2026): does a resident have a working login? Report encrypted in the log."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, sync_patreon as sp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
SLUG, MAIL = os.environ["SLUG"], os.environ["MAIL"].lower()
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/identitytoolkit"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
idt = f"https://identitytoolkit.googleapis.com/v1/projects/{info['project_id']}"
out = {}
acc = []
tok = None
while True:
    r = s.get(f"{fs}/access", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}); r.raise_for_status(); j = r.json()
    for d in j.get("documents", []):
        f = {k: list(v.values())[0] for k, v in d.get("fields", {}).items()}
        if f.get("slug") == SLUG or any(k in sp.nkey(f.get("name", "")) for k in os.environ.get("NAMEKEYS", "").split(",") if k) or str(f.get("email", "")).lower() == MAIL:
            f["uid"] = d["name"].rsplit("/", 1)[1]; acc.append(f)
    tok = j.get("nextPageToken")
    if not tok: break
out["access"] = acc
mails = {MAIL} | {str(a.get("email", "")).lower() for a in acc}
r = s.post(f"{idt}/accounts:lookup", json={"email": sorted(mails)})
out["auth"] = [{k: u.get(k) for k in ("localId", "email", "disabled", "emailVerified", "lastLoginAt", "lastRefreshAt", "passwordUpdatedAt", "createdAt", "providerUserInfo", "passwordHash")} for u in r.json().get("users", [])] if r.ok else r.text[:300]
ms = sp.members(os.environ["PATREON_TOKEN"])
out["patreon"] = [{**{k: m[k] for k in ("id", "status", "email", "tier", "start", "charge", "charge_status", "names")}, "paying": sp.paying(m)} for m in ms
                  if m["email"] == MAIL or m["id"] == os.environ.get("PID") or any(k in sp.nkey(" ".join(map(str, m["names"]))) for k in os.environ.get("NAMEKEYS", "").split(",") if k)]
import hashlib, re
for u in (out["auth"] if isinstance(out["auth"], list) else []):
    if u.get("passwordHash"): u["passwordHash"] = "set"
mails |= {p["email"] for p in out["patreon"] if p["email"]}
mm = []
for em in sorted(mails - {""}):
    q = {"structuredQuery": {"from": [{"collectionId": "mail"}], "where": {"fieldFilter": {"field": {"fieldPath": "to"}, "op": "EQUAL", "value": {"stringValue": em}}}}}
    for d in s.post(f"{fs}:runQuery", json=q).json():
        if "document" in d:
            f = d["document"]["fields"]; html = json.dumps(f.get("message", {}))
            mm.append({"to": em, "kind": f.get("kind", {}).get("stringValue"), "created": d["document"].get("createTime"),
                       "links": sorted(set(re.sub(r"oobCode=[^&\\\"]+|reset=[^&\\\"]+", "CODE", x) for x in re.findall(r"https?://[^\\\"'<> ]+", html)))[:8],
                       "delivery": {k: list(v.values())[0] for k, v in f.get("delivery", {}).get("mapValue", {}).get("fields", {}).items() if k in ("state", "error", "endTime", "info")}})
    r = s.get(f"{fs}/private/pw-" + hashlib.sha256(em.encode()).hexdigest()[:32]); out.setdefault("pwgap", {})[em] = r.json().get("fields") if r.ok else r.status_code
out["mail"] = mm
r = s.get(f"{fs}/pwreq", params={"pageSize": 50}); out["pwreq_pending"] = [d.get("fields") for d in r.json().get("documents", [])] if r.ok else r.text[:200]
r = s.get(f"https://identitytoolkit.googleapis.com/admin/v2/projects/{info['project_id']}/config"); out["authorizedDomains"] = r.json().get("authorizedDomains") if r.ok else r.text[:300]
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done")
