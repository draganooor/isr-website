"""One-off, read-only (12.12.2026): guests accepted in the portal and their donations afterwards. Encrypted report."""
import json, os
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
def fl(d): return {k: list(v.values())[0] if v else None for k, v in d.get("fields", {}).items()}
def all_docs(c):
    out, t = [], None
    while True:
        r = s.get(f"{fs}/{c}", params={"pageSize": 300, **({"pageToken": t} if t else {})}); r.raise_for_status(); j = r.json()
        out += [(d["name"].rsplit("/", 1)[1], fl(d)) for d in j.get("documents", [])]
        t = j.get("nextPageToken")
        if not t: return out
keep = ("name", "email", "status", "approvedAt", "supporterAt", "supporter", "donation", "supporterBy", "imported", "t", "airDate", "bookedKind")
out = {"guests": [(i, {k: g.get(k) for k in keep}) for i, g in all_docs("guests")],
       "donations": [(i, {k: d.get(k) for k in ("email", "amount", "currency", "at", "status", "guest", "tier")}) for i, d in all_docs("donations")]}
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done")
