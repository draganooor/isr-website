# One-off (20.12.2026): Yugo The Bishop's login was made with the name Patreon had then ("Bookings Yugothebishop", from his
# e-mail). He calls himself "Yugo The Bishop" (Patreon now, Dragan: always the DJ name exactly as the DJ writes it).
# Login, community entry, his shows, his future slots and their calendar titles get the DJ name.
import sys, datetime as dt, requests
sys.path.insert(0, "scripts")
import sync_calendar as sc
from paypal_donations import FS
s, project = sc.session()
fs = FS(s, project)
SLUG, NAME = "bookings-yugothebishop", "Yugo The Bishop"
ev_url = f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(sc.CAL)}/events"
today = dt.date.today().isoformat()
uids = [u for u, a in fs.query("access", "slug", SLUG)]
print("logins", len(uids))
for u in uids:
    fs.set(f"access/{u}", {"name": NAME})
    for d, c in fs.query("communityMembers", "slug", SLUG):
        fs.set(f"communityMembers/{d}", {"name": NAME})
    for d, x in fs.query("shows", "uid", u):
        if x.get("name") != NAME:
            fs.set(f"shows/{d}", {"name": NAME}); print("show", d, x.get("airDate"))
    for d, x in fs.query("slots", "uid", u):
        if (x.get("date") or "") < today: continue
        fs.set(f"slots/{d}", {"name": NAME})
        if x.get("calId"):
            r = s.patch(f"{ev_url}/{x['calId']}", json={"summary": NAME}, timeout=30)
            print("slot", d, "calendar", r.status_code)
