"""One-off, read-only (11.12.2026): what have the beta testers done so far? Encrypted report."""
import hashlib, json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request
MAILS = os.environ["MAILS"].split(",")
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/identitytoolkit"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
idt = f"https://identitytoolkit.googleapis.com/v1/projects/{info['project_id']}"
def flat(d): return {k: list(v.values())[0] if v else None for k, v in d.get("fields", {}).items()}
def q(coll, field, value):
    r = s.post(fs + ":runQuery", json={"structuredQuery": {"from": [{"collectionId": coll}], "where": {"fieldFilter": {"field": {"fieldPath": field}, "op": "EQUAL", "value": {"stringValue": value}}}}})
    return [(row["document"]["name"].rsplit("/", 1)[1], flat(row["document"]), row["document"].get("updateTime")) for row in r.json() if row.get("document")] if r.ok else [("ERR", r.text[:200], None)]
out = {}
for m in MAILS:
    o = {}
    u = s.post(f"{idt}/accounts:lookup", json={"email": [m]}).json().get("users", [])
    o["auth"] = [{k: x.get(k) for k in ("localId", "createdAt", "passwordUpdatedAt", "lastLoginAt", "lastRefreshAt", "disabled")} for x in u]
    acc = q("access", "email", m); o["access"] = [(i, {k: f.get(k) for k in ("slug", "name", "isNew", "disabled")}) for i, f, _ in acc]
    uid = u[0]["localId"] if u else (acc[0][0] if acc else None)
    slug = acc[0][1].get("slug") if acc else None
    r = s.get(f"{fs}/private/pw-" + hashlib.sha256(m.encode()).hexdigest()[:32]); o["pwlink_last"] = flat(r.json()).get("t") if r.ok else None
    o["mails"] = [(f.get("kind"), f.get("t"), (f.get("delivery") or {}).get("state") if isinstance(f.get("delivery"), dict) else None) for _, f, _ in q("mail", "to", m)]
    if slug:
        r = s.get(f"{fs}/pages/{slug}"); o["page"] = {"updateTime": r.json().get("updateTime"), "createTime": r.json().get("createTime"), "fields": sorted(flat(r.json()).keys())} if r.ok else r.status_code
    if uid:
        for c in ("slots", "shows", "tracks", "publish", "promo", "requests"):
            rows = q(c, "uid", uid)
            o[c] = [(i, {k: f.get(k) for k in ("date", "hour", "t", "status", "title", "kind") if k in f}, ut) for i, f, ut in rows]
        r = s.get(f"{fs}/likes"); 
    out[m] = o
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done")
