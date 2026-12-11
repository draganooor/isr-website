"""One-off, read-only (11.12.2026): paying patrons of the two most expensive Patreon tiers, with their login state. Encrypted report."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, sync_patreon as sp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
tok = os.environ["PATREON_TOKEN"]
camp = sp.get(f"{sp.API}/campaigns", tok, {"include": "tiers", "fields[tier]": "title,amount_cents,published,patron_count"})
tiers = sorted([t["attributes"] for t in camp.get("included", []) if t["type"] == "tier"], key=lambda t: -(t.get("amount_cents") or 0))
ms = sp.members(tok)
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/identitytoolkit"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
idt = f"https://identitytoolkit.googleapis.com/v1/projects/{info['project_id']}"
acc = []; t = None
while True:
    r = s.get(f"{fs}/access", params={"pageSize": 300, **({"pageToken": t} if t else {})}); r.raise_for_status(); j = r.json()
    for d in j.get("documents", []):
        f = {k: list(v.values())[0] for k, v in d.get("fields", {}).items()}; f["uid"] = d["name"].rsplit("/", 1)[1]; acc.append(f)
    t = j.get("nextPageToken")
    if not t: break
res = json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8"))
manual = json.load(open(os.path.join(ROOT, "patreon-map.json")))
keys = {}
for m in ms:
    for n in m["names"]:
        k = sp.nkey(n)
        if len(k) >= 3: keys.setdefault(k, m["id"])
slug_of = {}
for r in res:
    mid = manual.get(r["slug"]) or keys.get(sp.nkey(r["name"])) or keys.get(sp.nkey(r["slug"]))
    if mid: slug_of.setdefault(mid, []).append(r["slug"])
top = [tt for tt in tiers if tt.get("title")]
out = {"tiers": [{k: tt.get(k) for k in ("title", "amount_cents", "published", "patron_count")} for tt in tiers], "people": []}
want = set()
prices = sorted({tt["amount_cents"] for tt in top if tt.get("amount_cents")}, reverse=True)[:2]
for m in ms:
    if m["tier_cents"] in prices and m["status"] == "active_patron":
        slugs = slug_of.get(m["id"], [])
        a = [x for x in acc if str(x.get("email", "")).lower() == m["email"] or x.get("slug") in slugs]
        u = s.post(f"{idt}/accounts:lookup", json={"email": sorted({m["email"]} | {str(x.get("email", "")).lower() for x in a})}).json().get("users", [])
        out["people"].append({**{k: m[k] for k in ("id", "names", "email", "tier", "tier_cents", "paid", "charge", "charge_status", "currency")}, "paying": sp.paying(m), "slugs": slugs,
                              "access": [{k: x.get(k) for k in ("uid", "slug", "name", "email", "disabled", "disabledBy", "isNew", "via")} for x in a],
                              "auth": [{k: y.get(k) for k in ("localId", "email", "disabled", "lastLoginAt")} for y in u]})
out["prices"] = prices
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done", len(out["people"]))
