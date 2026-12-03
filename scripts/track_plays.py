"""Residents' tracks in the daily rotation (Firestore "tracks", tab "Your Tracks"), run inside the calendar sync loop.

poll(): about once a minute reads Radio King's public widget API: what is on air (counts the plays of tracks with status
"rotation", matched by title, the DJ name decides when several tracks share a title) and the queue of the next tracks.
About 90 minutes before a rotation track plays, the resident gets the "your track plays today at …" email (portal/track-mail.js,
texts editable on the admin page, config/trackMail), at most one email per resident a week (trackMails/{uid}). When the queue
doesn't reach that far ahead, the email goes as soon as the track shows up in it (but not later than 10 minutes before).

run(): every 5 minutes, takes out the tracks of residents whose login is gone or blocked: tracks in rotation become "ended"
(the admin page lists them to delete at Radio King), everything else is removed; the audio files are deleted from Firebase."""
import datetime as dt, os, re, time, unicodedata
import requests
from zoneinfo import ZoneInfo
from paypal_donations import FS, render, SITE

RK = os.environ.get("RK_API", "https://api.radioking.io/widget/radio/ibiza-stardust-radio-1/track/")
BUCKET = os.environ.get("STORAGE_BUCKET", "isr-chat.firebasestorage.app")
GCS = os.environ.get("GCS_BASE", "https://storage.googleapis.com")
TZ = ZoneInfo("Europe/Madrid")
LEAD, MIN_AHEAD, WEEK = dt.timedelta(minutes=90), dt.timedelta(minutes=10), dt.timedelta(days=7)
QUEUE = 100  # how many upcoming tracks to read from Radio King's queue
_cache = {"t": 0, "tracks": []}


def key(x):
    x = unicodedata.normalize("NFKD", str(x or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", x)


def djkey(x):
    k = key(x)
    return re.sub(r"^dj", "", k) or k


def artist_of(t):
    return " ".join(x for x in str(t.get("artist") or "").split("\u0000") if x)


def match(tracks, title, artist):
    """The rotation track Radio King is playing, or None."""
    t, a = key(title), djkey(artist)
    hits = [(i, x) for i, x in tracks if t and key(x.get("title")) == t]
    if len(hits) > 1:
        who = lambda x: djkey(x.get("artist") or x.get("name"))
        hits = [h for h in hits if who(h[1]) and who(h[1]) in a] or hits[:0]
    return hits[0] if len(hits) == 1 else None


def when(iso):
    return dt.datetime.fromisoformat(str(iso).replace("Z", "+00:00"))


def poll(s, project, now=None):
    fs = FS(s, project)
    if time.time() - _cache["t"] > 240:  # the list of tracks in rotation changes rarely
        _cache["tracks"], _cache["t"] = fs.query("tracks", "status", "rotation"), time.time()
    if not _cache["tracks"]:
        return "track plays: none in rotation"
    now = now or dt.datetime.now(dt.timezone.utc)
    out = []
    # 1. count plays (what is on air right now)
    r = requests.get(RK + "current", timeout=20); r.raise_for_status()
    cur = r.json() or {}
    hit = match(_cache["tracks"], cur.get("title"), artist_of(cur))
    if hit and cur.get("started_at"):
        tid, x = hit
        fresh = fs.get(f"tracks/{tid}") or {}
        if fresh.get("status") == "rotation" and fresh.get("lastPlayStart") != cur["started_at"]:
            plays = int(float(fresh.get("plays") or 0)) + 1
            fs.set(f"tracks/{tid}", {"lastPlayStart": cur["started_at"], "lastPlayedAt": now, "plays": plays})
            x.update(lastPlayStart=cur["started_at"], plays=plays)
            out.append(f"{fresh.get('title')} by {fresh.get('name')} on air, play {plays}")
    # 2. about 90 minutes before a play: one email, at most one per DJ a week (Radio King's queue of the next tracks)
    r = requests.get(RK + "next", params={"limit": QUEUE}, timeout=20); r.raise_for_status()
    for t in r.json() or []:
        hit = match(_cache["tracks"], t.get("title"), artist_of(t))
        if not hit or not t.get("started_at"):
            continue
        start = when(t["started_at"])
        if not (now + MIN_AHEAD < start <= now + LEAD):
            continue
        tid, x = hit
        uid = x.get("uid")
        log = fs.get(f"trackMails/{uid}") or {}
        if log.get("at") and now - when(log["at"]) < WEEK:
            continue
        fresh = fs.get(f"tracks/{tid}") or {}
        acc = fs.get(f"access/{uid}") or {}
        if fresh.get("status") != "rotation" or not acc.get("email") or acc.get("disabled"):
            continue
        fs.set(f"trackMails/{uid}", {"at": now, "track": tid, "start": t["started_at"]})  # first: never two mails
        hm = start.astimezone(TZ).strftime("%H:%M")
        cfg = fs.get("config/trackMail") or {}
        fs.add("mail", {"to": acc["email"], "kind": "track-soon", "t": now, "message": render(
            "trackSoon", cfg=cfg, name=fresh.get("name"), title=fresh.get("title"), site=SITE, cover=fresh.get("coverUrl") or "",
            time=hm, plays=int(float(fresh.get("plays") or 0)))})
        fs.set(f"tracks/{tid}", {"lastMailAt": now, "lastMailFor": t["started_at"]})
        out.append(f"mail to {fresh.get('name')}: {fresh.get('title')} at {hm}")
    return "track plays: " + ("; ".join(out) or "nothing new")


def delete_file(s, path):
    if not path:
        return
    r = s.delete(f"{GCS}/storage/v1/b/{BUCKET}/o/{requests.utils.quote(path, safe='')}", timeout=30)
    if r.status_code not in (200, 204, 404):
        print("could not delete", path, r.status_code)


def run(s, project):
    fs = FS(s, project)
    now = dt.datetime.now(dt.timezone.utc)
    ended = removed = 0
    access = {}
    for st in ("new", "approved", "rotation"):
        for tid, x in fs.query("tracks", "status", st):
            uid = x.get("uid")
            if uid not in access:
                access[uid] = fs.get(f"access/{uid}") if uid else None
            a = access[uid]
            if a and not a.get("disabled"):
                continue
            # residency over: out of the rotation, files gone
            delete_file(s, x.get("path"))
            if st == "rotation" or x.get("driveId"):
                fs.set(f"tracks/{tid}", {"status": "ended", "path": "", "endedAt": now, "endedBy": "sync"}); ended += 1
            else:
                delete_file(s, x.get("coverPath"))
                fs.set(f"tracks/{tid}", {"status": "removed", "path": "", "coverPath": "", "endedAt": now, "endedBy": "sync"}); removed += 1
    if ended or removed:
        _cache["t"] = 0
    return f"tracks: {ended} out of rotation, {removed} removed (residency ended)"
