"""Mission Control guest logins for guests who booked their slot in Koalendar (old system, before 17.12.2026).

Guests accepted in the old system booked their guest or Supporter slot in Koalendar; their acceptance mail had no Mission
Control link, and many of them have no document in "guests" at all (accepted before the admin page existed). Since the old
"Guest Promotion" form closed (19.12.2026), Mission Control is the only place to send caption and portrait for the Instagram
post (resident/guest.js, "Your Instagram post"), so every such guest needs a guest login.

For every upcoming calendar event of a Koalendar guest booking ("Event • Guest slot / Supporters slot / Supporter slot",
"Guest • <name> (<e-mail>)"; bookings from the guest page carry isrSlot and have keys already):
- a guest with this e-mail in "guests" that already has a key: nothing to do, its link is listed;
- a guest without a key: gets one (guestBook, status "booked" with the calendar hour), and the air date if it has none;
- no guest at all: gets a document guests/kg-<event id> (status "booked", air date = the calendar hour, DJ name and
  Instagram from the Koalendar answers, nothing else) and a key.
The calendar stays as it is (it is the law for dates). Nothing is mailed: the script lists every guest with the personal
link /resident/?guest=<key> (opens the guest's own Mission Control). Safe to run again. DRY=1 only reports."""
import datetime as dt, os, re, secrets, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import requests
import sync_calendar as sc
from paypal_donations import FS, SITE

KIND = {"guest slot": "guest", "supporters slot": "supporter-low", "supporter slot": "supporter-high"}
EV = re.compile(r"Event\s*•\s*(Guest slot|Supporters slot|Supporter slot)", re.I)
GUEST = re.compile(r"Guest\s*•\s*([^(\n]*)\(([^)\s]+@[^)\s]+)\)")


def answer(desc, label):
    """The answer under a Koalendar question ("DJ Name\nKolmus")."""
    m = re.search(re.escape(label) + r"[^\n]*\n([^\n]+)", desc, re.I)
    return m.group(1).strip() if m else ""


def handle(x):
    x = re.sub(r"^https?://(www\.)?instagram\.com/", "", (x or "").strip(), flags=re.I)
    x = re.sub(r"[/?].*$", "", x).lstrip("@")
    return "@" + x if re.fullmatch(r"[\w.]{1,30}", x or "") else ""


def main():
    dry = bool(os.environ.get("DRY"))
    s, project = sc.session()
    fs = FS(s, project)
    ev_url = f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(sc.CAL)}/events"
    now = dt.datetime.now(sc.TZ)
    evs, token = [], None
    while True:
        r = s.get(ev_url, params={"timeMin": now.isoformat(), "timeMax": (now + dt.timedelta(weeks=sc.AHEAD_WEEKS)).isoformat(),
                                  "singleEvents": "true", "orderBy": "startTime", "maxResults": 2500,
                                  **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json(); evs += j.get("items", []); token = j.get("nextPageToken")
        if not token:
            break
    seen, out = set(), []
    for e in evs:
        desc = (e.get("description") or "").replace("&amp;", "&")
        start = e.get("start", {}).get("dateTime")
        if e.get("status") == "cancelled" or not start or e.get("extendedProperties", {}).get("private", {}).get("isrSlot"):
            continue
        k, g = EV.search(desc), GUEST.search(desc)
        if not k or not g:
            continue
        email = g.group(2).strip().lower()
        if email in seen:  # the guest's first upcoming booking counts
            continue
        seen.add(email)
        kind = KIND[k.group(1).lower()]
        a = dt.datetime.fromisoformat(start).astimezone(sc.TZ)
        day, hm, slot = a.date().isoformat(), f"{a.hour:02d}:00", f"{a.date().isoformat()}_{a.hour:02d}"
        name = answer(desc, "DJ Name") or (e.get("summary") or "").strip() or g.group(1).strip()
        insta = handle(answer(desc, "Instagram"))
        docs = [x for x in fs.query("guests", "email", email) if x[1].get("status") != "declined"]
        if not docs and fs.query("guests", "email", email):
            out.append((day, hm, name, email, "", "abgelehnt im Admin, nichts gemacht")); continue
        if docs:
            gid, gd = sorted(docs, key=lambda x: (x[1].get("airDate") != day, not (x[1].get("supporterKey") or x[1].get("bookKey"))))[0]
            key = gd.get("supporterKey") or gd.get("bookKey")
            if key:
                out.append((day, hm, gd.get("name") or name, email, key, "hatte schon einen Login-Link")); continue
            what = "Gast vorhanden, Login-Link neu"
        else:
            gid, gd, what = "kg-" + re.sub(r"[^\w-]", "", e["id"])[:60], {}, "neu angelegt (alte Koalendar-Buchung)"
        key = secrets.token_urlsafe(18)
        out.append((day, hm, gd.get("name") or name, email, key, what))
        if dry:
            continue
        if not gd:
            fs.set(f"guests/{gid}", {"name": name, "email": email, "realName": g.group(1).strip(), "instagram": insta, "title": "",
                                     "caption": "", "path": "", "photoPath": "", "photoLink": "", "koalendar": True,
                                     "status": "booked", "airDate": day, "airTime": hm, "calId": e["id"], "bookedBy": "koalendar",
                                     "bookedKind": kind, "t": now}, merge=False)
        else:
            upd = {"supporterKey" if kind.startswith("supporter") else "bookKey": key}
            if not gd.get("airDate"):
                upd.update(status="booked", airDate=day, airTime=hm, calId=e["id"], bookedBy="koalendar", bookedKind=kind)
            fs.set(f"guests/{gid}", upd)
        fs.set(f"guestBook/{key}", {"gid": gid, "name": gd.get("name") or name, "title": gd.get("title") or "", "email": email,
                                    "kind": kind, "status": "booked", "slot": slot, "bookedAt": now, "t": now, "source": "koalendar"}, merge=False)
    print(f"{'DRY RUN, nothing written. ' if dry else ''}{len(out)} Koalendar-Gäste mit kommender Show:")
    for day, hm, name, email, key, what in out:
        print(f"{day} {hm} | {name} | {email} | {what} | {SITE}resident/?guest={key}" if key else f"{day} {hm} | {name} | {email} | {what}")


if __name__ == "__main__":
    main()
