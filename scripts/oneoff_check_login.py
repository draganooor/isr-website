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
        if f.get("slug") in SLUG.split(",") or any(k in sp.nkey(f.get("name", "")) or k in sp.nkey(f.get("slug", "")) for k in os.environ.get("NAMEKEYS", "").split(",") if k) or str(f.get("email", "")).lower() == MAIL:
            f["uid"] = d["name"].rsplit("/", 1)[1]; acc.append(f)
    tok = j.get("nextPageToken")
    if not tok: break
out["access"] = acc
mails = {MAIL} | {str(a.get("email", "")).lower() for a in acc}
r = s.post(f"{idt}/accounts:lookup", json={"email": sorted(mails)})
out["auth"] = [{k: u.get(k) for k in ("localId", "email", "disabled", "emailVerified", "lastLoginAt", "passwordUpdatedAt", "createdAt")} for u in r.json().get("users", [])] if r.ok else r.text[:300]
ms = sp.members(os.environ["PATREON_TOKEN"])
out["patreon"] = [{**{k: m[k] for k in ("id", "status", "email", "tier", "start", "charge", "charge_status", "cadence", "names")}, "paying": sp.paying(m)} for m in ms
                  if m["email"] == MAIL or m["id"] == os.environ.get("PID") or any(k in sp.nkey(" ".join(map(str, m["names"]))) for k in os.environ.get("NAMEKEYS", "").split(",") if k)]
mails |= {p["email"] for p in out["patreon"] if p["email"]}
r = s.post(f"{idt}/accounts:lookup", json={"email": sorted(mails)})
out["auth"] = [{k: u.get(k) for k in ("localId", "email", "disabled", "emailVerified", "lastLoginAt", "createdAt")} for u in r.json().get("users", [])] if r.ok else r.text[:300]
mm = []
for em in sorted(mails - {""}):
    q = {"structuredQuery": {"from": [{"collectionId": "mail"}], "where": {"fieldFilter": {"field": {"fieldPath": "to"}, "op": "EQUAL", "value": {"stringValue": em}}}}}
    for d in s.post(f"{fs}:runQuery", json=q).json():
        if "document" in d:
            f = d["document"]["fields"]
            mm.append({"to": em, "kind": f.get("kind", {}).get("stringValue"), "created": d["document"].get("createTime"),
                       "state": f.get("delivery", {}).get("mapValue", {}).get("fields", {}).get("state", {}).get("stringValue")})
out["mail"] = mm
pg = []
for sl in SLUG.split(","):
    r = s.get(f"{fs}/pages/{sl}"); pg.append({"slug": sl, "exists": r.ok, "fields": sorted(r.json().get("fields", {}).keys()) if r.ok else None, "hidden": r.json().get("fields", {}).get("hidden") if r.ok else None})
out["pages"] = pg
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done")
