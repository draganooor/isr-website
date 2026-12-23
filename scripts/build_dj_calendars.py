"""Upcoming shows per resident, for the resident pages and for listeners' calendars.
Run hourly by GitHub Actions (.github/workflows/dj-calendars.yml); commits only when something changed.

Writes
- upcoming.json: { "<slug>": [ { "start": ISO, "end": ISO, "fixed": true|false }, … ] } for the next 26 weeks.
  "fixed" = the cancel deadline (Sunday midnight, Ibiza time, before the show's week) has passed.
- residents-instagram.json: { "<slug>": "<handle>" } for the Instagram button on the resident pages. The handle comes
  from the DJ's own entry in their newest calendar booking ("Instagram handle" / "Link to your Instagram account"),
  taken as written (only "@" and the link around it are removed); entries that aren't a valid handle are skipped.
  The whole calendar history is read (until 16.12.2026 only one year back, so 18 residents whose last booking with a
  handle was older lost their button). A handle found once is kept, even when no booking carries it any more.
  Residents whose bookings never carry a handle (fixed slots entered by hand) get it from residents-instagram-manual.json
  ({ "<slug>": "<handle>" }, looked up in Patreon / Mission Control / Instagram DMs); a calendar entry wins over it.
  Residents without a page (Mission Control login only, access/{uid}) get theirs too (20.12.2026): from their bookings
  (resident area, their login email in an old Koalendar guest booking, or exactly their name), else, if they were a guest DJ before, from their mix submission.
- cal/<slug>.ics: a calendar listeners can subscribe to. Calendar apps re-read it every few hours,
  so new bookings appear and cancelled shows disappear on their own. Shows that are not fixed yet are marked
  "tentative".

Shows come from the station's Google Calendar (bookings from the resident area, Koalendar, manual entries),
matched to residents like the website does it. Only the DJ name and the time are published, never descriptions
or e-mail addresses. Needs the repository secret GCP_SA_KEY (the service account of the calendar sync)."""
import datetime as dt, json, os, re, sys
from zoneinfo import ZoneInfo
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from notify_followers import matcher, val, nkey, ALIAS  # same name matching as the website and the push messages

TZ = ZoneInfo("Europe/Madrid")
CAL = os.environ.get("CALENDAR_ID", "ibizastardustradio@gmail.com")
SITE = os.environ.get("SITE_URL") or "https://ibizastardustradio.com/"
WEEKS = 26
HISTORY_FROM = "2018-01-01T00:00:00Z"  # the calendar's first bookings: read everything for the Instagram handles
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def session():
    raw = os.environ.get("GCP_SA_KEY", "").strip()
    if not raw:
        print("GCP_SA_KEY secret is not set; skipping"); sys.exit(0)
    info = json.loads(raw)
    creds = service_account.Credentials.from_service_account_info(info, scopes=[
        "https://www.googleapis.com/auth/calendar.readonly", "https://www.googleapis.com/auth/datastore"])
    creds.refresh(Request())
    s = requests.Session(); s.headers["Authorization"] = "Bearer " + creds.token
    return s, info["project_id"]


def lock_time(start):
    """Monday 00:00 (Ibiza) of the show's week: from then on the show can't be cancelled any more."""
    d = start.astimezone(TZ).date()
    return dt.datetime.combine(d - dt.timedelta(days=d.weekday()), dt.time(0), TZ)


def ics_text(s):
    return s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def fold(line):
    out, b = [], line.encode("utf-8")
    while len(b) > 74:
        cut = 74
        while (b[cut] & 0xC0) == 0x80:  # don't split a UTF-8 character
            cut -= 1
        out.append(b[:cut].decode()); b = b" " + b[cut:]
    out.append(b.decode())
    return "\r\n".join(out)


def utc(t):
    return t.astimezone(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def ics(res, shows, feed=True):
    name, url = res["name"], f"{SITE}#dj-{res['slug']}"
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Ibiza Stardust Radio//DJ shows//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"]
    if feed:
        lines += [f"X-WR-CALNAME:{ics_text(name)} · Ibiza Stardust Radio",
                  f"X-WR-CALDESC:{ics_text('Upcoming shows of ' + name + ' on Ibiza Stardust Radio')}",
                  "X-PUBLISHED-TTL:PT3H", "REFRESH-INTERVAL;VALUE=DURATION:PT3H"]
    for x in shows:
        a, b = dt.datetime.fromisoformat(x["start"]), dt.datetime.fromisoformat(x["end"])
        lines += ["BEGIN:VEVENT", f"UID:{res['slug']}-{a:%Y%m%dT%H%M}@ibizastardustradio",
                  # fixed stamp so the file only changes when the shows change
                  f"DTSTAMP:{utc(a - dt.timedelta(days=60))}", f"DTSTART:{utc(a)}", f"DTEND:{utc(b)}",
                  f"SUMMARY:{ics_text(name + ' on Ibiza Stardust Radio')}",
                  f"DESCRIPTION:{ics_text('Listen live: ' + SITE + ('' if x['fixed'] else chr(10) + 'Planned. The show is confirmed on the Monday of its week.'))}",
                  f"URL:{url}", f"LOCATION:{SITE}", f"STATUS:{'CONFIRMED' if x['fixed'] else 'TENTATIVE'}",
                  "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT15M", f"DESCRIPTION:{ics_text(name + ' starts in 15 minutes')}", "END:VALARM",
                  "END:VEVENT"]
    lines.append("END:VCALENDAR")
    return "\r\n".join(fold(l) for l in lines) + "\r\n"


IG_LINE = re.compile(r"^(?:Instagram handle|Link to your Instagram account[^\n]*)\s*\n\s*(\S[^\n]*)", re.I | re.M)
MAIL_IN = re.compile(r"\(([^()\s<>]+@[^()\s<>]+\.[A-Za-z]{2,})\)")
GUEST_NAME = re.compile(r"^Guest\s*•\s*([^()\n]+?)\s*\(", re.M)


def mail_norm(m):
    """Same mailbox: lower case; Gmail ignores dots and +labels, and googlemail.com = gmail.com."""
    m = m.strip().lower()
    u, _, d = m.partition("@")
    if d in ("gmail.com", "googlemail.com"):
        return u.split("+")[0].replace(".", "") + "@gmail.com"
    return m


IG_OK = re.compile(r"^[A-Za-z0-9._]{1,30}$")
IG_NOT = {"p", "reel", "reels", "stories", "explore", "accounts", "tv", "share", "s"}


def ig_handle(desc):
    """The Instagram handle a DJ entered in a booking, exactly as written; None if it isn't one."""
    # old Koalendar entries are HTML ("<br>" between the lines, "<p><br></p>" after the handle)
    desc = re.sub(r"<br\s*/?>", "\n", desc or "", flags=re.I)
    desc = re.sub(r"<[^>]+>", "", desc).replace("&amp;", "&")
    m = IG_LINE.search(desc)
    if not m:
        return None
    v = m.group(1).strip()
    u = re.search(r"instagram\.com/([^/?#\s]+)", v, re.I)
    if u:
        v = u.group(1)
    elif "/" in v or " " in v:
        return None
    v = v.lstrip("@").rstrip(".")
    return v if IG_OK.match(v) and v.lower() not in IG_NOT else None


def main():
    s, project = session()
    fs = os.environ.get("FS_BASE", "https://firestore.googleapis.com/v1") + f"/projects/{project}/databases/(default)/documents"
    ev_url = os.environ.get("CAL_BASE", "https://www.googleapis.com/calendar/v3") + f"/calendars/{requests.utils.quote(CAL)}/events"
    now = dt.datetime.now(TZ)

    residents = [r for r in json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8")) if r.get("slug") and r.get("name")]
    r = s.get(fs + "/public/residents", timeout=30)
    if r.ok:
        known = {x["slug"] for x in residents}
        over = json.loads(val(r.json().get("fields", {}).get("data", {"stringValue": "{}"})) or "{}")
        residents += [{"slug": k, "name": o["name"]} for k, o in over.items() if k not in known and o.get("name")]
    find, by = matcher(residents)
    # residents without a page (new on Patreon, Mission Control login only): they are in the community's resident list
    # too, so they need their Instagram handle as well (Dragan 20.12.2026). Matched only exactly (their booking in the
    # resident area, or a calendar entry with exactly their name), never by prefix, and they get no show list here.
    extra, extra_key, extra_gid, extra_mail = {}, {}, {}, {}
    token = None
    while True:
        r = s.get(f"{fs}/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30)
        if not r.ok:
            print("access list failed:", r.status_code); break
        j = r.json()
        for d in j.get("documents", []):
            f = d.get("fields", {})
            slug, name = val(f.get("slug", {})), val(f.get("name", {}))
            if val(f.get("role", {})) == "guest" or not slug or slug in by:
                continue
            extra[slug] = {"slug": slug, "name": name or slug}
            for k in (nkey(name or ""), nkey(slug)):
                if len(k) >= 6:  # not by a bare first name ("Chris", "Felix"): that could be another DJ's booking
                    extra_key.setdefault(k, slug)
            mail = (val(f.get("email", {})) or "").strip().lower()
            if mail:
                extra_mail.setdefault(mail_norm(mail), slug)
            g = val(f.get("wasGuest", {}))
            if isinstance(g, str) and g:
                extra_gid[slug] = g
        token = j.get("nextPageToken")
        if not token:
            break

    items, token = [], None
    while True:
        # the whole history as well: older bookings still carry the DJ's Instagram handle
        r = s.get(ev_url, params={"timeMin": HISTORY_FROM, "timeMax": (now + dt.timedelta(weeks=WEEKS)).isoformat(), "singleEvents": "true",
                                  "orderBy": "startTime", "maxResults": 2500, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json(); items += j.get("items", []); token = j.get("nextPageToken")
        if not token:
            break

    up, slot_slug, ig = {}, {}, {}
    for e in items:
        if e.get("status") == "cancelled" or e.get("transparency") == "transparent" or "dateTime" not in e.get("start", {}):
            continue
        a = dt.datetime.fromisoformat(e["start"]["dateTime"]).astimezone(TZ)
        b = dt.datetime.fromisoformat(e.get("end", {}).get("dateTime", (a + dt.timedelta(hours=1)).isoformat())).astimezone(TZ)
        sid = e.get("extendedProperties", {}).get("private", {}).get("isrSlot")
        res = None
        if sid:  # booked in the resident area: the booking says which resident it is
            if sid not in slot_slug:
                d = s.get(f"{fs}/slots/{requests.utils.quote(sid, safe='')}", timeout=30)
                slot_slug[sid] = val(d.json().get("fields", {}).get("slug", {})) if d.ok else None
            res = by.get(slot_slug[sid] or "")
        summ = " ".join(str(e.get("summary", "")).split())
        if not res:
            r0 = None if sid else find(summ)
            r0_exact = r0 and nkey(summ) in (nkey(r0["name"]), nkey(r0["slug"]))
            # Koalendar entries name the booker's email ("Guest • Name (email)"): every resident booked as a guest before
            # (Dragan 20.12.2026), so their login email finds their old guest bookings with the handle
            # Some booked as guests with another address (bdews27@gmail.com vs @googlemail.com) or another email entirely:
            # then the booker's full name ("Guest • Ben dews (…)") = their name at ISR, never a bare first name.
            desc = e.get("description") or ""
            em = MAIL_IN.search(desc)
            gn = GUEST_NAME.search(desc)
            gk = nkey(gn.group(1)) if gn else ""
            x = (extra.get(slot_slug.get(sid) or "") if sid
                 else extra.get(extra_mail.get(mail_norm(em.group(1)), "")) if em and mail_norm(em.group(1)) in extra_mail
                 else extra.get(extra_key[gk]) if gn and " " in gn.group(1).strip() and gk in extra_key
                 else None if r0_exact else extra.get(extra_key.get(nkey(summ), "")))
            if x:  # a resident without a page: only their handle is taken from the booking
                h = ig_handle(e.get("description"))
                if h and e.get("created", "") >= ig.get(x["slug"], ("",))[0]:
                    ig[x["slug"]] = (e.get("created", ""), h)
                continue
        res = res or find(summ)
        # the handle only from bookings that name the resident exactly: a prefix match ("Dj Spacemonk" -> SpaceMonkey)
        # is good enough for the show list, but would put another DJ's Instagram on the page
        k = nkey(summ)
        exact = res and (sid or k in (nkey(res["name"]), nkey(res["slug"])) or ALIAS.get(k) == res["slug"])
        h = exact and ig_handle(e.get("description"))
        if h and e.get("created", "") >= ig.get(res["slug"], ("",))[0]:  # the newest booking wins
            ig[res["slug"]] = (e.get("created", ""), h)
        if res and b > now:
            up.setdefault(res["slug"], []).append({"start": a.isoformat(), "end": b.isoformat(), "fixed": now >= lock_time(a)})

    for lst in up.values():
        lst.sort(key=lambda x: x["start"])
        seen, out = set(), []
        for x in lst:  # the same show entered twice
            if x["start"] not in seen:
                seen.add(x["start"]); out.append(x)
        lst[:] = out

    # one small calendar file per show for "Add to calendar → Apple Calendar": Safari opens it straight in the
    # calendar ("Add event"); GitHub Pages serves .ics as text/calendar. Files of past or cancelled shows are removed.
    show_dir = os.path.join(ROOT, "cal", "show"); os.makedirs(show_dir, exist_ok=True)
    keep = set()
    for slug, lst in up.items():
        for x in lst:
            fn = f"{slug}-{utc(dt.datetime.fromisoformat(x['start']))[:13]}.ics"
            x["ics"] = "cal/show/" + fn; keep.add(fn)
            with open(os.path.join(show_dir, fn), "w", encoding="utf-8", newline="") as f:
                f.write(ics(by[slug], [x], feed=False))
    for fn in os.listdir(show_dir):
        if fn not in keep:
            os.remove(os.path.join(show_dir, fn))

    handles = {}
    for name in ("residents-instagram.json", "residents-instagram-manual.json"):  # what was found before, then the hand-made list
        try:
            handles.update({k: v for k, v in json.load(open(os.path.join(ROOT, name), encoding="utf-8")).items() if (k in by or k in extra) and v})
        except (OSError, ValueError):
            pass
    # a resident without a page who came to us as a guest DJ: the handle from their mix submission, as they entered it
    for slug, gid in extra_gid.items():
        if slug in handles or slug in ig:
            continue
        d = s.get(f"{fs}/guests/{requests.utils.quote(gid, safe='')}", timeout=30)
        h = ig_handle("Instagram handle\n" + str(val(d.json().get("fields", {}).get("instagram", {})) or "")) if d.ok else None
        if h:
            handles[slug] = h
    handles.update({k: v[1] for k, v in ig.items()})  # the newest calendar booking wins
    json.dump(dict(sorted(handles.items())), open(os.path.join(ROOT, "residents-instagram.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(dict(sorted(up.items())), open(os.path.join(ROOT, "upcoming.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    cal = os.path.join(ROOT, "cal"); os.makedirs(cal, exist_ok=True)
    # every resident gets a calendar file, so a subscription keeps working while there's nothing booked
    for res in residents:
        with open(os.path.join(cal, res["slug"] + ".ics"), "w", encoding="utf-8", newline="") as f:
            f.write(ics(res, up.get(res["slug"], [])))
    print(f"residents with upcoming shows: {len(up)}, shows: {sum(len(v) for v in up.values())}, Instagram handles: {len(handles)} ({len(ig)} from bookings)")


if __name__ == "__main__":
    main()
