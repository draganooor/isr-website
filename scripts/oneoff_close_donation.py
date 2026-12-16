"""One-off (16.12.2026): second 3 EUR PayPal payment of 16.12. ~08:41 UTC by the guest NYSTERI NIGHT's payer. The first one
already got the supporter link. Close the second like the admin's "Erledigt" (status done) plus the guest id; no mail, no key."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = pp.FS(s, info["project_id"])
gs = [(i, g) for st in ("approved", "booked", "done") for i, g in fs.query("guests", "status", st) if "nysteri" in (g.get("name") or "").lower()]
print("guests:", [(i, g.get("name"), g.get("status"), g.get("supporter"), g.get("donation"), str(g.get("supporterAt"))[:19]) for i, g in gs])
sent = [(i, d) for i, d in fs.query("donations", "status", "sent") if str(d.get("at", "")).startswith("2026-12-16")]
print("sent 16.12.:", [(i, d.get("name"), d.get("amount"), str(d.get("at"))[:19], d.get("guest")) for i, d in sent])
un = [(i, d) for i, d in fs.query("donations", "status", "unmatched") if str(d.get("at", "")).startswith("2026-12-16") and float(d.get("amount") or 0) == 3]
print("unmatched 3 on 16.12.:", [(i, d.get("name"), str(d.get("at"))[:19], d.get("suggest")) for i, d in un])
gid = [i for i, g in gs if g.get("supporter")]
first = [(i, d) for i, d in sent if d.get("guest") in gid and float(d.get("amount") or 0) == 3]
if len(gid) != 1 or len(un) != 1 or len(first) != 1 or first[0][1].get("email") != un[0][1].get("email"):
    print("not unambiguous, stopping"); sys.exit(1)
fs.set(f"donations/{un[0][0]}", {"status": "done", "guest": gid[0], "note": "second payment, supporter link already sent with " + first[0][0]})
print("done:", un[0][0], "-> done, guest", gid[0])
