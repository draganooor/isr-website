"""One-off (17.12.2026, Dragan's OK 18:53 UTC): Jayko signed up a second time with another email. Remove that duplicate sign-up
(its auth account and access request) and move his real login (linked to Patreon) to that email. access.email stays."""
import json, os, sys
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request
DUP, UID, NEW = "7kdp7oQZAfW1geS5ZtBPC9FmxDQ2", "gAscEBNSbSRhE9H3AMoU1egDNee2", "23.jk@web.de"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/identitytoolkit", "https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
idt = f"https://identitytoolkit.googleapis.com/v1/projects/{info['project_id']}"
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
d = s.post(f"{idt}/accounts:lookup", json={"localId": [DUP]}).json().get("users", [])
if not d or d[0].get("email") != NEW: print("duplicate not as expected, stopping"); sys.exit(1)
if s.get(f"{fs}/access/{DUP}").ok: print("duplicate has an access entry, stopping"); sys.exit(1)
print("delete request:", s.delete(f"{fs}/requests/{DUP}").status_code)
print("delete dup auth:", s.post(f"{idt}/accounts:delete", json={"localId": DUP}).status_code)
r = s.post(f"{idt}/accounts:update", json={"localId": UID, "email": NEW, "emailVerified": True}); print("update:", r.status_code, r.text[:200] if not r.ok else "")
u = s.post(f"{idt}/accounts:lookup", json={"localId": [UID]}).json()["users"][0]; print("after: email ok =", u.get("email") == NEW, "verified =", u.get("emailVerified"), "disabled =", u.get("disabled"))
a = s.get(f"{fs}/access/{UID}").json()["fields"]; print("access email unchanged =", a["email"]["stringValue"] == "jonathan.kohnke@web.de", "| request gone =", s.get(f"{fs}/requests/{DUP}").status_code == 404)
