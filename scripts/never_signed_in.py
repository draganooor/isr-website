"""One-off (Dragan 19.12.2026): residents with an open Mission Control login who never signed in, for an Instagram DM
reminder. Same rule as admin/signups.js. Writes /tmp/never.json (encrypted by the workflow, nothing personal logged)."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session
from paypal_donations import FS, _val

s, project = session()
fs = FS(s, project)
first = {}
for _, a in fs.query("activity", "kind", "login"):
    if a.get("uid"):
        first[a["uid"]] = 1
acc, token = {}, None
while True:
    r = s.get(f"{fs.base}/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
    j = r.json()
    for d in j.get("documents", []):
        acc[d["name"].rsplit("/", 1)[1]] = {k: _val(v) for k, v in d.get("fields", {}).items()}
    token = j.get("nextPageToken")
    if not token:
        break
res = {u: a for u, a in acc.items() if a.get("role") != "guest" and not a.get("test") and not a.get("disabled")}
out = [{"uid": u, "name": a.get("name"), "email": a.get("email"), "slug": a.get("slug"), "tier": a.get("tier"),
        "lang": a.get("lang"), "langs": a.get("langs")} for u, a in res.items() if u not in first]
json.dump({"residents": len(res), "signed_in": sum(1 for u in res if u in first), "never": out}, open("/tmp/never.json", "w"), default=str)
print(len(res), "residents,", len(out), "never signed in")

# Dragan 19.12.: when did each of them last book a slot? Bookings from the station calendar, matched by the login's
# e-mail (Koalendar description / attendee), by the resident-area slot, or by the DJ name like the website does it.
import datetime as dt, re, requests
from zoneinfo import ZoneInfo
from build_dj_calendars import session as cal_session, CAL, HISTORY_FROM
from notify_followers import matcher
cs, _ = cal_session()
TZ = ZoneInfo("Europe/Madrid"); now = dt.datetime.now(TZ)
ev_url = f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(CAL)}/events"
items, token = [], None
while True:
    r = cs.get(ev_url, params={"timeMin": HISTORY_FROM, "timeMax": (now + dt.timedelta(weeks=30)).isoformat(), "singleEvents": "true",
                               "maxResults": 2500, **({"pageToken": token} if token else {})}, timeout=60); r.raise_for_status()
    j = r.json(); items += j.get("items", []); token = j.get("nextPageToken")
    if not token:
        break
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
residents = [x for x in json.load(open(os.path.join(root, "residents.json"), encoding="utf-8")) if x.get("slug") and x.get("name")]
known = {x["slug"] for x in residents}
residents += [{"slug": a["slug"], "name": a.get("name") or a["slug"]} for a in res.values() if a.get("slug") and a["slug"] not in known]
find, by = matcher(residents)
slot_slug = {}
want = {o["uid"]: o for o in out}
bymail = {(o["email"] or "").lower(): o["uid"] for o in out if o.get("email")}
byslug = {o["slug"]: o["uid"] for o in out if o.get("slug")}
for o in out:
    o["bookings"] = []
for e in items:
    if e.get("status") == "cancelled" or "dateTime" not in e.get("start", {}):
        continue
    start = dt.datetime.fromisoformat(e["start"]["dateTime"]).astimezone(TZ)
    desc = (e.get("description") or "").lower()
    uids = set()
    for m in set(re.findall(r"[\w.+-]+@[\w-]+\.[\w.-]+", desc)) | {a.get("email", "").lower() for a in e.get("attendees", [])}:
        if m in bymail:
            uids.add(bymail[m])
    sid = e.get("extendedProperties", {}).get("private", {}).get("isrSlot")
    if sid:
        if sid not in slot_slug:
            d = cs.get(f"{fs.base}/slots/{requests.utils.quote(sid, safe='')}", timeout=30)
            slot_slug[sid] = (_val(d.json().get("fields", {}).get("slug", {})) if d.ok else None)
        if slot_slug[sid] in byslug:
            uids.add(byslug[slot_slug[sid]])
    hit = find(" ".join(str(e.get("summary", "")).split()))
    if hit and hit["slug"] in byslug:
        uids.add(byslug[hit["slug"]])
    for u in uids:
        want[u]["bookings"].append({"created": e.get("created", "")[:10], "show": start.strftime("%Y-%m-%d %H:%M")})
for o in out:
    b = o.pop("bookings")
    o["last_booked"] = max((x["created"] for x in b), default=None)
    o["last_show"] = max((x["show"] for x in b if x["show"] <= now.strftime("%Y-%m-%d %H:%M")), default=None)
    o["next_show"] = min((x["show"] for x in b if x["show"] > now.strftime("%Y-%m-%d %H:%M")), default=None)
    o["n_bookings"] = len(b)
json.dump({"residents": len(res), "signed_in": sum(1 for u in res if u in first), "never": out}, open("/tmp/never.json", "w"), default=str)
print(sum(1 for o in out if o["last_booked"]), "of", len(out), "with bookings")
