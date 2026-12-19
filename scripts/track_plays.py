"""Residents' tracks in the daily rotation (Firestore "tracks", tab "Your Tracks"), run inside the calendar sync loop.

poll(): about once a minute asks Radio King's public widget API what is on air. When it is a track with status "rotation"
(matched by title; the artist decides when several tracks share a title), the play's start time is added to the track's
playLog and the play count goes up. The resident sees every play with date and time under the track in "Your Tracks".
No emails are sent for plays.

run(): every 5 minutes, takes out the tracks of residents whose login is gone or blocked: tracks in rotation become "ended"
(the admin page lists them to delete at Radio King), everything else is removed; the audio files are deleted from Firebase."""
import datetime as dt, os, re, time, unicodedata
import requests
from paypal_donations import FS

RK = os.environ.get("RK_API", "https://api.radioking.io/widget/radio/ibiza-stardust-radio-1/track/")
BUCKET = os.environ.get("STORAGE_BUCKET", "isr-chat.firebasestorage.app")
GCS = os.environ.get("GCS_BASE", "https://storage.googleapis.com")
KEEP = 500  # plays kept per track (shown in the resident area)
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
        # "approved" too: Claude's uploader on the server puts accepted tracks into Radio King's folder "Music" by itself;
        # the first time one is on air it moves to "rotation" here, so nobody has to tap "In Rotation" (Dragan, 19.12.2026)
        _cache["tracks"], _cache["t"] = fs.query("tracks", "status", "rotation") + fs.query("tracks", "status", "approved"), time.time()
    if not _cache["tracks"]:
        return "track plays: none in rotation"
    r = requests.get(RK + "current", timeout=20); r.raise_for_status()
    cur = r.json() or {}
    hit = match(_cache["tracks"], cur.get("title"), artist_of(cur))
    if not hit or not cur.get("started_at"):
        return "track plays: nothing new"
    tid, x = hit
    fresh = fs.get(f"tracks/{tid}") or {}
    if fresh.get("status") not in ("rotation", "approved") or fresh.get("lastPlayStart") == cur["started_at"]:
        return "track plays: nothing new"
    start = when(cur["started_at"])
    if fresh.get("status") == "approved":  # first play: it is in the rotation now (same as "In Rotation ✓" on the admin page)
        moved = {"status": "rotation", "rotationAt": start, "rotationBy": "radioking"}
        if fresh.get("driveLink") and fresh.get("path"):  # the copy in Drive stays, the upload in Firebase goes
            delete_file(fs.s, fresh["path"]); moved["path"] = ""
        fs.set(f"tracks/{tid}", moved); x.update(status="rotation")
    # every play, shown with date and time under the track in "Your Tracks"
    log = [when(v) if isinstance(v, str) else v for v in (fresh.get("playLog") or []) if v][-(KEEP - 1):] + [start]
    plays = int(float(fresh.get("plays") or 0)) + 1
    fs.set(f"tracks/{tid}", {"lastPlayStart": cur["started_at"], "lastPlayedAt": start, "plays": plays, "playLog": log})
    x.update(lastPlayStart=cur["started_at"], plays=plays)
    return f"track plays: {fresh.get('title')} by {fresh.get('artist') or fresh.get('name')} on air, play {plays}"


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
