"""Residents' tracks in the daily rotation (Firestore "tracks", tab "Your Tracks"), run inside the calendar sync loop.

poll(): about once a minute asks Radio King's public widget API what is playing right now. When it is a track with status
"rotation" (same title, and the DJ name in the artist when several tracks share a title), the resident gets the "your track
is on air" email (portal/track-mail.js, texts editable on the admin page, config/trackMail) and the track's play count goes up.
Every play is mailed once (Radio King's start time of the play is remembered).

run(): every 5 minutes, takes out the tracks of residents whose login is gone or blocked: tracks in rotation become "ended"
(the admin page lists them to delete at Radio King), everything else is removed; the audio files are deleted from Firebase."""
import datetime as dt, os, re, time, unicodedata
import requests
from paypal_donations import FS, render, SITE

RK = os.environ.get("RK_API", "https://api.radioking.io/widget/radio/ibiza-stardust-radio-1/track/")
BUCKET = os.environ.get("STORAGE_BUCKET", "isr-chat.firebasestorage.app")
GCS = os.environ.get("GCS_BASE", "https://storage.googleapis.com")
_cache = {"t": 0, "tracks": []}


def key(x):
    x = unicodedata.normalize("NFKD", str(x or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", x)


def djkey(x):
    k = key(x)
    return re.sub(r"^dj", "", k) or k


def match(tracks, title, artist):
    """The rotation track Radio King is playing, or None."""
    t, a = key(title), djkey(artist)
    hits = [(i, x) for i, x in tracks if t and key(x.get("title")) == t]
    if len(hits) > 1:
        hits = [h for h in hits if djkey(h[1].get("name")) and djkey(h[1].get("name")) in a] or hits[:0]
    return hits[0] if len(hits) == 1 else None


def poll(s, project, now=None):
    fs = FS(s, project)
    if time.time() - _cache["t"] > 240:  # the list of tracks in rotation changes rarely
        _cache["tracks"], _cache["t"] = fs.query("tracks", "status", "rotation"), time.time()
    if not _cache["tracks"]:
        return "track plays: none in rotation"
    r = requests.get(RK + "current", timeout=20)
    r.raise_for_status()
    cur = r.json() or {}
    title, artist = cur.get("title") or "", " ".join(x for x in str(cur.get("artist") or "").split("\u0000") if x)
    started = cur.get("started_at") or ""
    hit = match(_cache["tracks"], title, artist)
    if not hit or not started:
        return "track plays: no rotation track on air"
    tid, x = hit
    fresh = fs.get(f"tracks/{tid}") or {}
    if fresh.get("status") != "rotation" or fresh.get("lastPlayStart") == started:
        return "track plays: already counted"
    now = now or dt.datetime.now(dt.timezone.utc)
    plays = int(float(fresh.get("plays") or 0)) + 1
    fs.set(f"tracks/{tid}", {"lastPlayStart": started, "lastPlayedAt": now, "plays": plays})  # first: never two mails for one play
    x.update(lastPlayStart=started, plays=plays)
    acc = fs.get(f"access/{fresh.get('uid')}") or {}
    if acc.get("email") and not acc.get("disabled"):
        cfg = fs.get("config/trackMail") or {}
        fs.add("mail", {"to": acc["email"], "kind": "track-play", "t": now, "message": render(
            "trackPlay", cfg=cfg, name=fresh.get("name"), title=fresh.get("title"), site=SITE, cover=fresh.get("coverUrl") or "", plays=plays)})
    return f"track plays: {fresh.get('title')} by {fresh.get('name')} on air, play {plays}"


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
