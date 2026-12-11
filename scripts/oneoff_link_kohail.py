"""One-off (11.12.2026, Dragan decided on the card at 23:04 UTC): link KOHAIL's Koalendar booking (Sat 26.12. 11:00) to the
resident area as slots/2026-12-26_11. No new calendar event, no notification, no mail. Encrypted report."""
import datetime as dt, json, os
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request
M, UID, SID, EV = "kohail@kohailmusic.com", "9IwIwIhmFVZ0yxMWpB18uJo5JUr1", "2026-12-26_11", "rsagmp49gm0rsuteasia6jdfg8"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/calendar"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
cal = "https://www.googleapis.com/calendar/v3/calendars/ibizastardustradio%40gmail.com/events"
out = {}
ev = s.get(f"{cal}/{EV}").json()
acc = s.get(f"{fs}/access/{UID}").json().get("fields", {})
slug, name = acc["slug"]["stringValue"], acc["name"]["stringValue"]
ex = s.get(f"{fs}/slots/{SID}")
ok = (ev.get("status") == "confirmed" and ev["start"]["dateTime"].startswith("2026-12-26T11:00:00+01:00") and M in (ev.get("description") or "")
      and not (ev.get("extendedProperties") or {}).get("private", {}).get("isrSlot") and ex.status_code == 404 and slug == "mourad-kohail")
out["checks_ok"] = ok
if ok:
    # mark the event first, so the sync never sees the slot without its event (it would delete it) or makes a 2nd event
    r = s.patch(f"{cal}/{EV}", params={"sendUpdates": "none"}, json={"extendedProperties": {"private": {"isrSlot": SID}}}); out["event_patch"] = r.status_code
    if r.ok:
        body = {"fields": {"uid": {"stringValue": UID}, "slug": {"stringValue": slug}, "name": {"stringValue": name}, "date": {"stringValue": "2026-12-26"},
                           "hour": {"stringValue": "11"}, "t": {"timestampValue": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}, "calId": {"stringValue": EV}}}
        r = s.patch(f"{fs}/slots/{SID}", params={"currentDocument.exists": "false"}, json=body); out["slot_create"] = r.status_code
    e2 = s.get(f"{cal}/{EV}").json(); out["event_after"] = {k: e2.get(k) for k in ("status", "summary", "start", "end", "extendedProperties", "attendees")}
    out["slot_after"] = s.get(f"{fs}/slots/{SID}").json().get("fields")
else:
    out["event"] = {k: ev.get(k) for k in ("status", "start", "extendedProperties")}; out["slot_status"] = ex.status_code
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done", ok)
