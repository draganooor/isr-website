"""Where each resident's shows were heard: share of listening sessions per country, shown in the resident area
(tab "Your Shows", card "Your reach"). No listener numbers anywhere, only rounded percentages.

ISR's Windows server (logged in to Radio King) writes two kinds of country shares into Firestore, both percentages
of listening sessions, never counts:
  rkgeo/<YYYY-MM-DD>      countries = {"DE": 28.8, ...}   the whole station day (Radio King only reports whole days)
                          avgmin = {"00".."23": 34.2}     average listening minutes per session, per hour
  rkgeohour/<YYYY-MM-DD>  hours = {"20": {countries: {...}, ok: true}, ...}
                          counted live during the hour; ok is false when too few sessions to show it on its own
This step, run hourly inside the calendar sync loop, takes every resident's past shows from the station calendar
(Koalendar bookings matched by the guest's e-mail, resident-area bookings by their slot), picks the hour-exact
shares where the server has them (kind "show") and otherwise the shares of the show's day (kind "day"),
plus the average listening time per session over the show's hours, and keeps the result on access/<uid>.reach, which only that resident (and admins) can read."""
import datetime as dt, re
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Europe/Madrid")
DAYS = 120   # how far back shows are listed
MAX_SHOWS = 30
MIN_PCT = 3  # countries below this share go into "Other"
TOP = 6

_CONT = {
    "EU": "AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK"
          " MT NL NO PL PT RO RS RU SE SI SK SM UA VA XK",
    "AS": "AE AF AM AZ BD BH BN BT CN GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS"
          " QA SA SG SY TH TJ TL TM TR TW UZ VN YE",
    "AF": "AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE"
          " NG RE RW SC SD SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW",
    "NA": "AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT"
          " US VC VG VI",
    "SA": "AR BO BR CL CO EC FK GF GY PE PY SR UY VE",
    "OC": "AS AU CK FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV VU WF WS",
}
CONTINENT = {c: k for k, v in _CONT.items() for c in v.split()}


def _val(v):
    for k in ("stringValue", "booleanValue"):
        if k in v:
            return v[k]
    for k in ("integerValue", "doubleValue"):
        if k in v:
            return float(v[k])
    if "mapValue" in v:
        return {k: _val(x) for k, x in v["mapValue"].get("fields", {}).items()}
    return None


def summarize(shares):
    """{"DE": 28.8, ...} -> rounded top countries, "Other", number of countries and continents. None if empty."""
    shares = {c.upper(): float(p) for c, p in (shares or {}).items() if c and float(p or 0) > 0}
    total = sum(shares.values())
    if not total:
        return None
    pct = {c: p * 100 / total for c, p in shares.items()}
    top = [(c, round(p)) for c, p in sorted(pct.items(), key=lambda x: -x[1]) if round(p) >= MIN_PCT][:TOP]
    other = max(0, 100 - sum(p for _, p in top))
    return {"top": top, "other": other, "countries": len(pct),
            "continents": len({CONTINENT[c] for c in pct if c in CONTINENT})}


def average(list_of_shares):
    out = {}
    for sh in list_of_shares:
        t = sum(sh.values()) or 1
        for c, p in sh.items():
            out[c] = out.get(c, 0) + p * 100 / t / len(list_of_shares)
    return out


def shares_for(show, day_get, hour_get):
    """Hour-exact shares if the server counted every hour of the show with enough sessions, else the day's."""
    t, hours = show["a"].replace(minute=0, second=0, microsecond=0), []
    while t < show["b"]:
        h = (hour_get(t.date().isoformat()) or {}).get(f"{t.hour:02d}")
        hours.append(h if h and h.get("ok") and h.get("countries") else None)
        t += dt.timedelta(hours=1)
    if hours and all(hours):
        return "show", average([h["countries"] for h in hours])
    day = day_get(show["a"].date().isoformat())
    return ("day", day) if day else (None, None)


def avg_minutes(show, day_get_avg):
    """Average listening minutes per session over the show's hours (plain mean of the hourly averages)."""
    t, vals = show["a"].replace(minute=0, second=0, microsecond=0), []
    while t < show["b"]:
        v = (day_get_avg(t.date().isoformat()) or {}).get(f"{t.hour:02d}")
        if v:
            vals.append(float(v))
        t += dt.timedelta(hours=1)
    return round(sum(vals) / len(vals)) if vals else None


def _fs_summary(sm):
    return {"mapValue": {"fields": {
        "top": {"arrayValue": {"values": [{"mapValue": {"fields": {"c": {"stringValue": c}, "p": {"integerValue": str(p)}}}}
                                          for c, p in sm["top"]]}},
        "other": {"integerValue": str(sm["other"])},
        "countries": {"integerValue": str(sm["countries"])},
        "continents": {"integerValue": str(sm["continents"])}}}}


def run(s, fs, allev, now):
    root = fs.split("/projects/")[0]
    since = now - dt.timedelta(days=DAYS)
    by_email, by_uid, slot_uid = {}, {}, {}
    for e in allev:
        st, en = e.get("start", {}).get("dateTime"), e.get("end", {}).get("dateTime")
        if not st or not en or e.get("status") == "cancelled":
            continue
        a, b = dt.datetime.fromisoformat(st).astimezone(TZ), dt.datetime.fromisoformat(en).astimezone(TZ)
        if b > now or a < since:
            continue
        show = {"a": a, "b": b}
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

    cache = {}

    def doc(coll, day, field):
        if (coll, day) not in cache:
            g = s.get(f"{fs}/{coll}/{day}", timeout=30)
            cache[coll, day] = (_val({"mapValue": {"fields": g.json().get("fields", {})}}) or {}) if g.ok else {}
        return cache[coll, day].get(field)

    day_get, hour_get = (lambda d: doc("rkgeo", d, "countries")), (lambda d: doc("rkgeohour", d, "hours"))
    avg_get = lambda d: doc("rkgeo", d, "avgmin")

    changed, token = 0, None
    while True:
        r = s.get(fs + "/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json()
        for d in j.get("documents", []):
            f = {k: _val(v) for k, v in d.get("fields", {}).items() if k == "email"}
            mine = {x["a"]: x for x in by_uid.get(d["name"].rsplit("/", 1)[1], [])
                    + by_email.get((f.get("email") or "").strip().lower(), [])}
            rows, used, mins = [], [], []
            for a in sorted(mine, reverse=True)[:MAX_SHOWS]:
                kind, sh = shares_for(mine[a], day_get, hour_get)
                row = {"date": {"stringValue": a.date().isoformat()}, "time": {"stringValue": a.strftime("%H:%M")}}
                sm = summarize(sh) if sh else None
                if sm:
                    row["kind"] = {"stringValue": kind}
                    row["reach"] = _fs_summary(sm)
                    used.append(sh)
                m = avg_minutes(mine[a], avg_get)
                if m:
                    row["avgmin"] = {"integerValue": str(m)}
                    mins.append(m)
                rows.append({"mapValue": {"fields": row}})
            if not rows:
                new = None
            else:
                fields = {"shows": {"arrayValue": {"values": rows}}}
                tot = summarize(average(used)) if used else None
                if tot:
                    fields["total"] = _fs_summary(tot)
                if mins:
                    fields["avgmin"] = {"integerValue": str(round(sum(mins) / len(mins)))}
                new = {"mapValue": {"fields": fields}}
            old = d.get("fields", {}).get("reach")
            if new != old and (new or old):
                body = {"fields": {"reach": new}} if new else {"fields": {}}
                s.patch(f"{root}/{d['name']}", params={"updateMask.fieldPaths": "reach"}, json=body, timeout=30).raise_for_status()
                changed += 1
        token = j.get("nextPageToken")
        if not token:
            break
    return f"show reach: updated for {changed} residents"
