"""One-off (11.12.2026, Dragan approved): welcome mail to one new resident via the mail collection (default sender residents@).
Sends only if no mail to that address exists yet; then waits for delivery.state. Prints no address."""
import datetime as dt, json, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
TO = "bookings.yugothebishop@gmail.com"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
f = pp.FS(s, info["project_id"])
before = f.query("mail", "to", TO)
for i, m in before:
    print("existing:", m.get("kind"), m.get("from"), (m.get("delivery") or {}).get("state"), m.get("t"))
if any((m.get("kind") or "").startswith("welcome") for _, m in before):
    print("a welcome mail already exists, not sending again"); sys.exit(0)
lines = open(os.path.join(os.path.dirname(__file__), "oneoff_welcome.txt"), encoding="utf-8").read().split("\n")
subject, text = lines[0].strip(), "\n".join(lines[1:]).strip() + "\n"
f.add("mail", {"to": TO, "kind": "welcome-patreon", "t": dt.datetime.now(dt.timezone.utc), "message": {"subject": subject, "text": text}})
print("queued")
for _ in range(24):
    time.sleep(10)
    st = [(m.get("delivery") or {}) for _, m in f.query("mail", "to", TO) if m.get("kind") == "welcome-patreon"]
    state = st[0].get("state") if st else None
    print("state:", state)
    if state in ("SUCCESS", "ERROR"):
        print("error:", st[0].get("error")); break
