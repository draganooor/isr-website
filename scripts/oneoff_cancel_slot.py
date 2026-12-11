"""One-off (11.12.2026, Dragan decided 22:24 UTC): cancel resident slot 2026-12-30_22 of Yugothebishop silently, then one mail from residents@."""
import datetime as dt, json, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
SID, UID, TO = "2026-12-30_22", "Ro1GnmUxkxPV9aIHFt3yAQKecYh1", "bookings.yugothebishop@gmail.com"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/calendar"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
f = pp.FS(s, info["project_id"])
slot = f.get(f"slots/{SID}")
print("slot:", {k: slot.get(k) for k in ("date", "hour", "uid", "guestKey", "calId")} if slot else None)
if not slot or slot.get("uid") != UID or slot.get("guestKey"):
    print("not his resident slot, stopping"); sys.exit(1)
s.delete(f"{f.base}/slots/{SID}", timeout=30).raise_for_status(); print("slot deleted")
cal = "https://www.googleapis.com/calendar/v3/calendars/ibizastardustradio%40gmail.com/events"
if slot.get("calId"):
    r = s.delete(f"{cal}/{slot['calId']}", params={"sendUpdates": "none"}, timeout=30); print("calendar event delete:", r.status_code)
r = s.get(cal, params={"timeMin": "2026-12-30T20:30:00Z", "timeMax": "2026-12-30T22:30:00Z", "singleEvents": "true"}, timeout=30)
print("calendar 30.12. 21:30-23:30 Ibiza now:", [(e.get("summary"), e["start"].get("dateTime")) for e in r.json().get("items", [])])
lines = open(os.path.join(os.path.dirname(__file__), "oneoff_cancel_mail.txt"), encoding="utf-8").read().split("\n")
f.add("mail", {"to": TO, "kind": "booking-cancelled", "t": dt.datetime.now(dt.timezone.utc), "message": {"subject": lines[0].strip(), "text": "\n".join(lines[1:]).strip() + "\n"}})
print("mail queued")
for _ in range(24):
    time.sleep(10)
    st = [(m.get("delivery") or {}) for _, m in f.query("mail", "to", TO) if m.get("kind") == "booking-cancelled"]
    state = st[0].get("state") if st else None; print("state:", state)
    if state in ("SUCCESS", "ERROR"): print("error:", st[0].get("error")); break
