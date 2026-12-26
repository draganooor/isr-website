"""One-off (26.12.2026, Dragan's card 09:47 UTC + his messages 11:12 UTC): find ORBITAL 365's donation (card payment through PayPal,
other payer addresses) and confirm it like paypal_donations.run does on a hit, only if unambiguous. Details only in the encrypted report."""
import datetime as dt, hashlib, json, os, re, secrets, sys, time, unicodedata
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
H = lambda x: hashlib.sha256(str(x or "").strip().lower().encode()).hexdigest()
N = lambda x: re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", str(x or "")).encode("ascii", "ignore").decode().lower())
GUEST_H = "b5afe2f488d86cf14b6db7607467e7d1f55d79d4355382d3127659ee0e1c73b0"
PAYER_H = {GUEST_H, "9bde809d1e2a08d0869eec9afaef5eb8b1c1f0213aa64763088cbf522b239de2", "2c9848e9709eb59b4f3cd3aa05c829e37651f1883801169c82cf2830f84ea192"}
KEYS = ("malenovic", "orbital", "vandermallen", "giggi")
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = pp.FS(s, info["project_id"])
rep = {}
gs = [(i, g) for st in ("approved", "booked") for i, g in fs.query("guests", "status", st) if H(g.get("email")) == GUEST_H]
rep["guests"] = [{"id": i, "name": g.get("name"), "status": g.get("status"), "supporter": g.get("supporter")} for i, g in gs]
match = lambda em, nm, note="": H(em) in PAYER_H or any(k in N(nm) for k in KEYS) or any(k in N(note) for k in KEYS)
# Firestore first (the sync may have stored it already)
fhits = []
for st in ("unmatched", "sent", "done"):
    for i, d in fs.query("donations", "status", st):
        if str(d.get("at", ""))[:10] >= "2026-12-23" and match(d.get("email"), d.get("name")):
            fhits.append((i, d))
rep["firestore_hits"] = [{"id": i, "name": d.get("name"), "amount": d.get("amount"), "at": str(d.get("at"))[:16], "status": d.get("status"), "guest": d.get("guest")} for i, d in fhits]
# PayPal itself
now = dt.datetime.now(dt.timezone.utc); phits, today = [], []
for t in pp.transactions(dt.datetime(2026, 12, 23, tzinfo=dt.timezone.utc), now):
    ti, pi = t.get("transaction_info", {}), t.get("payer_info", {})
    nm = pi.get("payer_name", {}); donor = nm.get("alternate_full_name") or " ".join(x for x in (nm.get("given_name"), nm.get("surname")) if x)
    em = (pi.get("email_address") or "").lower(); note = " ".join(x for x in (ti.get("transaction_note"), ti.get("transaction_subject")) if x)
    amt = float(ti.get("transaction_amount", {}).get("value") or 0)
    row = {"tx": ti.get("transaction_id"), "name": donor, "amount": amt, "currency": ti.get("transaction_amount", {}).get("currency_code"),
           "at": ti.get("transaction_initiation_date"), "status": ti.get("transaction_status"), "custom": (ti.get("custom_field") or "")[:12]}
    if amt > 0 and str(row["at"])[:10] == "2026-12-26": today.append(row)
    if amt > 0 and match(em, donor, note): phits.append((row, em))
rep["paypal_hits"] = [r for r, _ in phits]; rep["paypal_today"] = today
ok = [(i, g) for i, g in gs if not g.get("supporter")]
cand = [r for r, _ in phits if r["status"] in (None, "S") and not r["custom"].startswith(("push:", "pushbuy:"))]
print("guests open:", len(ok), "| firestore hits:", len(fhits), "| paypal hits:", len(phits), "| usable:", len(cand))
if len(ok) == 1 and len(cand) == 1 and not any(d.get("status") == "sent" for _, d in fhits):
    (gid, g), row = ok[0], cand[0]; tx = row["tx"]
    em = next(e for r, e in phits if r["tx"] == tx)
    amount = row["amount"]; tier = "high" if amount >= pp.HIGH else "low"
    cfg = fs.get("config/guestMail") or {}
    kind, key = "supporter-" + tier, secrets.token_urlsafe(18)
    fs.set(f"guestBook/{key}", {"gid": gid, "name": g.get("name") or "", "title": g.get("title") or "", "email": g["email"], "kind": kind, "status": "open", "t": now}, merge=False)
    link = pp.SITE + "resident/?guest=" + key
    fs.add("mail", {**pp.GUEST_FROM, "to": g["email"], "kind": "guest-supporter", "t": now,
                    "message": pp.render("supporter", cfg={**cfg, "supporterLowLink": link, "supporterHighLink": link}, name=g.get("name"), title=g.get("title"), site=pp.SITE, tier=tier)})
    fs.set(f"guests/{gid}", {"supporter": tier, "supporterAt": now, "supporterBy": "admin", "donation": amount, "supporterKey": key, "supporterKind": kind})
    at = dt.datetime.fromisoformat(str(row["at"]).replace("Z", "+00:00").replace("+0000", "+00:00"))
    fs.set(f"donations/{tx}", {"email": em, "name": row["name"], "amount": amount, "currency": row["currency"], "at": at, "status": "sent", "guest": gid, "tier": tier}, merge=True)
    print("done: confirmed, tier", tier); rep["done"] = {"tx": tx, "tier": tier, "amount": amount, "at": row["at"]}
    for _ in range(24):
        time.sleep(10)
        st = [(m.get("delivery") or {}) for _, m in fs.query("mail", "to", g["email"]) if m.get("kind") == "guest-supporter"]
        state = st[0].get("state") if st else None; print("mail state:", state); rep["mail"] = state
        if state in ("SUCCESS", "ERROR"): break
else:
    print("not unambiguous (or already handled), nothing changed")
json.dump(rep, open("/tmp/report.json", "w"), indent=1, default=str)
