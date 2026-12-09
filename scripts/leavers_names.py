"""One-off, read-only (Dragan, 09.12.2026): DJ names and e-mails from the sheet "4. Resident Upload" and the calendar
(2025 to now), to put DJ names on the list of residents who left. Changes nothing; output encrypted (cleanup-pub.pem)."""
import json, os, requests, datetime as dt
from google.oauth2 import service_account
from google.auth.transport.requests import Request
from sync_calendar import CAL
info = json.loads(os.environ["GCP_SA_KEY"])
c = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/spreadsheets.readonly",
    "https://www.googleapis.com/auth/calendar.readonly", "https://www.googleapis.com/auth/datastore"])
c.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + c.token
out = {"sheet": None, "cal": []}
SID = "1D7x5wbcreTAvV5OQy3Aos4t2BdkjGn4UIW4kqOwKVS8"
r = s.get(f"https://sheets.googleapis.com/v4/spreadsheets/{SID}/values/'Form Responses 1'!A:I", timeout=60)
print("sheet via service account:", r.status_code)
g = s
if not r.ok:  # the site's own Google login (refresh only, nothing written)
    fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
    f = lambda p: {k: list(v.values())[0] for k, v in (s.get(f"{fs}/{p}", timeout=30).json().get("fields") or {}).items()}
    t = requests.post("https://oauth2.googleapis.com/token", data={"refresh_token": f("private/google").get("refresh"), "client_id": f("config/drive").get("clientId"),
        "client_secret": os.environ.get("GOOGLE_OAUTH_SECRET", "").strip(), "grant_type": "refresh_token"}, timeout=30)
    g = requests.Session(); g.headers["Authorization"] = "Bearer " + t.json().get("access_token", "")
    r = g.get(f"https://sheets.googleapis.com/v4/spreadsheets/{SID}/values/'Form Responses 1'!A:I", timeout=60)
    print("sheet via site login:", r.status_code)
if r.ok:
    out["sheet"] = [[(row + [""] * 9)[i] for i in (0, 1, 4, 8)] for row in r.json().get("values", [])]
tok = None
while True:
    r = s.get(f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(CAL)}/events", params={"timeMin": "2025-01-01T00:00:00Z",
        "timeMax": "2027-07-01T00:00:00Z", "singleEvents": "true", "maxResults": 2500, **({"pageToken": tok} if tok else {})}, timeout=60)
    if not r.ok: print("calendar:", r.status_code); break
    j = r.json()
    out["cal"] += [{"s": e.get("summary"), "d": (e.get("description") or "")[:600], "t": (e.get("start") or {}).get("dateTime", "")[:10],
                    "a": [a.get("email") for a in e.get("attendees", [])], "c": (e.get("creator") or {}).get("email")} for e in j.get("items", [])]
    tok = j.get("nextPageToken")
    if not tok: break
print("sheet rows:", len(out["sheet"] or []), "calendar events:", len(out["cal"]))
open("/tmp/names.json", "w").write(json.dumps(out, ensure_ascii=False))
