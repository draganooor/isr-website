"""One-off (13.12.2026; beta access approved by Dragan 12.12.): The Arkitekt gets no mail at his Apple relay address. Move only his
Firebase Auth email to the address he gave us; access/{uid}.email stays the Patreon relay address (patreon_logins.py matches on it).
Then send the beta access mail from residents@. Prints no addresses."""
import datetime as dt, json, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
UID, NEW, RELAY = "P8gU3AVmzIgsuVoBBElVxCfnsh43", "umrbhatt@yahoo.com", "p9vpmh926w@privaterelay.appleid.com"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/identitytoolkit"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
idt = f"https://identitytoolkit.googleapis.com/v1/projects/{info['project_id']}"
f = pp.FS(s, info["project_id"])
taken = s.post(f"{idt}/accounts:lookup", json={"email": [NEW]}).json().get("users", [])
me = s.post(f"{idt}/accounts:lookup", json={"localId": [UID]}).json().get("users", [])
acc = f.get(f"access/{UID}") or {}
print("new address already has an account:", bool(taken), "| his account found:", bool(me), "| auth email is relay:", bool(me) and me[0].get("email") == RELAY, "| access email is relay:", acc.get("email") == RELAY, "| disabled:", acc.get("disabled"))
if taken or not me or me[0].get("email") != RELAY or acc.get("email") != RELAY or acc.get("disabled"):
    print("checks failed, stopping"); sys.exit(1)
r = s.post(f"{idt}/accounts:update", json={"localId": UID, "email": NEW, "emailVerified": True}); print("auth update:", r.status_code, r.text[:200] if not r.ok else "")
r.raise_for_status()
me = s.post(f"{idt}/accounts:lookup", json={"localId": [UID]}).json()["users"][0]
print("auth email now new:", me.get("email") == NEW, "verified:", me.get("emailVerified"), "| access email still relay:", (f.get(f"access/{UID}") or {}).get("email") == RELAY)
lines = open(os.path.join(os.path.dirname(__file__), "oneoff_arkitekt_mail.txt"), encoding="utf-8").read().split("\n")
f.add("mail", {"to": NEW, "kind": "beta-access", "t": dt.datetime.now(dt.timezone.utc), "message": {"subject": lines[0].strip(), "text": "\n".join(lines[1:]).strip() + "\n"}})
print("mail queued")
for _ in range(24):
    time.sleep(10)
    st = [(m.get("delivery") or {}) for _, m in f.query("mail", "to", NEW) if m.get("kind") == "beta-access"]
    state = st[0].get("state") if st else None; print("state:", state)
    if state in ("SUCCESS", "ERROR"): print("error:", st[0].get("error")); break
