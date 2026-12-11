"""One-off (11.12.2026): why was John Gabriel's slot on 18.12. cancelled? Read-only. Report goes to /tmp/report.json (encrypted in the log)."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import sync_patreon as sp
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request
out = {}
KEYS = ("gabriel", "smagorinsky")
ms = sp.members(os.environ["PATREON_TOKEN"])
out["patreon"] = [m for m in ms if any(k in json.dumps(m["names"]).lower() or k in m["email"] for k in KEYS)]
out["patreon_paying_flag"] = [sp.paying(m) for m in out["patreon"]] if hasattr(sp, "paying") else None
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/calendar.readonly", "https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
r = s.get("https://www.googleapis.com/calendar/v3/calendars/ibizastardustradio%40gmail.com/events",
          params={"q": "Gabriel", "showDeleted": "true", "timeMin": "2026-12-01T00:00:00Z", "timeMax": "2027-07-01T00:00:00Z", "singleEvents": "true", "maxResults": 250})
out["calendar"] = [{k: e.get(k) for k in ("id", "status", "summary", "start", "updated", "description", "attendees")} for e in r.json().get("items", [])] if r.ok else r.text[:500]
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
for path in ("pages/john-gabriel",):
    r = s.get(f"{fs}/{path}"); out[path] = r.json().get("fields", {}).get("active") if r.ok else r.status_code
q = {"structuredQuery": {"from": [{"collectionId": "access"}], "where": {"fieldFilter": {"field": {"fieldPath": "slug"}, "op": "EQUAL", "value": {"stringValue": "john-gabriel"}}}}}
r = s.post(fs + ":runQuery", json=q); out["access"] = r.json() if r.ok else r.text[:300]
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str)
print("done", len(out["patreon"]), "patreon matches")
