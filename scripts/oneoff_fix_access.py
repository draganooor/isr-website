"""One-off (18.12.2026, Dragan's card 17:16 UTC): Itchy Lemon's access entry was made by an import under an id that is no login.
Copy it to his own login id, then remove the old entry and his open access request."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
OLD, UID, MAIL = "releases-itchy-lemon", "AabqtlUl15SIppQN4B2vRktFj4H3", "itchylemon.booking@gmail.com"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/identitytoolkit"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = pp.FS(s, info["project_id"]); base = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
idt = f"https://identitytoolkit.googleapis.com/v1/projects/{info['project_id']}"
a = fs.get(f"access/{OLD}"); u = s.post(f"{idt}/accounts:lookup", json={"localId": [UID]}).json()["users"][0]
if not a or a.get("email") != MAIL or u.get("email") != MAIL or fs.get(f"access/{UID}"): print("unexpected state, stopping"); sys.exit(1)
new = {**a, "isNew": False, "disabled": False}
fs.set(f"access/{UID}", new, merge=False)
chk = fs.get(f"access/{UID}"); print("new entry:", {k: chk.get(k) for k in ("slug", "name", "email", "pid", "tier", "isNew", "disabled")})
if chk.get("slug") != "itchy-lemon": print("copy failed, keeping old"); sys.exit(1)
print("delete old:", s.delete(f"{base}/access/{OLD}").status_code, "| delete request:", s.delete(f"{base}/requests/{UID}").status_code)
print("old gone:", s.get(f"{base}/access/{OLD}").status_code == 404, "| request gone:", s.get(f"{base}/requests/{UID}").status_code == 404)
r = s.post(f"{idt}/accounts:update", json={"localId": UID, "emailVerified": True, "displayName": a.get("name") or ""}); print("auth verified:", r.status_code)
