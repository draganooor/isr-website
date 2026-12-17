"""One-off (17.12.2026, Dragan's OK 15:45 UTC): Newman signs in with his own email instead of Patreon's Apple relay address.
Only the Firebase Auth email changes; access.email stays the Patreon (relay) address for the Patreon match."""
import json, os, sys
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request
UID, NEW = "kZJcShpP86XBgMycebP0345pMLz2", "tpjnewman@hotmail.co.uk"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/identitytoolkit"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
idt = f"https://identitytoolkit.googleapis.com/v1/projects/{info['project_id']}"
if s.post(f"{idt}/accounts:lookup", json={"email": [NEW]}).json().get("users"): print("new email already has a login, stopping"); sys.exit(1)
u = s.post(f"{idt}/accounts:lookup", json={"localId": [UID]}).json()["users"][0]; print("before:", u.get("email")[:6] + "…", u.get("displayName"))
r = s.post(f"{idt}/accounts:update", json={"localId": UID, "email": NEW, "emailVerified": True}); print("update:", r.status_code, r.text[:200] if not r.ok else "")
u = s.post(f"{idt}/accounts:lookup", json={"localId": [UID]}).json()["users"][0]; print("after: email ok =", u.get("email") == NEW, "verified =", u.get("emailVerified"), "disabled =", u.get("disabled"))
