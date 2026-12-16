"""One-off (16.12.2026, Dragan's standing OK of 13.12. for unambiguous donor matches): confirm the 30 EUR Stripe donation of
16.12. 01:14 UTC (pi_3Un6m8D238jmOffz0LMeHLGh) for the guest with this email, exactly like paypal_donations.run does on a hit."""
import datetime as dt, json, os, secrets, sys, time
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
GMAIL, TX, AMOUNT = "hisaya.kumano@gmail.com", "stripe-pi_3Un6m8D238jmOffz0LMeHLGh", 30.0
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = pp.FS(s, info["project_id"])
if fs.get(f"donations/{TX}"): print("donation already recorded, stopping"); sys.exit(1)
gs = [(i, g) for i, g in fs.query("guests", "email", GMAIL)]
gs += [(i, g) for i, g in fs.query("guests", "email", GMAIL.title()) if i not in dict(gs)]
print("guests with this email:", [(i, g.get("name"), g.get("status"), g.get("supporter"), str(g.get("approvedAt") or g.get("t") or "")[:19]) for i, g in gs])
ok = [(i, g) for i, g in gs if g.get("status") in ("approved", "booked") and not g.get("supporter")]
if len(ok) != 1: print("not exactly one open accepted guest, stopping"); sys.exit(1)
gid, g = ok[0]
now = dt.datetime.now(dt.timezone.utc); tier = "high" if AMOUNT >= pp.HIGH else "low"; print("guest:", gid, g.get("name"), "tier:", tier)
cfg = fs.get("config/guestMail") or {}
kind, key = "supporter-" + tier, secrets.token_urlsafe(18)
fs.set(f"guestBook/{key}", {"gid": gid, "name": g.get("name") or "", "title": g.get("title") or "", "email": g["email"], "kind": kind, "status": "open", "t": now}, merge=False)
link = pp.SITE + "resident/?guest=" + key
fs.add("mail", {**pp.GUEST_FROM, "to": g["email"], "kind": "guest-supporter", "t": now,
                "message": pp.render("supporter", cfg={**cfg, "supporterLowLink": link, "supporterHighLink": link}, name=g.get("name"), title=g.get("title"), site=pp.SITE, tier=tier)})
fs.set(f"guests/{gid}", {"supporter": tier, "supporterAt": now, "supporterBy": "admin", "donation": AMOUNT, "supporterKey": key, "supporterKind": kind})
fs.set(f"donations/{TX}", {"email": GMAIL, "name": "Hisaya Kumano", "amount": AMOUNT, "currency": "EUR", "at": dt.datetime(2026, 12, 16, 1, 14, tzinfo=dt.timezone.utc),
                           "status": "sent", "guest": gid, "tier": tier, "via": "stripe"}, merge=False)
print("done: guestBook key made, guest marked, donation recorded")
for _ in range(24):
    time.sleep(10)
    st = [(m.get("delivery") or {}) for _, m in fs.query("mail", "to", g["email"]) if m.get("kind") == "guest-supporter"]
    state = st[0].get("state") if st else None; print("mail state:", state)
    if state in ("SUCCESS", "ERROR"): print("error:", st[0].get("error")); break
