"""One-off, read-only: anonymous list of Patreon charges (no names, no mails) to work out the monthly fees."""
import json, os, requests
T = os.environ["PATREON_TOKEN"]; API = "https://www.patreon.com/api/oauth2/v2"
def get(u, p=None):
    r = requests.get(u, headers={"Authorization": f"Bearer {T}", "User-Agent": "ISR website sync"}, params=p, timeout=60); r.raise_for_status(); return r.json()
rows = []
for c in get(f"{API}/campaigns")["data"]:
    u = f"{API}/campaigns/{c['id']}/members"
    p = {"include": "pledge_history", "page[count]": 500, "fields[member]": "campaign_lifetime_support_cents,patron_status,pledge_cadence,currently_entitled_amount_cents",
         "fields[pledge-event]": "amount_cents,currency_code,date,type,payment_status,tier_title"}
    while u:
        d = get(u, p); p = None
        ev = {e["id"]: e["attributes"] for e in d.get("included", []) if e["type"] == "pledge-event"}
        for m in d["data"]:
            rows.append({**m["attributes"], "ev": [ev[e["id"]] for e in (m["relationships"].get("pledge_history", {}).get("data") or []) if e["id"] in ev]})
        u = (d.get("links") or {}).get("next")
json.dump(rows, open("/tmp/report.json", "w")); print("members", len(rows))
