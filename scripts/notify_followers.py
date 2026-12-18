"""Push messages for listeners who follow a resident on the website (follow.js, push-sw.js).
Run every 10 minutes by GitHub Actions (.github/workflows/followers.yml).

Listeners only ever hear about shows of a week that is already fixed: residents can cancel a slot until the
submission deadline (Sunday midnight, Ibiza time, before the week of the show), so nothing is announced before that.

1. Week announcement: from Monday ANNOUNCE_HOUR (Ibiza time) on, every follower gets one message with the
   shows of the DJs they follow for the rest of the week. Shows added to the week later are announced on the
   next run. Shows starting within the next two hours only get the "live" message.
2. Live: when a followed DJ's show starts (from 10 minutes before until 30 minutes after the start).
3. The number of followers per resident goes to Firestore public/followers (shown in the resident area).
4. Push tokens that no longer work (browser data cleared, notifications switched off) are removed.

Shows come from the station's Google Calendar, the same one the calendar sync and the weekly schedule use.
A calendar entry belongs to a resident by the booking (resident area) or by the DJ name, matched like the
website does it (case, accents, spaces and a leading "DJ" do not matter).

Needs the repository secret GCP_SA_KEY (the service account of the calendar sync). That account also needs
the role "Firebase Cloud Messaging API Admin" in Google Cloud → IAM to send messages.
Test: run the workflow by hand with a resident slug; their followers get a test message."""
import datetime as dt, json, os, re, sys, unicodedata
from zoneinfo import ZoneInfo
import requests
import app_push
from google.oauth2 import service_account
from google.auth.transport.requests import Request

TZ = ZoneInfo("Europe/Madrid")
CAL = os.environ.get("CALENDAR_ID", "ibizastardustradio@gmail.com")
ANNOUNCE_HOUR = int(os.environ.get("ANNOUNCE_HOUR") or 12)
DRY = os.environ.get("DRY_RUN") == "1"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ALIAS = {"gio": "dj-g-i-o-giovanni", "jonviz": "jon-viz", "jonathanvizcuna": "jon-viz"}  # calendar name -> resident slug (same list as in index.html)
# calendar names of other DJs that must not match a longer resident name by prefix (same list as in index.html):
# "Dj Dave" (Davide Mascoli) is a different resident than "Dj Dave Foxx"
NO_PREFIX = {"dave"}


def session():
    raw = os.environ.get("GCP_SA_KEY", "").strip()
    if not raw:
        print("GCP_SA_KEY secret is not set; skipping"); sys.exit(0)
    info = json.loads(raw)
    creds = service_account.Credentials.from_service_account_info(info, scopes=[
        "https://www.googleapis.com/auth/calendar.readonly", "https://www.googleapis.com/auth/datastore",
        "https://www.googleapis.com/auth/firebase.messaging"])
    creds.refresh(Request())
    s = requests.Session(); s.headers["Authorization"] = "Bearer " + creds.token
    return s, info["project_id"]


def val(v):
    if "arrayValue" in v:
        return [val(x) for x in v["arrayValue"].get("values", [])]
    if "mapValue" in v:
        return {k: val(x) for k, x in v["mapValue"].get("fields", {}).items()}
    for k in ("stringValue", "integerValue", "booleanValue", "doubleValue", "timestampValue"):
        if k in v:
            return v[k]
    return None


def nkey(x):
    k = unicodedata.normalize("NFD", str(x or ""))
    k = re.sub(r"[^a-z0-9]", "", "".join(c for c in k if not unicodedata.combining(c)).lower())
    return re.sub(r"^dj", "", k) or k


def matcher(residents):
    by = {r["slug"]: r for r in residents}

    def find(name):
        k = nkey(name)
        if not k:
            return None
        if k in ALIAS:
            return by.get(ALIAS[k])
        for r in residents:
            if nkey(r["name"]) == k or nkey(r["slug"]) == k:
                return r
        if len(k) < 3 or k in NO_PREFIX:
            return None
        pre = [r for r in residents if nkey(r["name"]).startswith(k)]
        return pre[0] if len(pre) == 1 else None
    return find, by


def main():
    s, project = session()
    fs_root = os.environ.get("FS_BASE", "https://firestore.googleapis.com/v1")
    fs = f"{fs_root}/projects/{project}/databases/(default)/documents"
    fcm = os.environ.get("FCM_BASE", "https://fcm.googleapis.com/v1") + f"/projects/{project}/messages:send"
    ev_url = os.environ.get("CAL_BASE", "https://www.googleapis.com/calendar/v3") + f"/calendars/{requests.utils.quote(CAL)}/events"
    now = dt.datetime.now(TZ)
    q = lambda t: requests.utils.quote(t, safe="")

    # followers: push token -> followed resident slugs
    follows, apps, token = {}, set(), None
    while True:
        r = s.get(fs + "/follows", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json()
        for d in j.get("documents", []):
            f = {k: val(v) for k, v in d.get("fields", {}).items()}
            if f.get("token") and f.get("slugs"):
                follows[f["token"]] = set(f["slugs"])
                if f.get("app"):  # ISR app (native push), see app-bridge.js / scripts/app_push.py
                    apps.add(f["token"])
        token = j.get("nextPageToken")
        if not token:
            break
    fans = {}
    for slugs in follows.values():
        for x in slugs:
            fans[x] = fans.get(x, 0) + 1

    # residents (site list plus residents added in the resident area)
    residents = [r for r in json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8")) if r.get("slug") and r.get("name")]
    r = s.get(fs + "/public/residents", timeout=30)
    if r.ok:
        known = {x["slug"] for x in residents}
        over = json.loads(val(r.json().get("fields", {}).get("data", {"stringValue": "{}"})) or "{}")
        residents += [{"slug": k, "name": o["name"]} for k, o in over.items() if k not in known and o.get("name")]
    find, by = matcher(residents)

    sent_doc = s.get(fs + "/notify/sent", timeout=30)
    sent = set(val(sent_doc.json().get("fields", {}).get("keys", {"arrayValue": {}})) or []) if sent_doc.ok else set()
    sent0 = set(sent)
    dead = set()

    def push(tok, data, ttl, title, body, url="/", play=False):
        # data: what push-sw.js turns into the message (in the listener's time zone).
        # notification: the same message as plain text. Safari (Apple's push service) only delivers pushes that
        # carry a visible notification; push-sw.js still shows the data version, so nothing appears twice.
        if DRY:
            print("would send", tok[:12], title, data); return
        if tok in apps:
            tag = data.get("kind", "isr") + ("-" + data["week"] if data.get("week") else "")
            msg = app_push.message(tok, title, body, ttl, url=url, play=play, tag=tag, data={"kind": data.get("kind")})
        else:
            msg = {"token": tok, "data": data, "webpush": {"headers": {"Urgency": "high", "TTL": str(ttl)},
                                                          "notification": {"title": title, "body": body, "tag": data.get("kind", "isr")}}}
        r = s.post(fcm, json={"message": msg}, timeout=30)
        if r.ok:
            return
        txt = r.text
        if r.status_code == 404 or "UNREGISTERED" in txt or ("INVALID_ARGUMENT" in txt and "token" in txt.lower()):
            dead.add(tok); return
        if r.status_code == 403:
            print("FCM refused (403). Give the service account the role 'Firebase Cloud Messaging API Admin' "
                  "in Google Cloud → IAM, and check that the 'Firebase Cloud Messaging API' is enabled.\n" + txt[:300])
            sys.exit(1)
        print("FCM error", r.status_code, txt[:300])

    # manual test from the Actions tab: send a test message to the followers of one resident
    test = (os.environ.get("TEST_SLUG") or "").strip()
    if test:
        name = by.get(test, {}).get("name", test)
        toks = [t for t, sl in follows.items() if test in sl]
        for t in toks:
            title, body = f"Test: you follow {name}", "Push messages from Ibiza Stardust Radio work. 🎧"
            push(t, {"title": title, "body": body}, 3600, title, body)
        print(f"test message to {len(toks)} follower(s) of {test}")
    else:
        # this week's shows from the calendar (Monday 00:00 to next Monday 00:00, Ibiza time)
        monday = dt.datetime.combine(now.date() - dt.timedelta(days=now.weekday()), dt.time(0), TZ)
        week_end = monday + dt.timedelta(days=7)
        items, token = [], None
        while True:
            r = s.get(ev_url, params={"timeMin": (now - dt.timedelta(hours=1)).isoformat(), "timeMax": week_end.isoformat(), "singleEvents": "true",
                                      "orderBy": "startTime", "maxResults": 500, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
            j = r.json(); items += j.get("items", []); token = j.get("nextPageToken")
            if not token:
                break
        shows, slot_slug = [], {}
        for e in items:
            if e.get("status") == "cancelled" or "dateTime" not in e.get("start", {}):
                continue
            start = dt.datetime.fromisoformat(e["start"]["dateTime"]).astimezone(TZ)
            sid = e.get("extendedProperties", {}).get("private", {}).get("isrSlot")
            res = None
            if sid:  # booked in the resident area: the booking says which resident it is
                if sid not in slot_slug:
                    d = s.get(f"{fs}/slots/{q(sid)}", timeout=30)
                    slot_slug[sid] = val(d.json().get("fields", {}).get("slug", {})) if d.ok else None
                res = by.get(slot_slug[sid] or "")
            res = res or find(" ".join(str(e.get("summary", "")).split()))
            if res and fans.get(res["slug"]):
                shows.append({"n": res["name"], "s": res["slug"], "t": start.isoformat(), "start": start,
                              "key": f"{start:%Y-%m-%d_%H}|{res['slug']}"})

        # 1. week announcement
        if now >= monday + dt.timedelta(hours=ANNOUNCE_HOUR):
            new = [x for x in shows if x["start"] > now + dt.timedelta(hours=2) and "week|" + x["key"] not in sent]
            per = {}
            for x in new:
                for t, sl in follows.items():
                    if x["s"] in sl:
                        per.setdefault(t, []).append(x)
            for t, lst in per.items():
                lst = lst[:8]
                if len(lst) == 1:
                    title, body = f"{lst[0]['n']} plays this week", f"{lst[0]['start']:%A %H:%M} (Ibiza time) on Ibiza Stardust Radio."
                else:
                    title, body = "This week on Ibiza Stardust Radio", "\n".join(f"{x['n']} · {x['start']:%a %H:%M}" for x in lst) + "\n(Ibiza time)"
                push(t, {"kind": "week", "week": monday.date().isoformat(),
                         "shows": json.dumps([{k: x[k] for k in ("n", "s", "t")} for x in lst])}, 6 * 3600, title, body,
                     url=f"/#dj-{lst[0]['s']}" if len(lst) == 1 else "/#schedule")
            sent |= {"week|" + x["key"] for x in new}
            print(f"week: {len(new)} show(s) announced to {len(per)} follower(s)")

        # 2. live now
        for x in shows:
            if "live|" + x["key"] in sent or not (x["start"] - dt.timedelta(minutes=10) <= now <= x["start"] + dt.timedelta(minutes=30)):
                continue
            toks = [t for t, sl in follows.items() if x["s"] in sl]
            for t in toks:
                push(t, {"kind": "live", "shows": json.dumps([{k: x[k] for k in ("n", "s", "t")}])}, 1800,
                     f"{x['n']} is live now", "Tap to listen on Ibiza Stardust Radio.", url="/", play=True)
            sent.add("live|" + x["key"])
            print(f"live: {x['n']} to {len(toks)} follower(s)")

    # tokens that stopped working
    for t in dead:
        if not DRY:
            s.delete(f"{fs}/follows/{q(t)}", timeout=30)
        for x in follows.pop(t, set()):
            fans[x] -= 1
    fans = {k: v for k, v in fans.items() if v > 0}

    if DRY:
        print("followers:", fans); return
    # remember what was sent (two weeks)
    cutoff = (now - dt.timedelta(days=14)).date().isoformat()
    sent = {k for k in sent if k.split("|")[1] >= cutoff}
    if sent != sent0:
        s.patch(fs + "/notify/sent", json={"fields": {"keys": {"arrayValue": {"values": [{"stringValue": k} for k in sorted(sent)]}}}}, timeout=30).raise_for_status()
    # follower counts for the resident area
    old = s.get(fs + "/public/followers", timeout=30)
    old = {k: int(v) for k, v in (val(old.json().get("fields", {}).get("counts", {"mapValue": {}})) or {}).items()} if old.ok else None
    if old != fans:
        s.patch(fs + "/public/followers", json={"fields": {
            "counts": {"mapValue": {"fields": {k: {"integerValue": str(v)} for k, v in sorted(fans.items())}}},
            "updated": {"timestampValue": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")}}}, timeout=30).raise_for_status()
    print(f"followers: {len(follows)} browser(s), {sum(fans.values())} follow(s), removed tokens: {len(dead)}")


if __name__ == "__main__":
    main()
