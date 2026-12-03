"""Radio King listener numbers for each past show, shown under "Past shows" in the resident area (tab "Your Shows").

A nightly job on ISR's Windows server (logged in to Radio King) writes the hourly statistics into Firestore:
rkstats/<YYYY-MM-DD> (Ibiza date) with hours = {"00".."23": {listeners, sessions, seconds}} (hour start in Ibiza time).
This step, run inside the calendar sync loop, copies the numbers of a show's hour onto the show itself
(shows/<id>.stats), because residents can read their own shows but not the station's statistics.
Shows start on the full hour and run about an hour, so one hourly value is one show."""
import datetime as dt, os, re
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Europe/Madrid")
DAYS = 60  # look back this far for shows still without numbers


def _val(v):
    for k in ("stringValue", "integerValue", "doubleValue", "booleanValue"):
        if k in v:
            return v[k]
    if "mapValue" in v:
        return {k: _val(x) for k, x in v["mapValue"].get("fields", {}).items()}
    return None


def run(s, project):
    fs = os.environ.get("FS_BASE", "https://firestore.googleapis.com/v1") + f"/projects/{project}/databases/(default)/documents"
    now = dt.datetime.now(TZ)
    since = (now.date() - dt.timedelta(days=DAYS)).isoformat()
    q = {"structuredQuery": {"from": [{"collectionId": "shows"}], "where": {"fieldFilter": {
        "field": {"fieldPath": "airDate"}, "op": "GREATER_THAN_OR_EQUAL", "value": {"stringValue": since}}}}}
    r = s.post(fs + ":runQuery", json=q, timeout=30); r.raise_for_status()
    days, done = {}, 0
    for row in r.json():
        d = row.get("document")
        if not d:
            continue
        f = {k: _val(v) for k, v in d.get("fields", {}).items()}
        day, hm = f.get("airDate") or "", (f.get("airTime") or "")[:2]
        if f.get("stats") or not day or not hm.isdigit() or f"{day} {hm}" >= now.strftime("%Y-%m-%d %H"):
            continue  # already has numbers, no slot, or not over yet
        if day not in days:
            g = s.get(f"{fs}/rkstats/{day}", timeout=30)
            days[day] = (_val({"mapValue": {"fields": g.json().get("fields", {})}}) or {}).get("hours") or {} if g.ok else {}
        h = days[day].get(hm)
        if not h:
            continue  # the server has not sent this day yet
        stats = {k: {"integerValue": str(int(float(h.get(k) or 0)))} for k in ("listeners", "sessions", "seconds")}
        s.patch(f"{fs.split('/projects/')[0]}/{d['name']}", params={"updateMask.fieldPaths": "stats"},
                json={"fields": {"stats": {"mapValue": {"fields": stats}}}}, timeout=30).raise_for_status()
        done += 1
    return f"show stats: {done} shows got listener numbers"


def calendar_past(s, fs, allev, now):
    """Every resident's past shows from the station calendar (Koalendar bookings matched by the guest's e-mail,
    resident-area bookings by their slot), with the Radio King numbers of the show's hours, kept on access/<uid>.pastShows
    (the resident can read their own access document). Longer shows: unique listeners of the busiest hour, sessions and
    listening time added up."""
    root = fs.split("/projects/")[0]
    since = now - dt.timedelta(days=120)
    by_email, by_uid, slot_uid = {}, {}, {}
    for e in allev:
        st, en = e.get("start", {}).get("dateTime"), e.get("end", {}).get("dateTime")
        if not st or not en or e.get("status") == "cancelled":
            continue
        a, b = dt.datetime.fromisoformat(st).astimezone(TZ), dt.datetime.fromisoformat(en).astimezone(TZ)
        if b > now or a < since:
            continue
        show = {"a": a, "b": b, "title": (e.get("summary") or "").strip()}
        g = re.search(r"Guest\s*•[^(\n]*\(([^)\s]+@[^)\s]+)\)", e.get("description", ""))
        sid = e.get("extendedProperties", {}).get("private", {}).get("isrSlot")
        if g:
            by_email.setdefault(g.group(1).strip().lower(), []).append(show)
        elif sid:
            if sid not in slot_uid:
                r = s.get(f"{fs}/slots/{sid}", timeout=30)
                slot_uid[sid] = _val(r.json().get("fields", {}).get("uid", {})) if r.ok else None
            if slot_uid[sid]:
                by_uid.setdefault(slot_uid[sid], []).append(show)
    days = {}

    def hours(day):
        if day not in days:
            g = s.get(f"{fs}/rkstats/{day}", timeout=30)
            days[day] = ((_val({"mapValue": {"fields": g.json().get("fields", {})}}) or {}).get("hours") or {}) if g.ok else {}
        return days[day]

    changed, token = 0, None
    while True:
        r = s.get(fs + "/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json()
        for d in j.get("documents", []):
            uid = d["name"].rsplit("/", 1)[1]
            f = {k: _val(v) for k, v in d.get("fields", {}).items()}
            mine = {x["a"]: x for x in by_uid.get(uid, []) + by_email.get((f.get("email") or "").strip().lower(), [])}
            out = []
            for a in sorted(mine, reverse=True)[:60]:
                x, t, vals = mine[a], a.replace(minute=0, second=0, microsecond=0), []
                while t < x["b"]:
                    h = hours(t.date().isoformat()).get(f"{t.hour:02d}")
                    if h:
                        vals.append(h)
                    t += dt.timedelta(hours=1)
                row = {"date": {"stringValue": a.date().isoformat()}, "time": {"stringValue": a.strftime("%H:%M")}}
                if vals:
                    row["listeners"] = {"integerValue": str(max(int(float(v.get("listeners") or 0)) for v in vals))}
                    row["sessions"] = {"integerValue": str(sum(int(float(v.get("sessions") or 0)) for v in vals))}
                    row["seconds"] = {"integerValue": str(sum(int(float(v.get("seconds") or 0)) for v in vals))}
                out.append({"mapValue": {"fields": row}})
            new = {"arrayValue": {"values": out}} if out else {"arrayValue": {}}
            old = d.get("fields", {}).get("pastShows")
            if (old or {"arrayValue": {}}) != new and (out or old):
                s.patch(f"{root}/{d['name']}", params={"updateMask.fieldPaths": "pastShows"},
                        json={"fields": {"pastShows": new}}, timeout=30).raise_for_status(); changed += 1
        token = j.get("nextPageToken")
        if not token:
            break
    return f"past shows: updated for {changed} residents"
