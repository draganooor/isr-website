"""One-off, read-only (11.12.2026): config/slots tiers and slots booked by logins without a residents.json page. Encrypted report."""
import json, os
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
out = {}
r = s.get(f"{fs}/config/slots"); out["config_slots"] = r.json() if r.ok else r.status_code
r = s.get(f"{fs}/access/Ro1GnmUxkxPV9aIHFt3yAQKecYh1"); out["yugo_access"] = r.json().get("fields") if r.ok else r.status_code
slugs = {x["slug"] for x in json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8"))}
acc = {}; t = None
while True:
    r = s.get(f"{fs}/access", params={"pageSize": 300, **({"pageToken": t} if t else {})}); j = r.json()
    for d in j.get("documents", []):
        f = {k: list(v.values())[0] for k, v in d.get("fields", {}).items()}; acc[d["name"].rsplit("/", 1)[1]] = f
    t = j.get("nextPageToken")
    if not t: break
rows = s.post(fs + ":runQuery", json={"structuredQuery": {"from": [{"collectionId": "slots"}], "where": {"fieldFilter": {"field": {"fieldPath": "t"}, "op": "GREATER_THAN_OR_EQUAL", "value": {"timestampValue": "2026-12-05T00:00:00Z"}}}}}).json()
out["new_slots"] = []
for row in rows:
    d = row.get("document")
    if not d: continue
    f = {k: list(v.values())[0] for k, v in d.get("fields", {}).items()}
    a = acc.get(f.get("uid"))
    if a and a.get("slug") not in slugs:
        out["new_slots"].append({"id": d["name"].rsplit("/", 1)[1], "slug": a.get("slug"), "name": a.get("name"), "isNew": a.get("isNew"), "profile": a.get("profile"), "date": f.get("date"), "hour": f.get("hour"), "t": f.get("t")})
out["slots_since_0512_total"] = sum(1 for row in rows if row.get("document"))
out["slots_query_raw_err"] = rows if isinstance(rows, dict) else None
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done")
