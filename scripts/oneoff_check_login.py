"""One-off, read-only (11.12.2026): does a resident have a working login? Report encrypted in the log."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, sync_patreon as sp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
SLUG, MAIL = os.environ["SLUG"], os.environ["MAIL"].lower().split(",")[0]
ALLMAIL = set(os.environ["MAIL"].lower().split(","))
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
        if f.get("slug") == SLUG or str(f.get("email", "")).lower() in ALLMAIL:
            f["uid"] = d["name"].rsplit("/", 1)[1]; acc.append(f)
    tok = j.get("nextPageToken")
    if not tok: break
out["access"] = acc
mails = set(ALLMAIL) | {str(a.get("email", "")).lower() for a in acc}
r = s.post(f"{idt}/accounts:lookup", json={"email": sorted(mails)})
out["auth"] = [{k: u.get(k) for k in ("localId", "email", "disabled", "emailVerified", "lastLoginAt", "passwordUpdatedAt", "createdAt")} for u in r.json().get("users", [])] if r.ok else r.text[:300]
ms = sp.members(os.environ["PATREON_TOKEN"])
out["patreon"] = [{**{k: m[k] for k in ("id", "status", "email", "tier", "start", "charge", "charge_status", "names", "paid", "currency", "next")}, "paying": sp.paying(m)} for m in ms
                  if m["email"] in ALLMAIL or m["id"] == os.environ.get("PID") or any(k in sp.nkey(" ".join(map(str, m["names"]))) for k in os.environ.get("NAMEKEYS", "").split(",") if k)]
r = s.get(f"{fs}/pages/{SLUG}"); out["page"] = {k: (str(list(v.values())[0])[:60]) for k, v in r.json().get("fields", {}).items()} if r.ok else r.status_code
for d in ("public/patreon", "private/paying"):
    r = s.get(f"{fs}/{d}"); out[d] = {"has_slug": SLUG in r.text, "has_mail": [m for m in ALLMAIL if m in r.text.lower()]}
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done")
