# One-off (22.12.2026), read only: guest/supporter slots from today on whose booking e-mail belongs to a resident login.
import sys, re, datetime as dt, requests
sys.path.insert(0, "scripts")
import sync_calendar as sc
s, project = sc.session()
fsb = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"
now = dt.datetime.now(sc.TZ)
acc = sc._logins(s, fsb, now)
names, tok = {}, None
while True:
    j = s.get(fsb + "/access", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=30).json()
    for d in j.get("documents", []):
        names[d["name"].rsplit("/", 1)[1]] = d.get("fields", {}).get("name", {}).get("stringValue", "?")
    tok = j.get("nextPageToken")
    if not tok: break
ev_url = f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(sc.CAL)}/events"
evs, tok = [], None
while True:
    j = s.get(ev_url, params={"timeMin": now.isoformat(), "timeMax": (now + dt.timedelta(weeks=60)).isoformat(), "singleEvents": "true", "maxResults": 2500, **({"pageToken": tok} if tok else {})}, timeout=30).json()
    evs += j.get("items", []); tok = j.get("nextPageToken")
    if not tok: break
for e in evs:
    desc = e.get("description", "") or ""
    if e.get("status") == "cancelled" or "dateTime" not in e.get("start", {}): continue
    a = dt.datetime.fromisoformat(e["start"]["dateTime"]).astimezone(sc.TZ)
    if "bear" in (e.get("summary") or "").lower():
        print("BEAR", a.strftime("%Y-%m-%d %H:%M"), "| kind:", (re.search(r"Event\s*•\s*([^\n]+)", desc) or [None, "-"])[1], "| mail in desc:", bool(re.search(r"Guest\s*•[^(\n]*\(([^)\s]+@[^)\s]+)\)", desc)))
    if not re.search(r"Event\s*•\s*(Guest|Supporters?) slot", desc, re.I): continue
    m = re.search(r"Guest\s*•[^(\n]*\(([^)\s]+@[^)\s]+)\)", desc)
    uid = m and (acc["by_mail"].get(m.group(1).strip().lower()) or sc.alias_uid(acc, m.group(1)))
    if uid:
        print("RESIDENT", names.get(uid), "|", a.strftime("%Y-%m-%d %H:%M"), "|", re.search(r"Event\s*•\s*([^\n]+)", desc).group(1))
