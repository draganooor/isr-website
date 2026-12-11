"""One-off, read-only (11.12.2026): login + welcome mail state of one new resident. Encrypted report."""
import json, os
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request
M = "kohail@kohailmusic.com"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/identitytoolkit"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
def dec(v):
    k, x = next(iter(v.items()))
    if k == "mapValue": return {a: dec(b) for a, b in x.get("fields", {}).items()}
    if k == "arrayValue": return [dec(b) for b in x.get("values", [])]
    return x
def q(coll, field, value):
    r = s.post(fs + ":runQuery", json={"structuredQuery": {"from": [{"collectionId": coll}], "where": {"fieldFilter": {"field": {"fieldPath": field}, "op": "EQUAL", "value": {"stringValue": value}}}}})
    return [(x["document"]["name"].rsplit("/", 1)[1], {a: dec(b) for a, b in x["document"].get("fields", {}).items()}, x["document"].get("createTime")) for x in r.json() if x.get("document")]
out = {"access": q("access", "email", M)}
u = s.post(f"https://identitytoolkit.googleapis.com/v1/projects/{info['project_id']}/accounts:lookup", json={"email": [M]}).json().get("users", [])
out["auth"] = [{k: x.get(k) for k in ("localId", "createdAt", "passwordUpdatedAt", "lastLoginAt", "disabled", "providerUserInfo")} for x in u]
out["mail"] = [(i, {"kind": f.get("kind"), "t": f.get("t"), "from": f.get("from"), "subject": (f.get("message") or {}).get("subject"), "delivery": {k: (f.get("delivery") or {}).get(k) for k in ("state", "endTime", "error")}}, ct) for i, f, ct in q("mail", "to", M)]
out["guests"] = [(i, {k: f.get(k) for k in ("status", "supporter", "airDate", "airTime", "residentInviteAt")}) for i, f, _ in q("guests", "email", M)]
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done")
