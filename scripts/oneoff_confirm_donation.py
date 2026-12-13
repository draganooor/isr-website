"""One-off (13.12.2026, Dragan approved unambiguous matches 12:46 UTC): confirm the 20 EUR PayPal donation of 12.12. (A.P.) for the
guest A-StyleZ exactly like paypal_donations.run does on a hit. Prints no addresses."""
import datetime as dt, json, os, secrets, sys, time
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
GMAIL = "dj.astylez22@gmail.com"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = pp.FS(s, info["project_id"])
dons = [(i, d) for i, d in fs.query("donations", "status", "unmatched") if str(d.get("at", "")).startswith("2026-12-12") and float(d.get("amount") or 0) == 20]
print("candidates:", [(i, d.get("name"), d.get("amount"), d.get("currency"), d.get("at"), [x.get("name") for x in (d.get("suggest") or [])]) for i, d in dons])
dons = [(i, d) for i, d in dons if any("stylez" in (x.get("name") or "").lower() for x in (d.get("suggest") or []))]
if len(dons) != 1: print("not exactly one donation, stopping"); sys.exit(1)
tx, rec = dons[0]
gid = next(x["gid"] for x in rec["suggest"] if "stylez" in (x.get("name") or "").lower())
g = fs.get(f"guests/{gid}")
print("guest:", gid, g.get("name"), "| status:", g.get("status"), "| email matches:", (g.get("email") or "").strip().lower() == GMAIL, "| already supporter:", g.get("supporter"))
if (g.get("email") or "").strip().lower() != GMAIL or g.get("supporter") or g.get("status") not in ("approved", "booked"):
    print("checks failed, stopping"); sys.exit(1)
now = dt.datetime.now(dt.timezone.utc); amount = float(rec["amount"])
tier = "high" if amount >= pp.HIGH else "low"; print("tier:", tier, "(HIGH =", pp.HIGH, ")")
cfg = fs.get("config/guestMail") or {}
kind, key = "supporter-" + tier, secrets.token_urlsafe(18)
fs.set(f"guestBook/{key}", {"gid": gid, "name": g.get("name") or "", "title": g.get("title") or "", "email": g["email"], "kind": kind, "status": "open", "t": now}, merge=False)
link = pp.BOOK_PAGE + "?k=" + key
fs.add("mail", {**pp.GUEST_FROM, "to": g["email"], "kind": "guest-supporter", "t": now,
                "message": pp.render("supporter", cfg={**cfg, "supporterLowLink": link, "supporterHighLink": link}, name=g.get("name"), title=g.get("title"), site=pp.SITE, tier=tier)})
fs.set(f"guests/{gid}", {"supporter": tier, "supporterAt": now, "supporterBy": "admin", "donation": amount, "supporterKey": key, "supporterKind": kind})
pass
fs.set(f"donations/{tx}", {"status": "sent", "guest": gid, "tier": tier})
print("done: guestBook key made, guest marked, donation sent")
for _ in range(24):
    time.sleep(10)
    st = [(m.get("delivery") or {}) for _, m in fs.query("mail", "to", g["email"]) if m.get("kind") == "guest-supporter"]
    state = st[0].get("state") if st else None; print("mail state:", state)
    if state in ("SUCCESS", "ERROR"): print("error:", st[0].get("error")); break
