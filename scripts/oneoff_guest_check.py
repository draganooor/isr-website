"""One-off, read-only (23.12.2026, Dragan's OK 22:02 UTC): a guest's donation, supporter key and mails. Report encrypted in the log."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
MAIL = "zuerichsessions@gmail.com"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = pp.FS(s, info["project_id"])
short = lambda d: {k: (str(v)[:80]) for k, v in d.items() if k not in ("bio", "tracklist", "caption", "message")}
out = {}
gs = fs.query("guests", "email", MAIL); out["guests"] = [{"_id": i, **short(g)} for i, g in gs]
out["guestBook"] = [{"_id": i, **short(d)} for i, d in fs.query("guestBook", "email", MAIL)]
dons = []
for st in ("sent", "unmatched", "done"):
    for i, d in fs.query("donations", "status", st):
        if str(d.get("at", ""))[:10] >= "2026-12-22": dons.append({"_id": i, **short(d)})
out["donations_since_22_12"] = dons
out["mail"] = [{"_id": i, "kind": m.get("kind"), "t": str(m.get("t")), "state": (m.get("delivery") or {}).get("state")} for i, m in fs.query("mail", "to", MAIL)]
out["mail_supporter_23_12"] = [{"to": m.get("to"), "t": str(m.get("t")), "state": (m.get("delivery") or {}).get("state")} for i, m in fs.query("mail", "kind", "guest-supporter") if str(m.get("t", ""))[:10] == "2026-12-23"]
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done")
