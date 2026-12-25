"""Send one Resident DJ the "Patreon payment declined" notice (portal/notice-mail.js) from ISR's resident address.
Started by hand: Actions → "Resident notice" → slug + deadline. The address comes from the DJ's bookings in the
broadcasting calendar (the Koalendar booking puts "Name (email)" in the event). Nothing personal is logged:
the log only says whether a mail was queued and how many slots it lists."""
import datetime as dt, json, os, re, sys
from zoneinfo import ZoneInfo
sys.path.insert(0, os.path.dirname(__file__))
from build_dj_calendars import session, CAL
from paypal_donations import FS, render, mail_lang, SITE
import requests
import sync_patreon

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TZ = ZoneInfo("Europe/Madrid")
EMAIL = re.compile(r"\(([^()\s]+@[^()\s]+)\)")


def slot_text(iso):
    d = dt.datetime.fromisoformat(iso).astimezone(TZ)
    h = d.strftime("%I").lstrip("0") + (" AM" if d.hour < 12 else " PM")
    return f"{d:%A, %B} {d.day}, {h}"


def first_name(res, to):
    """The DJ's first name from their Patreon membership (same email, or the DJ name in the Patreon name); else the DJ name."""
    tok = os.environ.get("PATREON_TOKEN")
    if tok:
        key = sync_patreon.nkey(res["name"])
        for m in sync_patreon.members(tok):
            names = [n for n in m["names"] if n]
            if m["email"] == to or any(key and key in sync_patreon.nkey(n) for n in names):
                for n in names:
                    w = re.sub(r"\(.*?\)", "", n).split()
                    if w and sync_patreon.nkey(w[0]) not in ("", key) and not w[0].lower().startswith("dj"):
                        return w[0]
    return res["name"]


def main():
    slug, deadline = os.environ.get("SLUG", "").strip(), os.environ.get("DEADLINE", "").strip()
    if not slug or not deadline:
        sys.exit("SLUG and DEADLINE are needed")
    res = next((r for r in json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8")) if r["slug"] == slug), None)
    if not res:
        sys.exit("no resident with that slug")
    up = json.load(open(os.path.join(ROOT, "upcoming.json"), encoding="utf-8")).get(slug, [])
    if not up:
        sys.exit("this resident has no upcoming slots, nothing to send")
    s, project = session()
    now = dt.datetime.now(dt.timezone.utc)
    url = f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(CAL)}/events"
    r = s.get(url, params={"q": res["name"], "timeMin": (now - dt.timedelta(days=400)).isoformat(), "singleEvents": "true",
                           "orderBy": "startTime", "maxResults": 250}, timeout=30); r.raise_for_status()
    emails = [m.group(1).lower() for e in r.json().get("items", [])
              if res["name"].lower() in (e.get("summary") or "").lower() for m in [EMAIL.search(e.get("description") or "")] if m]
    if not emails:
        sys.exit("no email found in this resident's bookings")
    to = emails[-1]  # the most recent booking
    fs = FS(s, project)
    msg = render("declined", lang=mail_lang(fs, to), name=first_name(res, to), slots=[slot_text(x["start"]) for x in up], deadline=deadline, site=SITE, missed=int(os.environ.get("MISSED") or 1))
    fs.add("mail", {"to": to, "kind": "declined-notice", "t": now, "message": msg})
    print(f"queued declined notice for {slug}: {len(up)} slots, deadline {deadline}")


if __name__ == "__main__":
    main()
