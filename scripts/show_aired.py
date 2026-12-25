"""Notes when a show ticked for Mixcloud/SoundCloud (shows/{id}.pubOpen, resident area) is really on air, because only mixes
that aired on ISR may go on these channels (Dragan 10.12.2026). Runs about once a minute in the calendar sync loop.

ISR's tagger names every resident set "<DJ name> - RESIDENT DJ" / "<show title>", and Radio King's public widget API says what
is playing. When title and DJ fit, the show gets airedAt; archive_drive.from_shows then publishes it. A repeat of an older
show in the DJ's slot has another title and therefore never counts."""
import datetime as dt, time
import requests
from archive_drive import air_start
from paypal_donations import FS
from track_plays import RK, artist_of, when

_cache = {"t": 0, "shows": []}
EARLY = dt.timedelta(days=3)      # DJs sometimes enter a later day than the show airs; a week ahead is another show
SLOT = dt.timedelta(minutes=70)


def norm(x):
    """Letters and digits only, any alphabet."""
    return "".join(c for c in str(x or "").casefold() if c.isalnum())


def same_title(a, b):
    a, b = norm(a), norm(b)
    return bool(a) and (a == b or min(len(a), len(b)) >= 12 and (a.startswith(b) or b.startswith(a)))  # cut off by a player


def match(shows, title, artist, start):
    """The show on air, or None. The DJ's name must fit, or the show is in its own slot (the calendar name can differ)."""
    a, hits = norm(artist), []
    for sid, sh in shows:
        at = air_start(sh)
        if not at or sh.get("airedAt") or not same_title(sh.get("title"), title) or start < at - EARLY:
            continue
        dj = norm(sh.get("name"))
        if (dj and dj in a) or abs(start - at) < SLOT:
            hits.append((abs(start - at), sid, sh))
    return min(hits, key=lambda h: h[0])[1:] if hits else None


def poll(s, project):
    fs = FS(s, project)
    if time.time() - _cache["t"] > 240:
        _cache["shows"], _cache["t"] = fs.query("shows", "pubOpen", True), time.time()
    if not any(not sh.get("airedAt") for _, sh in _cache["shows"]):
        return "show aired: nothing new"
    r = requests.get(RK + "current", timeout=20); r.raise_for_status()
    cur = r.json() or {}
    if not cur.get("started_at"):
        return "show aired: nothing new"
    start = when(cur["started_at"])
    if start.tzinfo is None:
        start = start.replace(tzinfo=dt.timezone.utc)
    hit = match(_cache["shows"], cur.get("title"), artist_of(cur), start)
    if not hit:
        return "show aired: nothing new"
    sid, sh = hit
    fs.set(f"shows/{sid}", {"airedAt": start}); sh["airedAt"] = start.isoformat()
    return f"show aired: {sh.get('name')} - {sh.get('title')}"
