"""One-off, read-only (Dragan, 09.12.2026): every Patreon member with their pledge history, so the list of residents
who left in 2026 (cancelled or declined) can be made. Changes nothing anywhere; the output is encrypted (cleanup-pub.pem)."""
import json, os, requests
API = "https://www.patreon.com/api/oauth2/v2"
tok = os.environ["PATREON_TOKEN"]
H = {"Authorization": f"Bearer {tok}", "User-Agent": "ISR website sync"}
out = []
for c in requests.get(f"{API}/campaigns", headers=H, timeout=30).json()["data"]:
    url = f"{API}/campaigns/{c['id']}/members"
    params = {"include": "user,currently_entitled_tiers,pledge_history",
              "fields[member]": "full_name,email,patron_status,pledge_relationship_start,last_charge_date,last_charge_status,currently_entitled_amount_cents,pledge_cadence,next_charge_date,is_gifted",
              "fields[user]": "full_name,vanity", "fields[tier]": "title,amount_cents",
              "fields[pledge-event]": "date,type,payment_status,tier_title,amount_cents,currency_code,pledge_payment_status", "page[count]": 500}
    while url:
        r = requests.get(url, headers=H, params=params, timeout=60); r.raise_for_status(); d = r.json(); params = None
        inc = {(i["type"], i["id"]): i.get("attributes", {}) for i in d.get("included", [])}
        for m in d["data"]:
            rel = m.get("relationships", {})
            uid = (rel.get("user", {}).get("data") or {}).get("id")
            out.append({"id": m["id"], **m["attributes"], "user": inc.get(("user", uid), {}),
                        "tiers": [inc.get(("tier", t["id"]), {}) for t in (rel.get("currently_entitled_tiers", {}).get("data") or [])],
                        "history": sorted([inc.get(("pledge-event", e["id"]), {}) for e in (rel.get("pledge_history", {}).get("data") or [])], key=lambda e: e.get("date") or "")})
        url = (d.get("links") or {}).get("next")
print("members:", len(out))
open("/tmp/report.json", "w").write(json.dumps(out, ensure_ascii=False))
