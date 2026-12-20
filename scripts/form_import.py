"""Brings what residents sent with ISR's old Google Form "Resident Upload" into Mission Control (Dragan 19.12.2026: the
forms are closed now, and everything that still lies ahead has to show up under "Your Shows"), and refreshes the
calendar bookings (calbook) so every future slot shows up under "Your booked slots", up to a year ahead.

Shows: each row of the sheet "4. Resident Upload" whose broadcasting day is today or later (at most ~13 months ahead;
farther dates are typos like 3033) and that the form wrote (rows Mission Control wrote itself have a caption or status in
L/M and already are shows) becomes shows/form-<row> with status "form" ("Received"), title, day and time exactly as the
DJ typed them. The resident is found by (1) the e-mail of the form = their login's e-mail, (2) whoever has that slot
(Mission Control booking or calendar booking at that day and hour), (3) the DJ name = their login's name or page name,
only if it fits one login. The photo the DJ sent with the form (column H) is kept as cover. Nothing is ever uploaded or
changed: archive_drive.py copies only uploads with status "new" (for "form" shows it only adds the Instagram promotion row,
see Archive.promotion_more), the Mixcloud archive only "done". Existing documents are never overwritten, so it can run again. Read-only on the sheet."""
import datetime as dt, json, os, re, sys
import requests

sys.path.insert(0, os.path.dirname(__file__))
import sync_calendar as sc
import archive_drive
from paypal_donations import FS, _val
from sync_patreon import nkey


def _all(s, fs, coll):
    token = None
    while True:
        r = s.get(f"{fs.base}/{coll}", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30)
        r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            yield d["name"].rsplit("/", 1)[1], {k: _val(v) for k, v in d.get("fields", {}).items()}
        token = j.get("nextPageToken")
        if not token:
            break


def refresh_calbook(s, project, now):
    """Same as the calendar sync's step 2b, once, with the events of the coming year."""
    fsb = os.environ.get("FS_BASE", "https://firestore.googleapis.com/v1") + f"/projects/{project}/databases/(default)/documents"
    ev_url = f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(sc.CAL)}/events"
    allev, token = [], None
    while True:
        r = s.get(ev_url, params={"timeMin": (now - dt.timedelta(days=40)).isoformat(), "timeMax": (now + dt.timedelta(weeks=sc.AHEAD_WEEKS)).isoformat(),
                                  "singleEvents": "true", "maxResults": 2500, **({"pageToken": token} if token else {})}, timeout=30)
        r.raise_for_status(); j = r.json(); allev += j.get("items", []); token = j.get("nextPageToken")
        if not token:
            break
    return sc.calendar_bookings(s, fsb, allev, now)


def day_of(x):
    m = re.match(r"^\s*(\d{1,2})\.(\d{1,2})\.(\d{4})", x or "")
    if m:
        return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
    m = re.match(r"^\s*(\d{4})-(\d{2})-(\d{2})", x or "")
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else ""


def stamp(x):
    m = re.match(r"^\s*(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?", x or "")
    if not m:
        return None
    d = dt.datetime(int(m.group(3)), int(m.group(2)), int(m.group(1)), int(m.group(4)), int(m.group(5)), int(m.group(6) or 0), tzinfo=sc.TZ)
    return d.astimezone(dt.timezone.utc).isoformat().replace("+00:00", "Z")


# logins made under the Patreon name instead of the DJ's page, moved to their page once (one login per DJ, like Messy
# Jordan on 16.12.2026): login slug -> page slug (patreon-map.json already links the member to that page)
MOVE = {"gabriel": "john-gabriel"}  # John Gabriel pays as "Gabriel" (19.12.2026)


def move_logins(s, fs):
    pages = {r["slug"]: r for r in json.load(open(os.path.join(os.path.dirname(__file__), "..", "residents.json")))}
    acc = dict(_all(s, fs, "access"))
    out = []
    for old, new in MOVE.items():
        if any(a.get("slug") == new for a in acc.values()) or new not in pages:
            continue  # already moved (or the page is gone)
        for u, a in acc.items():
            if a.get("slug") == old:
                fs.set(f"access/{u}", {"slug": new, "name": pages[new]["name"], "isNew": False})
                for d, c in fs.query("communityMembers", "slug", old):
                    fs.set(f"communityMembers/{d}", {"slug": new, "name": pages[new]["name"]})
                out.append(f"{old} -> {new}")
    return out


def run(s, project, dry=False):
    fs = FS(s, project)
    now = dt.datetime.now(sc.TZ); today = now.date().isoformat(); last = (now + dt.timedelta(days=400)).date().isoformat()
    acc = {u: a for u, a in _all(s, fs, "access") if a.get("role") != "guest"}
    by_mail = {(a.get("email") or "").strip().lower(): u for u, a in acc.items() if a.get("email")}
    by_pid = {a["pid"]: u for u, a in acc.items() if a.get("pid")}
    names = {}
    for u, a in acc.items():
        for n in (a.get("name"), a.get("slug")):
            if nkey(n):
                names.setdefault(nkey(n), set()).add(u)
    for r in json.load(open(os.path.join(os.path.dirname(__file__), "..", "residents.json"))):  # page names
        us = {u for u, a in acc.items() if a.get("slug") == r.get("slug")}
        if len(us) == 1 and nkey(r.get("name")):
            names.setdefault(nkey(r["name"]), set()).update(us)
    owner = {}  # "YYYY-MM-DD_HH" -> uid: Mission Control slots and calendar bookings
    for sid, f in _all(s, fs, "slots"):
        if f.get("uid"):
            owner[sid] = f["uid"]
    for u, f in _all(s, fs, "calbook"):
        for x in f.get("items") or []:
            owner.setdefault(f"{x['date']}_{int(x['hour']):02d}", u)
    have = {i for i, _ in _all(s, fs, "shows")}

    A = archive_drive.Archive(s, project)
    if not A.connect():
        return "form import: Google not connected"
    conf = A.get("config/drive") or {}
    sheet, tab = conf.get("sheetId") or archive_drive.SHEET_ID, "'" + (conf.get("sheetTab") or archive_drive.SHEET_TAB) + "'"
    r = A.g.get(f"{archive_drive.SHEETS}/v4/spreadsheets/{sheet}/values/{tab}!A:M", timeout=90); r.raise_for_status()
    rows = r.json().get("values", [])[1:]
    made, skipped, unknown, seen = 0, 0, [], set()
    for i, row in enumerate(rows, start=2):
        row = (row + [""] * 13)[:13]
        day = day_of(row[4])
        if not day or day < today or day > last:
            continue
        if row[11].strip() or row[12].strip():
            skipped += 1; continue  # written by Mission Control: already a show
        tm = re.match(r"^\s*(\d{1,2}):(\d{2})", row[5] or "")
        hour = int(tm.group(1)) if tm else None
        uid = by_mail.get(row[8].strip().lower()) or sc.alias_uid({"by_pid": by_pid}, row[8]) or (hour is not None and owner.get(f"{day}_{hour:02d}"))
        if not uid:
            us = names.get(nkey(row[1])) or set()
            uid = next(iter(us)) if len(us) == 1 else None
        if not uid:
            unknown.append(f"row {i}: {day} {row[5][:5]} {row[1]} – {row[3][:40]}"); continue
        twin = (uid, day, nkey(row[3]))
        if twin in seen:
            continue  # the same show sent twice
        seen.add(twin)
        doc = f"form-{i}"
        if doc in have:
            continue
        a = acc[uid]
        data = {"uid": uid, "slug": a.get("slug") or "", "name": a.get("name") or row[1].strip(), "title": row[3].strip() or "Show",
                "airDate": day, "airTime": f"{hour:02d}:{tm.group(2)}" if tm else "", "fileName": "", "status": "form",
                "imported": True, "sheetRow": i, "driveLink": row[6].strip(), "cover": row[7].strip()}
        fields = {k: archive_drive._enc(v) for k, v in data.items()}
        ts = stamp(row[0])
        if ts:
            fields["t"] = {"timestampValue": ts}
        if not dry:
            w = s.patch(f"{fs.base}/shows/{doc}", params={"currentDocument.exists": "false"}, json={"fields": fields}, timeout=30)
            if w.status_code not in (200, 409, 400):
                w.raise_for_status()
        made += 1
    for u in unknown:
        print("no login found for", u)
    return f"form import: {made} shows added, {skipped} rows already from Mission Control, {len(unknown)} without a login"


if __name__ == "__main__":
    s, project = sc.session()
    dry = os.environ.get("DRY") == "1"
    if not dry:
        print("logins moved to their page:", move_logins(s, FS(s, project)))
        print("calendar bookings:", refresh_calbook(s, project, dt.datetime.now(sc.TZ)))
    print(run(s, project, dry=dry))
    if not dry:  # their Instagram promotion rows right away (the calendar sync does it every 5 minutes after its next start)
        A = archive_drive.Archive(s, project)
        if A.connect():
            conf = A.get("config/drive") or {}
            A.sheet, A.tab = conf.get("promoSheetId") or archive_drive.PROMO_SHEET_ID, "'" + (conf.get("promoSheetTab") or archive_drive.SHEET_TAB) + "'"
            print("promotion rows:", A.promotion_more(conf))
