"""One-off (24.12.2026, Dragan's card 13:35 UTC): confirm one guest donation that the guest named himself, like
paypal_donations.run does on a hit. Addresses only as hashes here; the log shows no personal data."""
import datetime as dt, hashlib, json, os, secrets, sys, time
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
H = lambda x: hashlib.sha256(str(x or "").strip().lower().encode()).hexdigest()
GUEST_H, PAYER_H, AMOUNT = "bd453b65c993df4816f4dcf952ab5651bd99aa1d62501f4ca479083c5555bf8a", "ce4d2a2ab61e31ef3432b4baca5a79f79020720ad2a3bb5e9f3941fa38bdba07", 30.01
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = pp.FS(s, info["project_id"])
dons = [(i, d) for i, d in fs.query("donations", "status", "unmatched") if H(d.get("email")) == PAYER_H and abs(float(d.get("amount") or 0) - AMOUNT) < 0.005 and str(d.get("at", ""))[:10] == "2026-12-24"]
done = [i for i, d in fs.query("donations", "status", "sent") if H(d.get("email")) == PAYER_H]
gs = [(i, g) for st in ("approved", "booked") for i, g in fs.query("guests", "status", st) if H(g.get("email")) == GUEST_H]
print("open donations matching:", len(dons), "| already sent:", len(done), "| accepted guests matching:", len(gs), "| guest already supporter:", [bool(g.get("supporter")) for _, g in gs])
ok = [(i, g) for i, g in gs if not g.get("supporter")]
if len(dons) != 1 or len(ok) != 1: print("not unambiguous (or already handled), stopping"); sys.exit(0)
(tx, rec), (gid, g) = dons[0], ok[0]
now = dt.datetime.now(dt.timezone.utc); amount = float(rec["amount"]); tier = "high" if amount >= pp.HIGH else "low"
cfg = fs.get("config/guestMail") or {}
kind, key = "supporter-" + tier, secrets.token_urlsafe(18)
fs.set(f"guestBook/{key}", {"gid": gid, "name": g.get("name") or "", "title": g.get("title") or "", "email": g["email"], "kind": kind, "status": "open", "t": now}, merge=False)
link = pp.SITE + "resident/?guest=" + key
fs.add("mail", {**pp.GUEST_FROM, "to": g["email"], "kind": "guest-supporter", "t": now,
                "message": pp.render("supporter", cfg={**cfg, "supporterLowLink": link, "supporterHighLink": link}, name=g.get("name"), title=g.get("title"), site=pp.SITE, tier=tier)})
fs.set(f"guests/{gid}", {"supporter": tier, "supporterAt": now, "supporterBy": "admin", "donation": amount, "supporterKey": key, "supporterKind": kind})
fs.set(f"donations/{tx}", {"status": "sent", "guest": gid, "tier": tier})
print("done: donation confirmed, tier", tier)
for _ in range(24):
    time.sleep(10)
    st = [(m.get("delivery") or {}) for _, m in fs.query("mail", "to", g["email"]) if m.get("kind") == "guest-supporter"]
    state = st[0].get("state") if st else None; print("mail state:", state)
    if state in ("SUCCESS", "ERROR"): break
