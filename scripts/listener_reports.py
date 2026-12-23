"""Listener reports per show (asked for by residents, Dragan 16.12.2026), run inside the calendar sync loop.

Radio King's own statistics only give unique listeners and sessions per hour, and countries per whole day (no cities, no
listening hours per show). Its live list ("At the moment") has every listener on air right now: session, country, place
(coordinates), how long the session has been running, the player. So:

The minute-by-minute log is written on ISR's server (Mac mini, isr-server listeners job; formerly Windows, task
"ISR Hoerer-Log", using the Radio King login that is already there) to listenerLive/{YYYY-MM-DD_HH} (Ibiza hour): per session the country,
the place, the first and last minute it was on air, the player kind and a keyed hash of the IP address (to count a
listener with several sessions once; the address itself is never stored), plus the number of listeners each minute.
Sessions are started at "now - duration", so a few missed minutes (job change) cost nothing.

run(): every 5 minutes, each hour that ended at least 5 minutes ago and has no report yet gets
listenerReports/{YYYY-MM-DD_HH}: listening hours, unique listeners and sessions (Radio King's hourly figures, which also
count sessions shorter than a minute; our own count next to them), peak and average listeners, listeners per minute,
the top countries and cities (from the coordinates, offline with reverse_geocode, GeoNames places of 40,000+ people; cities are estimated from the IP
address and are not always right, countries are reliable) and the players. The show in that hour comes from the
calendar (schedule.json); "uid" is the resident who booked it (slots / calbook), so only they and ISR can read it.

No Radio King login is needed here (Dragan: no new secrets on GitHub): Radio King's hourly unique listeners and sessions
come with the log from the server ("rkU"/"rkS" in listenerLive), else our own count is used. poll() below is the same
logic as the server script and only runs where RK_LOGIN/RK_PASSWORD are set (not on GitHub).
Reports start with the first logged hour: nothing before can be rebuilt (Radio King keeps no per-listener history)."""
import datetime as dt, hashlib, hmac, json, os, time
from zoneinfo import ZoneInfo
import requests
from paypal_donations import FS

TZ = ZoneInfo("Europe/Madrid")
API = os.environ.get("RK_API_V2", "https://api.radioking.io")
RADIO = os.environ.get("RK_RADIO_ID", "260965")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACK = 72  # hours looked back for missing reports (one query finds the ones already made)
_tok = {"t": None}
_cur = {"key": None, "doc": None}


def enabled():
    return bool(os.environ.get("RK_LOGIN") and os.environ.get("RK_PASSWORD"))


def login():
    r = requests.post(f"{API}/oauth/login", json={"login": os.environ["RK_LOGIN"], "password": os.environ["RK_PASSWORD"]}, timeout=30)
    r.raise_for_status()
    _tok["t"] = r.json()["access_token"]


def rk(path, **params):
    for attempt in (0, 1):
        if not _tok["t"]:
            login()
        r = requests.get(f"{API}/radio/{RADIO}/{path}", params=params, headers={"Authorization": "Bearer " + _tok["t"]}, timeout=30)
        if r.status_code == 401 and not attempt:
            _tok["t"] = None
            continue
        r.raise_for_status()
        return r.json()


def hkey(t):
    return t.astimezone(TZ).strftime("%Y-%m-%d_%H")


def anon(ip, day):
    """Same listener on the same day -> same short code; the IP address cannot be read back (keyed with a secret)."""
    k = (os.environ.get("LISTENER_SALT") or os.environ["RK_PASSWORD"]).encode()
    return hmac.new(k, f"{day}|{ip}".encode(), hashlib.sha256).hexdigest()[:12]


def kind(p):
    p = str(p or "").lower()
    for k, words in (("app", ("radioking", "android", "ios", "okhttp", "cfnetwork", "exoplayer", "dalvik")),
                     ("smart speaker", ("alexa", "sonos", "google", "echo")),
                     ("browser", ("mozilla", "chrome", "safari", "firefox", "edge")),
                     ("player/stream", ("vlc", "lavf", "ffmpeg", "winamp", "itunes", "mpv", "gstreamer"))):
        if any(w in p for w in words):
            return k
    return "other"


def poll(s, project, now=None):
    if not enabled():
        return "listeners: RK_LOGIN/RK_PASSWORD not set"
    now = now or dt.datetime.now(dt.timezone.utc)
    live = (rk("statistics/live") or {}).get("listeners") or []
    fs, key, ts = FS(s, project), hkey(now), int(now.timestamp())
    if _cur["key"] != key:  # new hour (or a new job): continue what is already there
        _cur["key"], _cur["doc"] = key, fs.get(f"listenerLive/{key}") or {}
    doc = _cur["doc"]
    ses, mins = doc.setdefault("s", {}), doc.setdefault("m", {})
    day = now.astimezone(TZ).date().isoformat()
    for x in live:
        sid = str(x.get("session_id") or "")
        if not sid:
            continue
        try:
            ll = json.loads(x.get("coordinates") or "{}")
            ll = f'{float(ll["latitude"]):.3f},{float(ll["longitude"]):.3f}'
        except Exception:
            ll = ""
        start = ts - int(float(x.get("duration") or 0))
        e = ses.get(sid) or {"c": str(x.get("country_code") or "??").upper(), "ll": ll, "p": kind(x.get("platform")),
                              "u": anon(x.get("ip") or sid, day), "st": start}
        e["st"], e["ls"] = min(int(e.get("st") or start), start), ts
        ses[sid] = e
    mins[now.astimezone(TZ).strftime("%M")] = len(live)
    doc["key"], doc["t"] = key, now
    fs.set(f"listenerLive/{key}", doc)
    return f"listeners: {len(live)} on air"


def show_at(start):
    """The calendar show of that hour (schedule.json, updated hourly from the station calendar)."""
    try:
        sch = json.load(open(os.path.join(ROOT, "schedule.json"), encoding="utf-8"))
    except Exception:
        return {}
    for x in sch.get("slots") or []:
        try:
            a, b = dt.datetime.fromisoformat(x["start"]), dt.datetime.fromisoformat(x["end"])
        except Exception:
            continue
        if a <= start < b:
            return x
    return {}


def owner(fs, date, hour):
    """uid of the resident with this hour: booked in Mission Control (slots) or from the calendar (calbook)."""
    d = fs.get(f"slots/{date}_{hour:02d}")
    if d and d.get("uid") and not d.get("blocked"):
        return d["uid"]
    r = fs.s.post(fs.base + ":runQuery", json={"structuredQuery": {"from": [{"collectionId": "calbook"}]}}, timeout=30)
    r.raise_for_status()
    for row in r.json():
        doc = row.get("document")
        if not doc:
            continue
        items = (((doc.get("fields") or {}).get("items") or {}).get("arrayValue") or {}).get("values") or []
        for it in items:
            f = (it.get("mapValue") or {}).get("fields") or {}
            if (f.get("date") or {}).get("stringValue") == date and int(float(
                    (f.get("hour") or {}).get("integerValue") or (f.get("hour") or {}).get("doubleValue")
                    or (f.get("hour") or {}).get("stringValue") or -1)) == hour:
                return doc["name"].rsplit("/", 1)[1]
    return ""


def places(points):
    """[(lat, lon)] -> ["City"], offline (GeoNames data in reverse_geocode); [] if the package is missing."""
    if not points:
        return []
    try:  # towns under 40,000 people go to the nearest bigger place, so city districts don't split a city
        import reverse_geocode
        return [p["city"] for p in reverse_geocode.search(points, min_population=40000)]
    except Exception as e:
        print("listener reports: no city lookup:", e)
        return []


def build(fs, start):
    end = start + dt.timedelta(hours=1)
    key = hkey(start)
    a, b = start.timestamp(), end.timestamp()
    doc = fs.get(f"listenerLive/{key}") or {}
    ses = dict(doc.get("s") or {})
    nxt = fs.get(f"listenerLive/{hkey(end)}") or {}  # sessions still running in the next hour: their real end
    for sid, e in (nxt.get("s") or {}).items():
        if sid in ses:
            ses[sid] = {**ses[sid], "ls": max(int(ses[sid].get("ls") or 0), min(int(e.get("ls") or 0), int(b)))}
    secs, users, cty, cit, plat = 0.0, set(), {}, {}, {}
    rows = []
    for sid, e in ses.items():
        o = max(0.0, min(float(e.get("ls") or 0), b) - max(float(e.get("st") or 0), a))
        if o <= 0 and not (a <= float(e.get("ls") or 0) <= b):
            continue
        rows.append(e)
        secs += o
        users.add(e.get("u") or sid)
        c = cty.setdefault(e.get("c") or "??", {"u": set(), "h": 0.0, "s": 0})
        c["u"].add(e.get("u") or sid); c["h"] += o; c["s"] += 1
        plat[e.get("p") or "other"] = plat.get(e.get("p") or "other", 0) + 1
    pts = [(float(e["ll"].split(",")[0]), float(e["ll"].split(",")[1])) for e in rows if e.get("ll")]
    names = places(pts)
    i = 0
    for e in rows:
        if e.get("ll") and i < len(names):
            k = (names[i], e.get("c") or "??"); i += 1
            c = cit.setdefault(k, {"u": set(), "h": 0.0})
            c["u"].add(e.get("u")); c["h"] += max(0.0, min(float(e.get("ls") or 0), b) - max(float(e.get("st") or 0), a))
    mins = doc.get("m") or {}
    curve = [int(float(mins.get(f"{m:02d}", 0) or 0)) for m in range(60)]
    seen = [v for k, v in mins.items()]
    rk_u, rk_s = doc.get("rkU"), doc.get("rkS")  # Radio King's own hourly figures, added by the server
    try:  # or asked here, where a Radio King login is available (not on GitHub)
        if rk_u is not None or not enabled():
            raise StopIteration
        q = {"start_date": start.isoformat(), "end_date": end.isoformat(), "interval": "hourly"}
        z = start.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:00:00Z")
        rk_u = next((p["number"] for p in rk("statistics/listener", **q).get("listeners_graph", []) if p.get("date") == z), None)
        rk_s = next((p["number"] for p in rk("statistics/session", **q).get("sessions_graph", []) if p.get("date") == z), None)
    except StopIteration:
        pass
    except Exception as e:
        print("listener reports: hourly figures failed:", e)
    show = show_at(start)
    local = start.astimezone(TZ)
    rep = {
        "date": local.date().isoformat(), "hour": local.hour, "start": start, "end": end,
        "name": show.get("name") or "", "type": show.get("type") or "",
        "uid": owner(fs, local.date().isoformat(), local.hour) if show.get("type", "").lower() != "guest" else "",
        "listeningHours": round(secs / 3600, 1),
        "uniqueListeners": int(float(rk_u)) if rk_u is not None else len(users),
        "sessions": int(float(rk_s)) if rk_s is not None else len(rows),
        "loggedListeners": len(users), "loggedSessions": len(rows),
        "peak": max(curve) if curve else 0,
        "average": round(sum(int(float(v)) for v in seen) / len(seen), 1) if seen else 0,
        "perMinute": curve, "minutesLogged": len(seen),
        "countries": [{"code": k, "listeners": len(v["u"]), "hours": round(v["h"] / 3600, 2), "sessions": v["s"]}
                      for k, v in sorted(cty.items(), key=lambda kv: (-len(kv[1]["u"]), -kv[1]["h"]))][:20],
        "cities": [{"city": k[0], "code": k[1], "listeners": len(v["u"]), "hours": round(v["h"] / 3600, 2)}
                   for k, v in sorted(cit.items(), key=lambda kv: (-len(kv[1]["u"]), -kv[1]["h"]))][:20],
        "players": [{"kind": k, "sessions": v} for k, v in sorted(plat.items(), key=lambda kv: -kv[1])],
        "made": dt.datetime.now(dt.timezone.utc),
    }
    fs.set(f"listenerReports/{key}", rep, merge=False)
    return rep


def query_since(fs, coll, since, field="start"):
    """Ids (and fields) of the documents in coll whose timestamp field is at or after since: one request, not one per hour."""
    q = {"structuredQuery": {"from": [{"collectionId": coll}], "select": {"fields": [{"fieldPath": field}]},
                             "where": {"fieldFilter": {"field": {"fieldPath": field}, "op": "GREATER_THAN_OR_EQUAL",
                                                       "value": {"timestampValue": since.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}}}}}
    r = fs.s.post(fs.base + ":runQuery", json=q, timeout=30); r.raise_for_status()
    return [(d["document"]["name"].rsplit("/", 1)[1], d["document"].get("fields", {})) for d in r.json() if d.get("document")]


def run(s, project, now=None):
    now = now or dt.datetime.now(dt.timezone.utc)
    fs, made = FS(s, project), []
    top = now.astimezone(TZ).replace(minute=0, second=0, microsecond=0)
    since = top - dt.timedelta(hours=BACK)
    done = {i for i, _ in query_since(fs, "listenerReports", since)}
    have = {i for i, _ in query_since(fs, "listenerLive", since, field="t")}
    for h in range(BACK, 0, -1):
        start = top - dt.timedelta(hours=h)
        if now - (start + dt.timedelta(hours=1)) < dt.timedelta(minutes=5):
            continue
        key = hkey(start)
        if key in done or key not in have:
            continue
        rep = build(fs, start)
        made.append(f'{key} {rep["name"] or "-"}: {rep["listeningHours"]} h, {rep["uniqueListeners"]} listeners')
    return "listener reports: " + ("; ".join(made) if made else "nothing new")


if __name__ == "__main__":  # local test: python scripts/listener_reports.py  (needs GCP_SA_KEY, RK_LOGIN, RK_PASSWORD)
    import sync_calendar
    s, project = sync_calendar.session()
    print(poll(s, project)); print(run(s, project))
