"""One-off, read-only (14.12.2026): Patreon history + Firestore traces of one former member. Report encrypted in the log."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, sync_patreon as sp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
SLUG, MAIL = os.environ["SLUG"], os.environ["MAIL"].lower()
KEYS = [k for k in os.environ.get("NAMEKEYS", "").split(",") if k]
tok = os.environ["PATREON_TOKEN"]
out = {}
camps = sp.get(f"{sp.API}/campaigns", tok)["data"]
hits = []
for c in camps:
    url = f"{sp.API}/campaigns/{c['id']}/members"
    params = {"include": "user,currently_entitled_tiers,pledge_history", "fields[member]": "full_name,email,patron_status,pledge_relationship_start,last_charge_date,last_charge_status,currently_entitled_amount_cents,lifetime_support_cents,will_pay_amount_cents,pledge_cadence,next_charge_date,is_follower",
              "fields[user]": "full_name,vanity", "fields[pledge-event]": "type,date,payment_status,pledge_payment_status,amount_cents,currency_code,tier_title,tier_id", "page[count]": 500}
    while url:
        d = sp.get(url, tok, params); params = None
        users = {u["id"]: u.get("attributes", {}) for u in d.get("included", []) if u["type"] == "user"}
        events = {e["id"]: e.get("attributes", {}) for e in d.get("included", []) if e["type"] == "pledge-event"}
        for m in d["data"]:
            a = m["attributes"]; uid = (m.get("relationships", {}).get("user", {}).get("data") or {}).get("id"); u = users.get(uid, {})
            names = " ".join(map(str, [a.get("full_name"), u.get("full_name"), u.get("vanity")]))
            if (a.get("email") or "").lower() == MAIL or any(k in sp.nkey(names) for k in KEYS):
                hs = [events.get(e["id"], {}) for e in (m.get("relationships", {}).get("pledge_history", {}).get("data") or [])]
                hits.append({"id": m["id"], "names": names, **a, "history": sorted(hs, key=lambda e: e.get("date") or "")})
        url = (d.get("links") or {}).get("next")
out["patreon"] = hits
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/cloud-platform"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
def scan(col):
    res, t = [], None
    while True:
        r = s.get(f"{fs}/{col}", params={"pageSize": 300, **({"pageToken": t} if t else {})}); r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            txt = json.dumps(d).lower()
            if MAIL in txt or f'"{SLUG}"' in txt or any(k in sp.nkey(txt) for k in ["parrish"]):
                res.append({"name": d["name"].rsplit("/", 2)[-2:], "created": d.get("createTime"), "updated": d.get("updateTime"), "fields": d.get("fields")})
        t = j.get("nextPageToken")
        if not t: return res
for col in ("access", "requests", "mail"):
    try: out[col] = scan(col)
    except Exception as e: out[col] = str(e)[:200]
for doc in ("private/paying", "public/patreon"):
    r = s.get(f"{fs}/{doc}"); txt = r.text.lower()
    out[doc] = {"contains_slug": SLUG in txt, "contains_mail": MAIL in txt}
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done")
