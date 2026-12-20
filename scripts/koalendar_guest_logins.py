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
OUT = os.environ.get("OUT", "/tmp/guest-links.txt")
_out = []


def say(line):
    _out.append(line)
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


def change(s, fs, pairs, dry):
    """A guest can't use the e-mail of the booking any more (Morea, 20.12.2026): the guest entry and its keys move to the new
    address, so the same link works with it. Only entries this script made (kg-…) and only while no login exists yet."""
    for old, new in pairs:
        for gid, g in fs.query("guests", "email", old):
            if not gid.startswith("kg-"):
                say(f"{old}: {gid} is not from this script, left as it is"); continue
            if fs.query("access", "gid", gid):
                say(f"{old}: {gid} already has a login, NOT changed (needs the login's e-mail changed)"); continue
            keys = [k for k, _ in fs.query("guestBook", "gid", gid)]
            say(f"{old} -> {new}: {gid} ({g.get('name')}), {len(keys)} key(s): " + ", ".join(f"{SITE}resident/?guest={k}" for k in keys))
            if dry:
                continue
            fs.set(f"guests/{gid}", {"email": new, "emailBefore": old})
            for k in keys:
                fs.set(f"guestBook/{k}", {"email": new})


def remove(s, fs, emails, dry):
    """Takes back what this script made for guests who turned out to be residents (Dragan 20.12.2026: no second login
    next to a resident login): their guests/kg-… document and its keys. Only documents this script made (id kg-…)."""
    for email in emails:
        for gid, g in fs.query("guests", "email", email):
            if not gid.startswith("kg-"):
                say(f"{email}: {gid} is not from this script, left as it is"); continue
            keys = [k for k, _ in fs.query("guestBook", "gid", gid)]
            used = [u for u, a in fs.query("access", "gid", gid)]
            say(f"{email}: remove {gid} ({g.get('name')}), {len(keys)} key(s){', LOGIN ALREADY MADE: ' + str(len(used)) if used else ''}")
            if dry:
                continue
            for k in keys:
                s.delete(f"{fs.base}/guestBook/{k}", timeout=30).raise_for_status()
            for u in used:
                s.delete(f"{fs.base}/access/{u}", timeout=30).raise_for_status()
            s.delete(f"{fs.base}/guests/{gid}", timeout=30).raise_for_status()


def portal(s, fs):
    """Guests who booked on the ISR guest page before guest Mission Control existed: their booking key is already their
    Mission Control link (/resident/?guest=<key>). Lists every upcoming guest-page booking with that link (read only)."""
    today = dt.datetime.now(sc.TZ).date().isoformat()
    q = {"structuredQuery": {"from": [{"collectionId": "slots"}], "where": {"fieldFilter": {
        "field": {"fieldPath": "date"}, "op": "GREATER_THAN_OR_EQUAL", "value": {"stringValue": today}}}}}
    r = s.post(fs.base + ":runQuery", json=q, timeout=30); r.raise_for_status()
    rows = []
    for x in r.json():
        d = x.get("document")
        f = {k: list(v.values())[0] for k, v in (d or {}).get("fields", {}).items()}
        if not d or not f.get("guestKey"):
            continue
        k = f["guestKey"]; b = fs.get(f"guestBook/{k}") or {}
        gid = b.get("gid") or ""; g = (fs.get(f"guests/{gid}") or {}) if gid else {}
        login = "Login vorhanden" if gid and fs.query("access", "gid", gid) else "kein Login"
        promo = (fs.get(f"guestPromo/{gid}") or {}).get("status", "") if gid else ""
        rows.append((f["date"], f"{int(f['hour']):02d}:00", f.get("name") or b.get("name"), b.get("email") or "", f.get("kind"), login,
                     f"Sendetermin {g.get('airDate')} {g.get('airTime')}" if g.get("airDate") else "OHNE Sendetermin im Gast-Eintrag" if gid else "KEIN Gast-Eintrag",
                     f"Promo {promo}" if promo else "keine Promo", f"{SITE}resident/?guest={k}"))
    for row in sorted(rows):
        say(" | ".join(str(x) for x in row))
    print(f"portal: {len(rows)} upcoming guest-page bookings")


def main():
    dry = bool(os.environ.get("DRY"))
    s, project = sc.session()
    fs = FS(s, project)
    try:
        _main(s, fs, dry)
    finally:
        open(OUT, "w").write("\n".join(_out) + "\n")


def _main(s, fs, dry):
    if os.environ.get("PORTAL"):
        return portal(s, fs)
    rm = [x.strip().lower() for x in os.environ.get("REMOVE", "").split(",") if x.strip()]
    if rm:
        return remove(s, fs, rm, dry)
    ch = [tuple(x.strip().lower() for x in p.split("=", 1)) for p in os.environ.get("CHANGE", "").split(",") if "=" in p]
    if ch:
        return change(s, fs, ch, dry)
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
    print(f"{'DRY RUN, nothing written. ' if dry else ''}{len(out)} Koalendar-Gäste mit kommender Show (Liste verschlüsselt)")
    for day, hm, name, email, key, what in out:
        say(f"{day} {hm} | {name} | {email} | {what} | {SITE}resident/?guest={key}" if key else f"{day} {hm} | {name} | {email} | {what}")


if __name__ == "__main__":
    main()
