"""One-off (16.12.2026): look up two self sign-ups (MNLO, Simone P) in Patreon, Firestore and PayPal. Read only.
Output only to /tmp/report.json (encrypted by the workflow)."""
import json, os, sys, datetime as dt
sys.path.insert(0, os.path.dirname(__file__))
from sync_patreon import members, nkey, paying, expiry
from sync_calendar import session
from paypal_donations import FS, transactions
from access_requests import mail_key, patron_for

TERMS = ["mnlo", "emanuel", "emanuelpsantos", "santos", "simone p", "simonep", "deep tech loop", "deeptechloop", "deep_tech_loop"]
MAILS = ["emanuelpsantos96@gmail.com", "deep.tech.loop@gmail.com"]
out = {}
def save():
    json.dump(out, open("/tmp/report.json", "w"), ensure_ascii=False, indent=1, default=str)
ms = members(os.environ["PATREON_TOKEN"])
hits = []
for m in ms:
    hay = " ".join([nkey(n) for n in m["names"] if n] + [m["email"]])
    if any(nkey(t) in hay or t in m["email"] for t in TERMS) or mail_key(m["email"]) in map(mail_key, MAILS):
        m = dict(m); m["paying_today"] = paying(m); m["expiry"] = expiry(m); hits.append(m)
out["patreon_total"] = len(ms); out["patreon_hits"] = hits
res = {r["slug"]: r for r in json.load(open("residents.json", encoding="utf-8"))}
manual = json.load(open("patreon-map.json"))
out["simone_map"] = manual.get("simone-p")
p = patron_for(res["simone-p"], ms + [], manual)
if p:
    p = dict(p); p["paying_today"] = paying(p); p["expiry"] = expiry(p)
out["simone_patron_for_page"] = p
save()
s, project = session()
fs = FS(s, project)
for k, fn in (("access_simone", lambda: fs.query("access", "slug", "simone-p")),
              ("access_by_mail", lambda: {e: fs.query("access", "email", e) for e in MAILS}),
              ("requests_pending", lambda: fs.query("requests", "status", "pending"))):
    try: out[k] = fn()
    except Exception as e: out[k] = "ERR " + str(e)
g = []
for f, v in (("email", "emanuelpsantos96@gmail.com"), ("name", "MNLO"), ("instagram", "mnlo_music"), ("email", "deep.tech.loop@gmail.com")):
    try:
        g += [(f, v, x) for x in fs.query("guests", f, v)]
    except Exception as e:
        g.append((f, v, str(e)))
out["guests"] = g
save()
try:
    now = dt.datetime.now(dt.timezone.utc); tx = []
    for i in range(12):
        a, b = now - dt.timedelta(days=31 * (i + 1)), now - dt.timedelta(days=31 * i)
        for t in transactions(a, b):
            pi = t.get("payer_info", {}); em = (pi.get("email_address") or "").lower()
            nm = json.dumps(pi.get("payer_name", {})).lower()
            if mail_key(em) in map(mail_key, MAILS) or "santos" in nm or "mnlo" in nm or "simone" in nm:
                ti = t.get("transaction_info", {})
                tx.append({"date": ti.get("transaction_initiation_date"), "amount": ti.get("transaction_amount"), "email": em,
                           "name": pi.get("payer_name"), "note": ti.get("transaction_note"), "subject": ti.get("transaction_subject")})
    out["paypal"] = tx
except Exception as e:
    out["paypal_error"] = str(e)
save()
print("done", len(ms), len(hits))
