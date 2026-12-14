"""One-off (14.12.2026): Patreon pledge history for one patron (tier changes). Output only to /tmp/report.json (encrypted by the workflow)."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from sync_patreon import members, get, API
tok = os.environ["PATREON_TOKEN"]
mail = os.environ["MAIL"].lower()
ms = [m for m in members(tok) if m["email"] == mail]
out = {"members": ms, "history": []}
for m in ms:
    d = get(f"{API}/members/{m['id']}", tok, {"include": "pledge_history,currently_entitled_tiers",
        "fields[member]": "full_name,patron_status,pledge_relationship_start,last_charge_date,last_charge_status,currently_entitled_amount_cents,lifetime_support_cents",
        "fields[pledge-event]": "type,date,amount_cents,currency_code,payment_status,pledge_payment_status,tier_title,tier_id",
        "fields[tier]": "title,amount_cents"})
    out["member_attr"] = d["data"]["attributes"]
    out["history"] += sorted([e.get("attributes", {}) for e in d.get("included", []) if e["type"] == "pledge-event"], key=lambda e: e.get("date") or "")
json.dump(out, open("/tmp/report.json", "w"), ensure_ascii=False, indent=1, default=str)
print("members", len(ms), "events", len(out["history"]))
