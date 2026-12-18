"""One-off, read-only (18.12.2026): access entries whose id is not a login id (releases-import) and whether their email has a login."""
import json, os
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/identitytoolkit"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
idt = f"https://identitytoolkit.googleapis.com/v1/projects/{info['project_id']}"
acc, t = [], None
while True:
    j = s.get(f"{fs}/access", params={"pageSize": 300, **({"pageToken": t} if t else {})}).json()
    for d in j.get("documents", []):
        f = {k: list(v.values())[0] for k, v in d.get("fields", {}).items()}; f["_id"] = d["name"].rsplit("/", 1)[1]; acc.append(f)
    t = j.get("nextPageToken")
    if not t: break
odd = []
for a in acc:
    u = s.post(f"{idt}/accounts:lookup", json={"localId": [a["_id"]]}).json().get("users")
    if u: continue
    em = str(a.get("email", "")).lower()
    byMail = s.post(f"{idt}/accounts:lookup", json={"email": [em]}).json().get("users") if em else None
    other = byMail[0]["localId"] if byMail else None
    odd.append({"id": a["_id"], "slug": a.get("slug"), "via": a.get("via"), "disabled": a.get("disabled"), "role": a.get("role"),
                "loginForEmail": other, "thatLoginHasAccess": any(x["_id"] == other for x in acc) if other else None})
print("ACCESS", len(acc), "WITHOUT-LOGIN", len(odd))
for o in odd: print("ODD", json.dumps(o))
