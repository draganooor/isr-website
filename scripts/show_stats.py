"""Radio King listener numbers for each past show, shown under "Past shows" in the resident area (tab "Your Shows").

A nightly job on ISR's Windows server (logged in to Radio King) writes the hourly statistics into Firestore:
rkstats/<YYYY-MM-DD> (Ibiza date) with hours = {"00".."23": {listeners, sessions, seconds}} (hour start in Ibiza time).
This step, run inside the calendar sync loop, copies the numbers of a show's hour onto the show itself
(shows/<id>.stats), because residents can read their own shows but not the station's statistics.
Shows start on the full hour and run about an hour, so one hourly value is one show."""
import datetime as dt, os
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
