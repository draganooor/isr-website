"""Two-way link between the resident booking system (Firestore "slots") and the station's
Google Calendar (ibizastardustradio@gmail.com), run every 10 minutes by GitHub Actions.

1. Every upcoming booking from the resident area becomes a calendar event (DJ name, booking
   profile), and the event is removed again when the booking is cancelled.
   Deleting that event in the calendar cancels the booking.
2. Every other timed event in the calendar (Koalendar bookings, manual entries) is written to
   config/busy, so those hours are greyed out and cannot be booked in the resident area.
3. (Removed 15.12.2026: residents no longer get the Koalendar page they last booked with as booking
   profile; the Patreon tier decides, portal/slots.js planFor.)
4. Accepted guest DJs (Firestore "guests", status "approved") get their air date as soon as they book
   in Koalendar with the e-mail they submitted their mix with.
5. New show uploads are archived in ISR's Google Drive with a sheet row each (archive_drive.py).
6. Residents' rotation tracks: every play is noted for "Your Tracks", out of the rotation when the residency ends (track_plays.py).
8. Instagram in the calendar (13.12.2026): bookings from the resident area and the guest page carry the DJ's handle
   ("Instagram handle", like Koalendar) plus a clickable profile link; upcoming entries without a link get one.
7. Show archive: aired shows go to ISR's Mixcloud channel, residents with the add-on get them on their page (mixcloud_archive.py).

Needs the repository secret GCP_SA_KEY: the JSON key of a service account of the Firebase
project, with the calendar shared to that account ("Make changes to events")."""
import datetime as dt, json, os, re, sys
from zoneinfo import ZoneInfo
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request

TZ = ZoneInfo("Europe/Madrid")
CAL = os.environ.get("CALENDAR_ID", "ibizastardustradio@gmail.com")
WEEKS = 27  # how far ahead busy hours are collected (longest booking window is 26 weeks)
# how far ahead calendar events are read at all: fixed slots and old Koalendar bookings can lie up to a year ahead, and
# every future booking has to show up in the resident's Mission Control (calbook, Dragan 19.12.2026)
AHEAD_WEEKS = 53


def session():
    raw = os.environ.get("GCP_SA_KEY", "").strip()
    if not raw:
        print("GCP_SA_KEY secret is not set; skipping"); sys.exit(0)
    info = json.loads(raw)
    creds = service_account.Credentials.from_service_account_info(info, scopes=[
        "https://www.googleapis.com/auth/calendar", "https://www.googleapis.com/auth/datastore",
        "https://www.googleapis.com/auth/devstorage.read_write",
        "https://www.googleapis.com/auth/cloud-platform"])
    creds.refresh(Request())
    s = requests.Session(); s.headers["Authorization"] = "Bearer " + creds.token
    return s, info["project_id"]


def val(v):
    for k in ("stringValue", "integerValue", "booleanValue", "doubleValue"):
        if k in v:
            return v[k]
    return None


def run(s, project, full=True):
    fs = os.environ.get("FS_BASE", "https://firestore.googleapis.com/v1") + f"/projects/{project}/databases/(default)/documents"
    ev_url = os.environ.get("CAL_BASE", "https://www.googleapis.com/calendar/v3") + f"/calendars/{requests.utils.quote(CAL)}/events"
    now = dt.datetime.now(TZ); today = now.date().isoformat()

    # bookings from the resident area (today and later)
    slots = {}
    q = {"structuredQuery": {"from": [{"collectionId": "slots"}], "where": {"fieldFilter": {
        "field": {"fieldPath": "date"}, "op": "GREATER_THAN_OR_EQUAL", "value": {"stringValue": today}}}}}
    r = s.post(fs + ":runQuery", json=q, timeout=30); r.raise_for_status()
    for row in r.json():
        d = row.get("document")
        if not d:
            continue
        f = {k: val(v) for k, v in d.get("fields", {}).items()}
        f["bookedAt"] = d.get("fields", {}).get("t", {}).get("timestampValue") or ""
        if not f.get("blocked"):
            slots[d["name"].rsplit("/", 1)[1]] = f
    # calendar events: the last 120 days (to learn which Koalendar page each DJ used) and ahead
    allev, token = [], None
    t_min = (now - dt.timedelta(days=120)).isoformat()
    t_max = (now + dt.timedelta(weeks=AHEAD_WEEKS)).isoformat()
    while True:
        r = s.get(ev_url, params={"timeMin": t_min, "timeMax": t_max, "singleEvents": "true", "maxResults": 2500,
                                  "orderBy": "startTime", **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json(); allev += j.get("items", []); token = j.get("nextPageToken")
        if not token:
            break
    day0 = dt.datetime.combine(now.date(), dt.time(0), TZ).isoformat()
    events = [e for e in allev if e.get("end", {}).get("dateTime", "9") >= day0]

    # (until 15.12.2026 residents without a booking profile got the Koalendar page they last booked with; that gave some
    # of them the wrong limit, e.g. ReNoir the 2-weekend page, so now the Patreon tier decides, see portal/slots.js planFor)
    assigned = 0

    # accepted guest DJs: their Koalendar booking (matched by e-mail) becomes the air date of their mix
    booked_guests = book_guests(s, fs, events, now, slots)

    profiles = {}  # uid -> booking profile, for the event text
    for f in slots.values():
        if f.get("uid") and f["uid"] not in profiles:
            r = s.get(f"{fs}/access/{f['uid']}", timeout=30)
            profiles[f["uid"]] = val(r.json().get("fields", {}).get("profile", {})) if r.ok else None

    ours = {e["extendedProperties"]["private"]["isrSlot"]: e for e in events
            if e.get("extendedProperties", {}).get("private", {}).get("isrSlot")}

    # 1. bookings -> calendar
    made = gone = 0
    for sid, f in list(slots.items()):
        if sid in ours:
            continue
        if f.get("calId"):
            # the event was deleted in the calendar: the calendar is the truth, so cancel the booking
            s.delete(f"{fs}/slots/{sid}", timeout=30); del slots[sid]; gone += 1
            continue
        h = int(f["hour"]); start = dt.datetime.fromisoformat(f["date"]).replace(hour=h, tzinfo=TZ)
        prof = profiles.get(f.get("uid")) or "resident"
        desc = f"Event • {prof}\n\nBooked in ISR Mission Control."
        if f.get("extra"):  # prize-wheel extra slot, cancelled if the residency ends (scripts/booking_rules.py)
            desc += "\n\nExtra slot won on the prize wheel."
        if f.get("guestKey"):  # guest DJ or supporter, booked on the guest page (guest/book.html)
            gb = guest_book(s, fs, f["guestKey"])
            desc = f"Event • {GUEST_LABEL.get(f.get('kind'), 'Guest slot')}\n\nGuest • {gb.get('name') or f.get('name')} ({gb.get('email') or '-'})\n\nBooked on the ISR guest page."
        desc += ig_block(insta_for(s, fs, f))  # like Koalendar: the poster workflow tags the handle from the calendar
        body = {"summary": f.get("name") or f.get("slug") or "Resident",
                "description": desc,
                "start": {"dateTime": start.isoformat(), "timeZone": "Europe/Madrid"},
                "end": {"dateTime": (start + dt.timedelta(hours=1)).isoformat(), "timeZone": "Europe/Madrid"},
                "extendedProperties": {"private": {"isrSlot": sid}}}
        r = s.post(ev_url, json=body, timeout=30); r.raise_for_status(); made += 1
        s.patch(f"{fs}/slots/{sid}", params={"updateMask.fieldPaths": "calId"},
                json={"fields": {"calId": {"stringValue": r.json()["id"]}}}, timeout=30).raise_for_status()
        f["calId"] = r.json()["id"]
    try:
        print(f"instagram links added: {insta_links(s, fs, ev_url, events, ours, slots, now)}")
    except Exception as e:  # never let this stop the sync
        print("instagram links failed:", e)
    booked_guests += guest_slots(s, fs, slots, events, ev_url)
    try:
        print(f"show reminders: {show_reminders(s, fs, now)} sent")
    except Exception as e:  # never let a mail problem stop the sync
        print("show reminders failed:", e)
    for sid, e in ours.items():
        if sid not in slots and e["start"].get("dateTime", "") >= now.isoformat():
            s.delete(f"{ev_url}/{e['id']}", timeout=30); gone += 1

    # 2. everything else in the calendar -> busy hours in the resident area
    busy = set()
    for e in events:
        if e.get("status") == "cancelled" or e.get("transparency") == "transparent":
            continue
        if e.get("extendedProperties", {}).get("private", {}).get("isrSlot"):
            continue  # our own booking, already a slot
        if "dateTime" not in e.get("start", {}):
            continue  # all-day entries do not block hours
        a = dt.datetime.fromisoformat(e["start"]["dateTime"]).astimezone(TZ)
        b = dt.datetime.fromisoformat(e["end"]["dateTime"]).astimezone(TZ)
        t = a.replace(minute=0, second=0, microsecond=0)
        while t < b:
            busy.add(f"{t.date().isoformat()}_{t.hour:02d}"); t += dt.timedelta(hours=1)
    doc = {"fields": {"hours": {"arrayValue": {"values": [{"stringValue": x} for x in sorted(busy)]}},
                      "updated": {"timestampValue": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")}}}
    s.patch(f"{fs}/config/busy", json=doc, timeout=30).raise_for_status()
    # everything taken (calendar + portal bookings), for the guest booking page, which can't read the slots
    taken = {"fields": {"hours": {"arrayValue": {"values": [{"stringValue": x} for x in sorted(busy | set(slots))]}},
                        "updated": doc["fields"]["updated"]}}
    s.patch(f"{fs}/config/taken", json=taken, timeout=30).raise_for_status()
    # 2b. calendar bookings that were not made in Mission Control (Koalendar, fixed slots ISR entered by hand) show up in
    #     the resident's own "Your booked slots" and count towards the monthly limit (calbook/{uid}, Dragan 15.12.2026)
    try:
        print(f"calendar bookings for residents: {calendar_bookings(s, fs, allev, now)}")
    except Exception as e:  # never let this stop the sync
        print("calendar bookings failed:", e)
    # 3. the public weekly schedule for the website's on-air view and schedule (public/schedule), every 5 minutes, so a show
    #    deleted or moved in the calendar disappears from the site within minutes (schedule.json is only rebuilt every few hours)
    try:
        public_schedule(s, fs, events, slots, now)
    except Exception as e:  # never let this stop the sync
        print("public schedule failed:", e)
    print(f"guests booked: {booked_guests}, profiles assigned: {assigned}, bookings: {len(slots)}, new events: {made}, removed: {gone}, busy hours: {len(busy)}")


_CB = {}  # uid -> last written list, so unchanged documents are not written again every few minutes
_ACC = {"t": None, "by_mail": {}, "by_name": {}, "by_pid": {}}
# second e-mails of residents (booking e-mail differs from the Patreon one): sha256(e-mail)[:16] -> Patreon member id
# (slot-check-alias.json, also used by the weekly slot check); the login carries the member id (access/{uid}.pid)
try:
    ALIAS = json.load(open(os.path.join(os.path.dirname(__file__), "..", "slot-check-alias.json")))
except Exception:
    ALIAS = {}


def alias_uid(acc, mail):
    import hashlib
    mid = ALIAS.get(hashlib.sha256((mail or "").strip().lower().encode()).hexdigest()[:16])
    return mid and acc["by_pid"].get(mid)


def _norm(x):
    return re.sub(r"[^a-z0-9]+", "", (x or "").lower().replace("dj ", ""))


def _logins(s, fs, now):
    """access/{uid}: e-mail and resident name -> uid, refreshed every 30 minutes."""
    if _ACC["t"] and now - _ACC["t"] < dt.timedelta(minutes=30):
        return _ACC
    by_mail, by_name, by_pid, token = {}, {}, {}, None
    while True:
        r = s.get(fs + "/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json()
        for d in j.get("documents", []):
            f = {k: val(v) for k, v in d.get("fields", {}).items()}
            uid = d["name"].rsplit("/", 1)[1]
            if f.get("role") == "guest":  # guest DJ logins (resident/guest.js) never get resident bookings
                continue
            if f.get("email"):
                by_mail[f["email"].strip().lower()] = uid
            if f.get("pid"):
                by_pid[f["pid"]] = uid
            for n in (f.get("name"), f.get("slug")):
                if _norm(n):
                    by_name.setdefault(_norm(n), uid)
        token = j.get("nextPageToken")
        if not token:
            break
    _ACC.update(t=now, by_mail=by_mail, by_name=by_name, by_pid=by_pid)
    return _ACC


def calendar_bookings(s, fs, allev, now):
    """Resident bookings in the calendar that are not Mission Control slots (Koalendar pages "Event • resident-…", also
    recurring fixed slots): matched to the login by the booking e-mail, else by the DJ name / event title.
    ISR's fixed slots are black (graphite, colorId 8) in the calendar, also when entered by hand (Dragan 15.12.2026), until
    they are programmed in Radio King; then they are coloured like every show (green), so recurring "resident" entries count too.
    Guest and supporter slots of a DJ who is a resident now come along with guest: true (not counted towards the limit).
    Written to calbook/{uid} = {items: [{date, hour, fixed, guest}]}, from the first of this month on (the monthly limit counts them)."""
    acc = _logins(s, fs, now)
    month0 = dt.datetime.combine(now.date().replace(day=1), dt.time(0), TZ).isoformat()
    found = {}
    for e in allev:
        if e.get("status") == "cancelled" or "dateTime" not in e.get("start", {}):
            continue
        desc = e.get("description", "")
        fixed = e.get("colorId") == "8" or bool(e.get("recurringEventId"))  # fixed slots are black (graphite) in the calendar
        guest = bool(re.search(r"Event\s*•\s*(Guest|Supporters?) slot", desc, re.I))
        if e.get("extendedProperties", {}).get("private", {}).get("isrSlot") and not guest:
            continue  # booked in Mission Control: already a slot (a slot booked on the guest page has no resident uid, Da-Bear 23.12.2026)
        hand_fixed = "Guest slot" not in desc and (e.get("colorId") == "8" or (fixed and re.search(r"\bresident\b", desc, re.I)))
        if not guest and not re.search(r"Event\s*•\s*resident", desc, re.I) and not hand_fixed:
            continue  # other manual entries
        # a fixed slot is black until it is programmed, then it gets the normal colour like every show (Dragan 28.12.2026):
        # a recurring "resident" entry stays a fixed slot after that
        a = dt.datetime.fromisoformat(e["start"]["dateTime"]).astimezone(TZ)
        if a.isoformat() < month0:
            continue
        m = re.search(r"Guest\s*•[^\n]*\(([^()\s]+@[^)\s]+)\)", desc)
        n = re.search(r"DJ Name\s*\n\s*([^\n]+)", desc)
        if guest:
            # a guest or supporter slot booked before the DJ became a resident (Da-Bear, 22.12.2026): it shows up in their
            # resident Mission Control too (show upload, promo), matched only by the booking e-mail, and never counts
            # towards the monthly limit (guest slots are free and separate from resident slots, Dragan 08.12.2026)
            uid = m and (acc["by_mail"].get(m.group(1).strip().lower()) or alias_uid(acc, m.group(1)))
            if uid:
                found.setdefault(uid, set()).add((a.date().isoformat(), a.hour, "guest"))
            continue
        uid = (m and (acc["by_mail"].get(m.group(1).strip().lower()) or alias_uid(acc, m.group(1)))) \
            or (n and acc["by_name"].get(_norm(n.group(1)))) \
            or acc["by_name"].get(_norm(e.get("summary")))
        if uid:
            found.setdefault(uid, set()).add((a.date().isoformat(), a.hour, fixed))
    n = 0
    for uid in set(found) | set(_CB):
        items = sorted({(d, h): f for d, h, f in sorted(found.get(uid, set()), key=lambda x: (x[0], x[1], str(x[2])))}.items())
        if _CB.get(uid) == items:
            continue
        doc = {"fields": {"items": {"arrayValue": {"values": [{"mapValue": {"fields": {
            "date": {"stringValue": d}, "hour": {"integerValue": str(h)}, "fixed": {"booleanValue": f is True},
            **({"guest": {"booleanValue": True}} if f == "guest" else {})}}} for (d, h), f in items]}},
            "updated": {"timestampValue": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")}}}
        s.patch(f"{fs}/calbook/{uid}", json=doc, timeout=30).raise_for_status()
        _CB[uid] = items; n += 1
    return f"{sum(len(v) for v in found.values())} for {len(found)} residents, {n} updated"


_PUB = {}


def public_schedule(s, fs, events, slots, now):
    """Same content as schedule.json (scripts/fetch_schedule.py): today up to and including next Monday, Ibiza time,
    only DJ name, start, end and slot type. Descriptions, e-mails and other private details are never written out."""
    _PUB["events"] = events  # the same events give show_covers.py the DJ's e-mail/handle (never published)
    today = now.date(); next_monday = today + dt.timedelta(days=7 - today.weekday())
    days = [(today + dt.timedelta(days=i)).isoformat() for i in range((next_monday - today).days + 1)]
    lo = dt.datetime.combine(today, dt.time(0), TZ); hi = dt.datetime.combine(next_monday + dt.timedelta(days=1), dt.time(0), TZ)
    out = []
    for e in events:
        if e.get("status") == "cancelled" or "dateTime" not in e.get("start", {}):
            continue
        sid = e.get("extendedProperties", {}).get("private", {}).get("isrSlot")
        if sid and sid not in slots:
            continue  # booking cancelled, its event was just removed
        a = dt.datetime.fromisoformat(e["start"]["dateTime"]).astimezone(TZ)
        b = dt.datetime.fromisoformat(e["end"]["dateTime"]).astimezone(TZ) if "dateTime" in e.get("end", {}) else a + dt.timedelta(hours=1)
        name = " ".join(str(e.get("summary", "")).split())
        if not name or b <= lo or a >= hi:
            continue
        desc = e.get("description", "") or ""
        kind = "Resident" if re.search(r"resident", desc, re.I) else ("Guest" if re.search(r"guest", desc, re.I) else "")
        out.append({"name": name[:80], "start": a.isoformat(), "end": b.isoformat(), "type": kind})
    out.sort(key=lambda x: x["start"])
    data = json.dumps({"days": days, "tz": "Europe/Madrid", "slots": out}, ensure_ascii=False)
    stamp = now.strftime("%Y-%m-%dT%H")  # rewrite at least once an hour, so the site can tell the copy is fresh
    if _PUB.get("data") == data and _PUB.get("stamp") == stamp:
        return
    s.patch(f"{fs}/public/schedule", json={"fields": {"json": {"stringValue": data},
            "updated": {"timestampValue": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")}}}, timeout=30).raise_for_status()
    _PUB.update(data=data, stamp=stamp)


# Instagram in the calendar entry (Dragan, 13.12.2026): the handle as the DJ entered it (for tagging) plus a
# clickable profile link, so nobody has to copy it out. Koalendar wrote "Instagram handle" / "Link to your
# Instagram account" followed by the DJ's entry on the next line.
IG_LINE = re.compile(r"^(?:Instagram handle|Link to your Instagram account[^\n]*)\s*\n\s*(\S[^\n]*)", re.I | re.M)
IG_HTML = re.compile(r"(?:Instagram handle|Link to your Instagram account[^<]*)<br>\s*([^<\s][^<]*)", re.I)
IG_URL = re.compile(r"instagram\.com/([^/?#\s\"'<>]+)", re.I)
_IG = {}


def _doc(s, url):
    r = s.get(url, timeout=30)
    return r.json().get("fields", {}) if r.ok else {}


def ig_name(v):
    """The bare account name in a handle or profile link (for the link only; the handle itself is never changed)."""
    v = str(v or "").strip()
    m = IG_URL.search(v)
    v = (m.group(1) if m else v).lstrip("@").rstrip(".")
    return v if re.fullmatch(r"[A-Za-z0-9._]{1,30}", v) and v.lower() not in {"p", "reel", "reels", "stories", "explore", "accounts", "tv", "share", "s"} else ""


def ig_link(v):
    n = ig_name(v)
    return f"https://www.instagram.com/{n}/" if n else ""


def ig_block(h):
    if not h:
        return ""
    return f"\n\nInstagram handle\n{h}" + (f"\n{ig_link(h)}" if ig_link(h) and "instagram.com/" not in h.lower() else "")


def insta_for(s, fs, f):
    """The DJ's Instagram handle for a booking, as the DJ entered it (never corrected, only a bare name gets an "@").
    Guests and supporters: from their mix submission (guests/{gid}.instagram). Residents: the Instagram link on their
    page (pages/{slug}.links.instagram), else the handle of their newest calendar booking (residents-instagram.json)."""
    k = f.get("guestKey") or ("r:" + (f.get("slug") or ""))
    if k in _IG:
        return _IG[k]
    h = ""
    try:
        if f.get("guestKey"):
            gid = guest_book(s, fs, f["guestKey"]).get("gid")
            h = (val(_doc(s, f"{fs}/guests/{gid}").get("instagram", {})) or "") if gid else ""
        elif f.get("slug"):
            links = _doc(s, f"{fs}/pages/{f['slug']}").get("links", {}).get("mapValue", {}).get("fields", {})
            h = ig_name(val(links.get("instagram", {})) or "")
            if not h:
                try:
                    h = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "residents-instagram.json"),
                                       encoding="utf-8")).get(f["slug"], "")
                except Exception:
                    h = ""
    except Exception as e:  # never let this stop the sync
        print("instagram handle lookup failed:", e)
    h = str(h or "").strip()
    if h and "/" not in h and not h.startswith("@"):
        h = "@" + h
    _IG[k] = h
    return h


def insta_links(s, fs, ev_url, events, ours, slots, now):
    """Upcoming calendar entries: our own bookings without a handle get handle + link (bookings made before
    13.12.2026); every other entry with a handle but no profile link (Koalendar) gets the link added below.
    Only the description is extended, title, date and time are never touched."""
    ourid = {e["id"]: sid for sid, e in ours.items()}
    n = 0
    for e in events:
        if e.get("status") == "cancelled" or e.get("start", {}).get("dateTime", "") < now.isoformat():
            continue
        desc = e.get("description", "") or ""
        if re.search(r"https?://(www\.)?instagram\.com/", desc, re.I):
            continue  # already has a clickable profile link
        m = IG_LINE.search(desc) or IG_HTML.search(desc)
        if m:
            if n >= 40 and e["id"] not in ourid:
                continue  # Koalendar entries: a few per run, the calendar API should not be flooded
            link = ig_link(re.sub(r"<[^>]+>", "", m.group(1)))
            add = link and ("\n" + link if m.re is IG_LINE else f'<br><a href="{link}">{link}</a>')
            new = desc[:m.end()] + add + desc[m.end():] if add else ""
        elif e["id"] in ourid and slots.get(ourid[e["id"]]):
            add = ig_block(insta_for(s, fs, slots[ourid[e["id"]]]))
            new = desc.rstrip() + add if add else ""
        else:
            continue
        if new:
            s.patch(f"{ev_url}/{e['id']}", json={"description": new}, timeout=30).raise_for_status(); n += 1
    return n


GUEST_LABEL = {"guest": "Guest slot", "supporter-low": "Supporters slot", "supporter-high": "Supporter slot"}
_GB = {}


def guest_book(s, fs, key):
    if key not in _GB:
        r = s.get(f"{fs}/guestBook/{key}", timeout=30)
        _GB[key] = {k: val(v) for k, v in r.json().get("fields", {}).items()} if r.ok else {}
    return _GB[key]


GUEST_EVENT = re.compile(r"Event\s*•\s*Guest slot", re.I)  # normal guest slots only, never supporter or resident ones
# the name before the e-mail may hold brackets itself, like DEKRO(IT)
GUEST_MAIL = re.compile(r"Guest\s*•[^\n]*\(([^()\s]+@[^)\s]+)\)")


def _utc(t):
    return dt.datetime.fromisoformat(t.replace("Z", "+00:00")) if t else None


def _before(a, b):
    """a was booked before b (ISO times; unknown counts as before)."""
    a, b = _utc(a), _utc(b)
    return not a or not b or a < b


def release_guest_slots(s, fs, slots, events, ev_url, gid, g, sup):
    """A supporter slot replaces the same person's earlier normal guest slot (Dragan 24.12.2026): the guest slot is deleted,
    the submission is broadcast in the supporter slot. Same person = same submission or same e-mail. Covers slots booked on
    the guest page and Koalendar bookings in the calendar. Returns the released hours [(date, hour)]."""
    mails = {(x or "").strip().lower() for x in (g.get("email"), guest_book(s, fs, sup["guestKey"]).get("email"))} - {""}
    today, out = dt.datetime.now(TZ).date().isoformat(), []
    for sid, f in list(slots.items()):
        if not f.get("guestKey") or f.get("kind") != "guest":
            continue
        gb = guest_book(s, fs, f["guestKey"])
        same_mail = (gb.get("email") or "").strip().lower() in mails
        if gb.get("gid") != gid and not (same_mail and _before(f.get("bookedAt"), sup.get("bookedAt"))):
            continue
        if s.delete(f"{fs}/slots/{sid}", timeout=30).status_code != 200:
            print("guest slot not released, next try in 5 minutes:", sid); continue
        del slots[sid]  # run() then removes its calendar event
        out.append((f["date"], int(f["hour"])))
        if gb.get("gid") and gb["gid"] != gid:
            _replaced(s, fs, gb["gid"], f["date"])
    for e in events:
        desc, start = e.get("description") or "", e.get("start", {}).get("dateTime")
        if not start or e.get("status") == "cancelled" or not GUEST_EVENT.search(desc) or e.get("extendedProperties", {}).get("private", {}).get("isrSlot"):
            continue
        a = dt.datetime.fromisoformat(start).astimezone(TZ)
        m = GUEST_MAIL.search(desc)
        mine = g.get("calId") == e["id"] or (m and m.group(1).strip().lower() in mails)
        if not mine or a <= dt.datetime.now(TZ) or not _before(e.get("created"), sup.get("bookedAt")):
            continue
        if s.delete(f"{ev_url}/{e['id']}", timeout=30).status_code not in (200, 204, 404, 410):
            print("guest event not released, next try in 5 minutes:", e["id"]); continue
        e["status"] = "cancelled"  # the hour is free again in this very run
        out.append((a.date().isoformat(), a.hour))
        for x in mails:
            for other in _guests_by_mail(s, fs, x):
                if other != gid:
                    _replaced(s, fs, other, a.date().isoformat())
    return sorted(out)


def _guests_by_mail(s, fs, mail):
    import paypal_donations as pp
    f = pp.FS(s, "x"); f.base = fs
    return [gid for gid, _ in f.query("guests", "email", mail)]


def _replaced(s, fs, gid, date):
    """Another guest entry of the same person whose guest slot is gone: no air date, reminder or poster for it any more."""
    import paypal_donations as pp
    f = pp.FS(s, "x"); f.base = fs
    g = f.get(f"guests/{gid}") or {}
    if g.get("status") == "booked" and g.get("airDate") == date and not (g.get("bookedKind") or "").startswith("supporter"):
        f.set(f"guests/{gid}", {"status": "replaced", "airDate": "", "airTime": "", "calId": ""})


def guest_slots(s, fs, slots, events, ev_url):
    """Hours booked on the guest page become the guest's air date on the admin page. A supporter slot replaces the
    same guest's earlier guest slot (that hour is freed again), and the booking confirmation says so."""
    import paypal_donations as pp
    by = {}
    for sid, f in slots.items():
        if f.get("guestKey"):
            gid = guest_book(s, fs, f["guestKey"]).get("gid")
            if gid:
                by.setdefault(gid, []).append((sid, f))
    n = 0
    # supporter bookings first: they may remove guest slots of the entries that follow
    for gid, lst in sorted(by.items(), key=lambda x: not any((f.get("kind") or "").startswith("supporter") for _, f in x[1])):
        lst = [x for x in lst if x[0] in slots]
        if not lst:
            continue
        sup = sorted(x for x in lst if (x[1].get("kind") or "").startswith("supporter"))
        sid, keep = (sup or sorted(lst))[0]
        r = s.get(f"{fs}/guests/{gid}", timeout=30)
        if not r.ok:
            continue
        g = {k: val(v) for k, v in r.json().get("fields", {}).items()}
        freed = release_guest_slots(s, fs, slots, events, ev_url, gid, g, keep) if sup else []
        date, hour = keep["date"], f"{int(keep['hour']):02d}:00"
        moved = (g.get("airDate"), g.get("airTime")) != (date, hour)
        if g.get("status") not in ("approved", "booked") or not (moved or freed):
            continue
        # sheetStatus "": the row in "3. Guest Submissions" gets the new air date too (archive_drive.py guests)
        fields = {"status": "booked", "airDate": date, "airTime": hour, "calId": keep.get("calId") or "", "bookedBy": "portal",
                  "bookedKind": keep.get("kind") or "guest", "sheetStatus": ""}
        s.patch(f"{fs}/guests/{gid}", params=[("updateMask.fieldPaths", k) for k in fields],
                json={"fields": {k: {"stringValue": v} for k, v in fields.items()}}, timeout=30).raise_for_status()
        n += 1
        if freed:
            print(f"guest slot released, replaced by a supporter slot: {len(freed)}")
            try:
                f = pp.FS(s, "x"); f.base = fs
                if g.get("bookKey") and f.get(f"guestBook/{g['bookKey']}"):
                    f.set(f"guestBook/{g['bookKey']}", {"slot": sid})  # the old booking link shows the supporter slot
                p = f.get(f"guestPromo/{gid}")
                if p and moved and p.get("status") in ("done", "exists"):  # caption already in the sheet with the old date: new row
                    f.set(f"guestPromo/{gid}", {"status": "new", "oldRow": str(p.get("sheetRow") or "")})
            except Exception as e:  # the slot itself is done, the confirmation still goes out
                print("guest slot follow-up failed:", e)
        if g.get("email"):
            try:
                booked_mail(s, fs, g, date, int(keep["hour"]), freed)
            except Exception as e:  # never let a mail problem stop the sync
                print("booking confirmation failed:", e)
    return n


SLOT_LABEL = {"guest": "Guest slot", "supporter-low": "Supporters slot", "supporter-high": "Supporter slot"}


def _when(date):
    day = dt.date.fromisoformat(date)
    return f"{day.strftime('%A')}, {day.day} {day.strftime('%B %Y')}"


def show_reminders(s, fs, now):
    """7 days (or less) before a show booked on the booking page: reminder with the push-message offer, once, from info@."""
    import paypal_donations as pp
    f = pp.FS(s, "x"); f.base = fs
    cfg, n, today = None, 0, now.date()
    for gid, g in f.query("guests", "status", "booked"):
        if g.get("bookedBy") != "portal" or g.get("reminderFor") == g.get("airDate") or not g.get("email") or not g.get("airDate"):
            continue
        days = (dt.date.fromisoformat(g["airDate"]) - today).days
        if not 0 < days <= 7:
            continue
        cfg = cfg if cfg is not None else (f.get("config/guestMail") or {})
        f.set(f"guests/{gid}", {"reminderFor": g["airDate"]})  # mark first: never two reminders
        hour = int(str(g.get("airTime") or "0")[:2])
        msg = pp.render("reminder", cfg=cfg, name=g.get("name"), title=g.get("title"), site=pp.SITE, date=_when(g["airDate"]),
                        time=f"{hour:02d}:00 – {(hour + 1) % 24:02d}:00", slot=SLOT_LABEL.get(g.get("bookedKind"), "Guest slot"), mc=mc_link(g), lang=pp.mail_lang(f, g["email"]))
        f.add("mail", {**pp.GUEST_FROM, "to": g["email"], "kind": "guest-reminder", "t": dt.datetime.now(dt.timezone.utc), "message": msg})
        n += 1
    return n


def mc_link(g):
    """The guest's own Mission Control, push tab (resident/guest.js): the link logs in / makes the guest login with their key."""
    import paypal_donations as pp
    key = g.get("supporterKey") or g.get("bookKey")
    return f"{pp.SITE}resident/?guest={key}#push" if key else f"{pp.SITE}resident/#push"


def booked_mail(s, fs, g, date, hour, freed=()):
    """Booking confirmation for guests / supporters (texts on the admin page, config/guestMail), from info@.
    freed: guest slots this supporter slot replaced, [(date, hour)]; the mail then says that they are cancelled."""
    import paypal_donations as pp
    f = pp.FS(s, "x"); f.base = fs
    cfg = f.get("config/guestMail") or {}
    msg = pp.render("booked", cfg=cfg, name=g.get("name"), title=g.get("title"), site=pp.SITE,
                    date=_when(date), time=f"{hour:02d}:00 – {(hour + 1) % 24:02d}:00", mc=mc_link(g),
                    replaced=" and ".join(f"{_when(d)}, {h:02d}:00 – {(h + 1) % 24:02d}:00" for d, h in freed), lang=pp.mail_lang(f, g["email"]))
    f.add("mail", {**pp.GUEST_FROM, "to": g["email"], "kind": "guest-booked", "t": dt.datetime.now(dt.timezone.utc), "message": msg})


def supporter_mails(s, fs, slots):
    """e-mail -> submissions (guests/{gid}) of everyone with a booked supporter slot from today on."""
    out = {}
    for f in slots.values():
        if f.get("guestKey") and (f.get("kind") or "").startswith("supporter"):
            gb = guest_book(s, fs, f["guestKey"])
            mail = (gb.get("email") or "").strip().lower()
            if mail and gb.get("gid"):
                out.setdefault(mail, set()).add(gb["gid"])
    return out


def book_guests(s, fs, events, now, slots):
    """Accepted guests who are still waiting for a booking. Whoever has booked a supporter slot with another submission is no
    longer one of them (Dragan 31.12.2026: they kept getting reminders): that entry becomes "replaced"."""
    q = {"structuredQuery": {"from": [{"collectionId": "guests"}], "where": {"fieldFilter": {
        "field": {"fieldPath": "status"}, "op": "EQUAL", "value": {"stringValue": "approved"}}}}}
    r = s.post(fs + ":runQuery", json=q, timeout=30)
    if not r.ok:
        return 0
    waiting, supporters = {}, supporter_mails(s, fs, slots)
    for row in r.json():
        d = row.get("document")
        if d:
            email = (val(d.get("fields", {}).get("email", {})) or "").strip().lower()
            if email in supporters and d["name"].rsplit("/", 1)[1] not in supporters[email]:
                s.patch(fs.split("/projects/")[0] + "/" + d["name"], params={"updateMask.fieldPaths": "status"},
                        json={"fields": {"status": {"stringValue": "replaced"}}}, timeout=30).raise_for_status()
                print("accepted guest has a supporter slot with another submission, no longer waiting")
                continue
            if email:
                waiting.setdefault(email, d["name"])
    if not waiting:
        return 0
    n = 0
    for e in events:  # ordered by start time: the guest's first upcoming booking counts
        g = re.search(r"Guest\s*•[^\n]*\(([^()\s]+@[^)\s]+)\)", e.get("description", ""))
        start = e.get("start", {}).get("dateTime")
        if not g or not start or e.get("status") == "cancelled":
            continue
        a = dt.datetime.fromisoformat(start).astimezone(TZ)
        if a < now:
            continue
        name = waiting.pop(g.group(1).strip().lower(), None)
        if not name:
            continue
        fields = {"status": "booked", "airDate": a.date().isoformat(), "airTime": f"{a.hour:02d}:00", "calId": e["id"], "bookedBy": "koalendar"}
        s.patch(fs.split("/projects/")[0] + "/" + name, params=[("updateMask.fieldPaths", k) for k in fields],
                json={"fields": {k: {"stringValue": v} for k, v in fields.items()}}, timeout=30).raise_for_status()
        n += 1
    return n


def main():
    # GitHub runs scheduled jobs only every few hours, so one job keeps syncing every 5 minutes for
    # LOOP_MINUTES and then starts the next job (see .github/workflows/calendar.yml)
    import time
    limit, t0, i = float(os.environ.get("LOOP_MINUTES", "0")) * 60, time.time(), 0
    # community chat posts in every resident's language within seconds, in its own thread (community_translate.py)
    import community_translate
    community_translate.watch(session)
    while True:
        try:  # new login every round (about 7 minutes): access tokens last an hour, the rounds got longer over time
            s, project = session()
            login_at = time.time()
        except Exception as e:
            if not i:
                raise
            print("login failed, trying again next round:", e)
        try:
            run(s, project, full=(i % 12 == 0))  # profile assignment once an hour is enough
        except Exception as e:
            print("sync failed:", e)
            if not limit:
                raise
        try:  # server-side booking limits for Mission Control: tier hours, slots per month, counts (booking_rules.py)
            import booking_rules
            print(booking_rules.run(s, project))
        except Exception as e:
            print("booking rules failed:", e)
        try:  # copy new show uploads into ISR's Google Drive and the uploads sheet (archive_drive.py)
            import archive_drive
            print(archive_drive.run(s, project))
        except Exception as e:
            print("drive archive failed:", e)
        try:  # aired shows to ISR's Mixcloud channel, show archive on resident pages (mixcloud_archive.py)
            import mixcloud_archive
            print(mixcloud_archive.run(s, project))
        except Exception as e:
            print("mixcloud archive failed:", e)
        try:  # covers of the coming resident shows for "Coming up" on the homepage (show_covers.py)
            import show_covers
            print(show_covers.run(s, project, _PUB.get("events")))
        except Exception as e:
            print("show covers failed:", e)
        try:  # profile changes from before 08.12.2026 still waiting in "edits" go live (pending_edits.py)
            import pending_edits
            print(pending_edits.run(s, project))
        except Exception as e:
            print("pending profile changes failed:", e)
        try:  # self sign-up: link new resident logins via Patreon, or ask ISR (access_requests.py)
            import access_requests
            print(access_requests.run(s, project))
        except Exception as e:
            print("access requests failed:", e)
        try:  # resident logins follow Patreon: create, lock, unlock (patreon_logins.py)
            import patreon_logins
            print(patreon_logins.run(s, project))
        except Exception as e:
            print("patreon logins failed:", e)
        try:  # 3 days after the acceptance: invitation to become a resident (resident_invites.py)
            import resident_invites
            print(resident_invites.run(s, project))
        except Exception as e:
            print("resident invites failed:", e)
        try:  # accepted guests without a booking: reminders on day 7 and 14, the link ends on day 21 (guest_reminders.py)
            import guest_reminders
            print(guest_reminders.run(s, project))
        except Exception as e:
            print("guest reminders failed:", e)
        try:  # agency pages: subscriptions, pages online, booking requests to the DJs (agency.py), before the show archive
            import agency
            print(agency.run(s, project))
        except Exception as e:
            print("agency failed:", type(e).__name__)
        try:  # show archive as PayPal subscription: plan, check subscriptions (paypal_archive.py)
            import paypal_archive
            print(paypal_archive.run(s, project))
        except Exception as e:
            print("paypal archive failed:", e)
        try:  # shop vouchers bought as a gift for a resident: check PayPal, add them to the wallet (gifts.py)
            import gifts
            print(gifts.run(s, project))
        except Exception as e:
            print("gifts failed:", type(e).__name__)
        try:  # push messages booked in Mission Control: check PayPal / prize ticket, mail ISR (paypal_push.py)
            import paypal_push
            print(paypal_push.run(s, project))
        except Exception as e:
            print("push messages failed:", e)
        try:  # mini shop in Mission Control: check payments with PayPal (merch_orders.py; the Mac mini prints)
            import merch_orders
            print(merch_orders.run(s, project))
        except Exception as e:
            print("merch orders failed:", type(e).__name__)
        try:  # prize wheel shop vouchers: refund the order by PayPal payout (shop_voucher.py)
            import shop_voucher
            print(shop_voucher.run(s, project))
        except Exception as e:
            print("shop vouchers failed:", e)
        try:  # PayPal donations of accepted guests → supporter booking link (paypal_donations.py)
            import paypal_donations
            print(paypal_donations.run(s, project))
        except Exception as e:
            print("paypal check failed:", e)
        try:  # residents' rotation tracks: take them out when the residency ends (track_plays.py)
            import track_plays
            print(track_plays.run(s, project))
        except Exception as e:
            print("rotation tracks failed:", e)
        try:  # push notifications for the residents' community chat (community_push.py)
            import community_push
            print(community_push.run(s, project))
        except Exception as e:
            print("community push failed:", e)
        try:  # app push to a resident whose photo ISR marked "no" in the admin tab Fotos (resident_push.py)
            import resident_push
            out = resident_push.photos(s, project)
            if "0 new" not in out:
                print(out)
        except Exception as e:
            print("photo push failed:", e)
        try:  # blocked chat messages ISR wants cleared up on Instagram -> Google Sheet (community_followup.py)
            import community_followup
            out = community_followup.run(s, project)
            if "nothing to do" not in out:
                print(out)
        except Exception as e:
            print("chat follow-up failed:", e)
        try:  # listener report per show from the minute-by-minute Radio King live list (listener_reports.py)
            import listener_reports
            print(listener_reports.run(s, project))
        except Exception as e:
            print("listener reports failed:", e)
        i += 1
        if time.time() - t0 + 300 > limit:
            break
        # between two syncs: once a minute, note when a resident's rotation track is on air (shown in "Your Tracks")
        for _ in range(5):
            time.sleep(60)
            if time.time() - login_at > 45 * 60:  # a long round can outlast the token: the minute jobs got 401 (26.12.2026)
                try:
                    s, project = session()
                    login_at = time.time()
                except Exception as e:
                    print("login refresh failed:", e)
            try:
                import track_plays
                out = track_plays.poll(s, project)
                if "nothing new" not in out and "none in rotation" not in out:
                    print(out)
            except Exception as e:
                print("track plays failed:", e)
            try:  # shows ticked for Mixcloud/SoundCloud: note when they are on air (show_aired.py)
                import show_aired
                out = show_aired.poll(s, project)
                if "nothing new" not in out:
                    print(out)
            except Exception as e:
                print("show aired check failed:", e)
            try:  # self sign-up: confirmation links go out within a minute (access_requests.py)
                import access_requests
                out = access_requests.run(s, project)
                if "nothing new" not in out:
                    print(out)
            except Exception as e:
                print("access requests failed:", e)
            try:  # "Set your password" links from ISR's address (password_links.py)
                import password_links
                out = password_links.run(s, project)
                if "nothing new" not in out:
                    print(out)
            except Exception as e:
                print("password links failed:", e)
            try:  # community chat notifications go out within a minute (community_push.py)
                import community_push
                out = community_push.run(s, project)
                if "nothing new" not in out:
                    print(out)
            except Exception as e:
                print("community push failed:", e)
            try:  # messages residents write to ISR -> Google Sheet, Claude's answers -> chat (community_inbox.py)
                import community_inbox
                out = community_inbox.run(s, project)
                if "nothing new" not in out:
                    print(out)
            except Exception as e:
                print("messages to ISR failed:", e)
            try:  # Resident Chat and Collab Chat of the last days -> Google Sheet, for Claude to read (community_channels_sheet.py)
                import community_channels_sheet
                out = community_channels_sheet.run(s, project)
                if "nothing new" not in out:
                    print(out)
            except Exception as e:
                print("chat for Claude failed:", e)
            try:  # "Delete my account" requests from Mission Control -> mail to ISR (account_delete.py)
                import account_delete
                out = account_delete.run(s, project)
                if "nothing new" not in out:
                    print(out)
            except Exception as e:
                print("account delete failed:", e)
            try:  # paid push messages of the DJs also to the new ISR app at the show start (app_show_push.py)
                import app_show_push
                out = app_show_push.run(s, project)
                if "nothing new" not in out:
                    print(out)
            except Exception as e:
                print("app show push failed:", e)
            try:  # announcements also by email / Instagram when ISR chose so (community_announce.py)
                import community_announce
                out = community_announce.run(s, project)
                if "nothing new" not in out:
                    print(out)
            except Exception as e:
                print("announcements out failed:", e)


if __name__ == "__main__":
    main()
