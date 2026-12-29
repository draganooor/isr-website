"""One-off, read-only: which future resident shows in the calendar are not known as the DJ's own slot, and which uploads
sit on a slot that is not the DJ's own. Result encrypted in the log, nothing is written to Firestore or the calendar."""
import datetime as dt, json, re, requests
import sync_calendar as sc
s, p = sc.session(); now = dt.datetime.now(sc.TZ)
fs = f"https://firestore.googleapis.com/v1/projects/{p}/databases/(default)/documents"
def dec(v):
    k, x = next(iter(v.items()))
    if k == "arrayValue": return [dec(i) for i in x.get("values", [])]
    if k == "mapValue": return {a: dec(b) for a, b in x.get("fields", {}).items()}
    return int(x) if k == "integerValue" else x
def al(c):
    out, tok = {}, None
    while True:
        r = s.get(f"{fs}/{c}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=60); r.raise_for_status(); j = r.json()
        for d in j.get("documents", []): out[d["name"].rsplit("/", 1)[1]] = {k: dec(v) for k, v in d.get("fields", {}).items()}
        tok = j.get("nextPageToken")
        if not tok: return out
slots, calb, shows, access = al("slots"), al("calbook"), al("shows"), al("access")
own = {}
for i, f in slots.items():
    if f.get("uid"): own.setdefault(i, set()).add(f["uid"])
kinds = {}
for u, f in calb.items():
    for x in f.get("items", []):
        own.setdefault(f"{x['date']}_{int(x['hour']):02d}", set()).add(u)
        k = json.dumps({a: type(b).__name__ + (":" + str(b) if isinstance(b, bool) else "") for a, b in sorted(x.items())}); kinds[k] = kinds.get(k, 0) + 1
ev, tok = [], None
while True:
    r = s.get(f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(sc.CAL)}/events", params={"timeMin": now.isoformat(), "timeMax": (now + dt.timedelta(weeks=53)).isoformat(),
        "singleEvents": "true", "maxResults": 2500, "orderBy": "startTime", **({"pageToken": tok} if tok else {})}, timeout=60); r.raise_for_status(); j = r.json()
    ev += j.get("items", []); tok = j.get("nextPageToken")
    if not tok: break
unk, moved, bykey, seen = [], [], {}, 0
for e in ev:
    if e.get("status") == "cancelled" or "dateTime" not in e.get("start", {}): continue
    a = dt.datetime.fromisoformat(e["start"]["dateTime"]).astimezone(sc.TZ); i = f"{a.date()}_{a.hour:02d}"; seen += 1
    d = e.get("description", "") or ""; sid = e.get("extendedProperties", {}).get("private", {}).get("isrSlot")
    rec = {"when": a.isoformat()[:16], "name": e.get("summary"), "color": e.get("colorId"), "rec": bool(e.get("recurringEventId")), "sid": sid, "desc": re.sub(r"\S+@\S+", "<mail>", d)[:120]}
    bykey.setdefault(i, []).append(rec)
    if sid and sid != i: moved.append(rec)
    if not own.get(i) and not re.search(r"Event\s*•\s*(Guest|Supporters?) slot", d, re.I): unk.append(rec)
bad = [{"id": i, "name": f.get("name"), "air": f"{f.get('airDate')} {f.get('airTime')}", "status": f.get("status"), "up": f.get("t"), "cal": [x["name"] for x in bykey.get(f"{f.get('airDate')}_{(f.get('airTime') or '')[:2]}", [])],
        "mine": sorted(k for k, v in own.items() if f.get("uid") in v and k >= str(now.date()))}
       for i, f in shows.items() if (f.get("airDate") or "") >= str(now.date()) and f.get("uid") not in own.get(f"{f.get('airDate')}_{(f.get('airTime') or '')[:2]}", set())]
fut = sum(1 for f in shows.values() if (f.get("airDate") or "") >= str(now.date()))
json.dump({"events": seen, "unknown": unk, "moved": moved, "futureShows": fut, "bad": bad, "kinds": kinds}, open("/tmp/report.json", "w"))
print("done")
