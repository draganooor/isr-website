"""One-off (17.12.2026, Dragan asked): one test mail of launch mail A to Dragan, from residents@ (default sender)."""
import base64, datetime as dt, json, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
TO = "dragan@adado.de"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
f = pp.FS(s, info["project_id"])
d = os.path.dirname(__file__)
html = open(os.path.join(d, "oneoff_testmail.html"), encoding="utf-8").read()
icon = base64.b64encode(open(os.path.join(d, "oneoff_wheel_icon.png"), "rb").read()).decode()
f.add("mail", {"to": TO, "kind": "launch-test", "t": dt.datetime.now(dt.timezone.utc), "message": {
    "subject": "It's live: Mission Control, your new home at Ibiza Stardust Radio",
    "html": html,
    "attachments": [{"filename": "wheel.png", "content": icon, "encoding": "base64", "cid": "wheel"}]}})
print("mail queued")
for _ in range(24):
    time.sleep(10)
    st = [(m.get("delivery") or {}) for _, m in f.query("mail", "to", TO) if m.get("kind") == "launch-test"]
    state = st[-1].get("state") if st else None; print("state:", state)
    if state in ("SUCCESS", "ERROR"): print("error:", st[-1].get("error")); break
