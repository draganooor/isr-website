"""One-off (17.12.2026, Dragan approved mail A + direct send): launch mail A to every paying Patreon resident,
one mail each from residents@, starting 18:30 UTC (19:30 Ibiza), spread over ~30 minutes. Skips addresses already sent."""
import base64, datetime as dt, html as H, json, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from sync_patreon import members, paying
from google.oauth2 import service_account
from google.auth.transport.requests import Request
KIND, START = "launch-a", dt.datetime(2026, 12, 17, 18, 30, tzinfo=dt.timezone.utc)
d = os.path.dirname(__file__)
tpl = open(os.path.join(d, "oneoff_launch_a.html"), encoding="utf-8").read()
icon = base64.b64encode(open(os.path.join(d, "oneoff_wheel_icon.png"), "rb").read()).decode()
rows, seen = [], set()
for m in members(os.environ["PATREON_TOKEN"].strip()):
    e = (m.get("email") or "").strip().lower()
    if not e or e in seen or not paying(m): continue
    seen.add(e); full = (m.get("names") or [""])[0] or ""
    rows.append((e, (full.split(" ")[0] if full else "").strip() or "there"))
print("recipients:", len(rows))
wait = (START - dt.datetime.now(dt.timezone.utc)).total_seconds()
if wait > 0: print(f"waiting {wait/60:.0f} min until 18:30 UTC"); time.sleep(wait)
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
def fs():
    cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
    return pp.FS(s, info["project_id"])
f = fs()
done = {(m.get("to") or "").lower() for _, m in f.query("mail", "kind", KIND)}
todo = [r for r in rows if r[0] not in done]
print("already sent:", len(done), "to send now:", len(todo))
gap = 1680 / max(len(todo), 1)
for i, (to, name) in enumerate(todo):
    if i and i % 60 == 0: f = fs()
    f.add("mail", {"to": to, "kind": KIND, "t": dt.datetime.now(dt.timezone.utc), "message": {
        "subject": "It's live: Mission Control, your new home at Ibiza Stardust Radio",
        "html": tpl.replace("{name}", H.escape(name)),
        "attachments": [{"filename": "wheel.png", "content": icon, "encoding": "base64", "cid": "wheel"}]}})
    print(f"{i+1}/{len(todo)} queued"); time.sleep(gap)
time.sleep(120); f = fs()
st = {}
for _, m in f.query("mail", "kind", KIND):
    s = (m.get("delivery") or {}).get("state") or "PENDING"; st[s] = st.get(s, 0) + 1
print("DELIVERY", st)
