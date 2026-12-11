"""One-off, read-only (11.12.2026): check KOHAIL's Koalendar booking to the resident area as slots/2026-12-26_11 (no new calendar event,
no notification). Also reports his Patreon tier. Encrypted report."""
import datetime as dt, json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, sync_patreon as sp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
M, UID, SID, EV = "kohail@kohailmusic.com", "9IwIwIhmFVZ0yxMWpB18uJo5JUr1", "2026-12-26_11", "rsagmp49gm0rsuteasia6jdfg8"
out = {}
ms = sp.members(os.environ["PATREON_TOKEN"])
out["patreon"] = [{k: m[k] for k in ("status", "tier", "tier_cents", "paid", "currency", "charge", "charge_status", "cadence")} | {"paying": sp.paying(m)} for m in ms if m["email"] == M]
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/calendar"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
cal = "https://www.googleapis.com/calendar/v3/calendars/ibizastardustradio%40gmail.com/events"
ev = s.get(f"{cal}/{EV}").json()
out["event"] = {k: ev.get(k) for k in ("status", "summary", "start", "end", "extendedProperties")} | {"desc_head": (ev.get("description") or "")[:120]}
acc = s.get(f"{fs}/access/{UID}").json().get("fields", {})
slug, name = acc["slug"]["stringValue"], acc["name"]["stringValue"]
ex = s.get(f"{fs}/slots/{SID}")
out["slot_before"] = ex.json() if ex.ok else ex.status_code
ok = (ev.get("status") == "confirmed" and ev["start"]["dateTime"].startswith("2026-12-26T11:00:00+01:00") and M in (ev.get("description") or "")
      and not (ev.get("extendedProperties", {}).get("private", {}).get("isrSlot")) and ex.status_code == 404)
out["ok_to_link"] = ok
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done")
