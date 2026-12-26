"""One-off (26.12.2026, Dragan 09:47 + 10:53 UTC): find a guest's PayPal donation since 23.12. by email
or name and confirm it like paypal_donations.run does on a hit, only if unambiguous. Details only in the encrypted report."""
import datetime as dt, hashlib, json, os, re, secrets, sys, time, unicodedata
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
H = lambda x: hashlib.sha256(str(x or "").strip().lower().encode()).hexdigest()
N = lambda x: re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", str(x or "")).encode("ascii", "ignore").decode().lower())
GUEST_H, KEYS = "b5afe2f488d86cf14b6db7607467e7d1f55d79d4355382d3127659ee0e1c73b0", ("malenovic", "orbital")
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = pp.FS(s, info["project_id"])
rep = {}
gs = [(i, g) for st in ("approved", "booked") for i, g in fs.query("guests", "status", st) if H(g.get("email")) == GUEST_H]
rep["guests"] = [{"id": i, "name": g.get("name"), "status": g.get("status"), "supporter": g.get("supporter"), "approvedAt": str(g.get("approvedAt"))} for i, g in gs]
hits, opn = {}, []
for st in ("unmatched", "sent", "done"):
    for i, d in fs.query("donations", "status", st):
        if str(d.get("at", ""))[:10] < "2026-12-23": continue
        if st == "unmatched": opn.append({"id": i, "name": d.get("name"), "amount": d.get("amount"), "currency": d.get("currency"), "at": str(d.get("at"))[:16], "suggest": [x.get("name") for x in (d.get("suggest") or [])]})
        why = "email" if H(d.get("email")) == GUEST_H else ("name" if any(k in N(d.get("name")) for k in KEYS) else "")
        if why: hits[i] = (d, why)
rep["hits"] = [{"id": i, "by": why, "name": d.get("name"), "amount": d.get("amount"), "currency": d.get("currency"), "at": str(d.get("at"))[:16], "status": d.get("status"), "guest": d.get("guest")} for i, (d, why) in hits.items()]
rep["open_since_23_12"] = opn
try:  # PayPal itself, in case the sync has not stored the payment yet (PayPal lists payments late)
    now0 = dt.datetime.now(dt.timezone.utc)
    pl = []
    for t in pp.transactions(dt.datetime(2026, 12, 23, tzinfo=dt.timezone.utc), now0):
        ti, pi = t.get("transaction_info", {}), t.get("payer_info", {})
        nm = pi.get("payer_name", {}); donor = nm.get("alternate_full_name") or " ".join(x for x in (nm.get("given_name"), nm.get("surname")) if x)
        em = (pi.get("email_address") or "").lower()
        if H(em) == GUEST_H or any(k in N(donor) for k in KEYS) or any(k in N(ti.get("transaction_note")) for k in KEYS):
            pl.append({"tx": ti.get("transaction_id"), "name": donor, "amount": ti.get("transaction_amount", {}).get("value"), "currency": ti.get("transaction_amount", {}).get("currency_code"),
                       "at": ti.get("transaction_initiation_date"), "status": ti.get("transaction_status"), "custom": (ti.get("custom_field") or "")[:20], "in_firestore": bool(fs.get(f"donations/{ti.get('transaction_id')}"))})
    rep["paypal_hits"] = pl
except Exception as e:
    rep["paypal_error"] = str(e)[:200]
un = [(i, d) for i, (d, _) in hits.items() if d.get("status") == "unmatched"]
ok = [(i, g) for i, g in gs if not g.get("supporter")]
print("guests:", len(gs), "| hits:", len(hits), "| open hits:", len(un), "| open donations since 23.12.:", len(opn))
if len(un) == 1 and len(ok) == 1:
    (tx, rec), (gid, g) = un[0], ok[0]
    now = dt.datetime.now(dt.timezone.utc); amount = float(rec["amount"]); tier = "high" if amount >= pp.HIGH else "low"
    cfg = fs.get("config/guestMail") or {}
    kind, key = "supporter-" + tier, secrets.token_urlsafe(18)
    fs.set(f"guestBook/{key}", {"gid": gid, "name": g.get("name") or "", "title": g.get("title") or "", "email": g["email"], "kind": kind, "status": "open", "t": now}, merge=False)
    link = pp.SITE + "resident/?guest=" + key
    fs.add("mail", {**pp.GUEST_FROM, "to": g["email"], "kind": "guest-supporter", "t": now,
                    "message": pp.render("supporter", cfg={**cfg, "supporterLowLink": link, "supporterHighLink": link}, name=g.get("name"), title=g.get("title"), site=pp.SITE, tier=tier)})
    fs.set(f"guests/{gid}", {"supporter": tier, "supporterAt": now, "supporterBy": "admin", "donation": amount, "supporterKey": key, "supporterKind": kind})
    fs.set(f"donations/{tx}", {"status": "sent", "guest": gid, "tier": tier})
    print("done: confirmed, tier", tier); rep["done"] = {"tx": tx, "tier": tier}
    for _ in range(24):
        time.sleep(10)
        st = [(m.get("delivery") or {}) for _, m in fs.query("mail", "to", g["email"]) if m.get("kind") == "guest-supporter"]
        state = st[0].get("state") if st else None; print("mail state:", state)
        if state in ("SUCCESS", "ERROR"): break
else:
    print("not unambiguous (or already handled), nothing changed")
json.dump(rep, open("/tmp/report.json", "w"), indent=1, default=str)
