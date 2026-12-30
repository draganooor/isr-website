"""Notes when a show uploaded in Mission Control is really on air (shows/{id}.airedAt). Runs about once a minute in the
calendar sync loop. The show archive (mixcloud_archive.site_shows) and the uploads to Mixcloud/SoundCloud the DJ ticked
(archive_drive.from_shows; only mixes that aired on ISR may go there, Dragan 10.12.2026) both wait for it. Nobody marks shows
as "Programmiert" by hand any more, so this is the only sign that a show aired.

ISR's tagger names every resident set "<DJ name> - RESIDENT DJ" / "<show title>", and Radio King's public widget API says what
is playing and what the last 10 titles were. When title and DJ fit, the show gets airedAt. A repeat of an older show in the
DJ's slot has another title and therefore never counts."""
import datetime as dt, time
import requests
from archive_drive import air_start
from audio_check import held
from paypal_donations import FS, _enc, _val
from track_plays import RK, artist_of, when

_cache = {"t": 0, "shows": []}
REFRESH = 600                     # seconds the list of shows is reused
BACK = 45                         # days a show can air later than the day the DJ entered
EARLY = dt.timedelta(days=3)      # DJs sometimes enter a later day than the show airs; a week ahead is another show
SLOT = dt.timedelta(minutes=70)
# Mission Control shows that aired before this check existed: {Drive id of the mix: start}. Taken from the check of the
# programmed days at Radio King (verify_slots.py on the server) after the last changes of each day. Not in the list because
# they didn't air: John Alenca EP.18 (19.12., a repeat ran) and Danilo Milosevic Ep.3 (22.12., no slot in the calendar).
BEFORE = {
    "1kHu2d3rlfr0FANDSnizhYn9NdcVCLIiJ": "2026-12-22T19:00:03+01:00",  # LenardJ
    "1WgCTZm1uNcnKvM8SVd1KOqrkjCUKlYSe": "2026-12-22T20:00:07+01:00",  # DJ SABsonic
    "1A8os9mfLkbKqjJU4pFTUxLOGoZR0trZO": "2026-12-23T21:59:29+01:00",  # Amaro
    "16keg-3LqMR2lkEgHVIiK8Y63DQY21QL-": "2026-12-24T03:00:04+01:00",  # DJ Scratch
    "1re4ZQqYVjLnuPx06Og7iFgF2s6XkLC57": "2026-12-24T10:00:15+01:00",  # Andreas Fischer
    "1z_g6ONIZToOVtOAiI6KPAoIr3aC8vsCn": "2026-12-24T12:00:06+01:00",  # Joven Peterson
    "1jEiMeeWPkgHM8YpWZxMko0wGhtb-nWVo": "2026-12-24T16:00:33+01:00",  # Ed Smyth
    "1A0QiYZEpdrfIcZGwpCBiaZROBbdAmedy": "2026-12-24T17:00:18+01:00",  # Sir Phelentine
    "1XkSKWlBz20yvYJN0yBT5sELPiDnwtGJT": "2026-12-24T18:00:22+01:00",  # Dj LeniWave
    "1sc-3YMXEl34IclCyGsM5UFUHyVA_h5H1": "2026-12-24T19:59:41+01:00",  # SOULJAN
    "1ywlh0BuxQkSnKdQ6CQcx5w4gVCSzMsUX": "2026-12-24T20:59:48+01:00",  # DJ Akoj
    "1TyOOJogvpjdYwhRStyjVnlYcAn7Zjpyd": "2026-12-24T21:59:58+01:00",  # DJ IPerformer
    "1-GfDyV7jghbJTNWEAmejX5uXpZwp_FuU": "2026-12-24T23:00:08+01:00",  # STAS
    "1aHyVcDccil0puQaGZle019VE21bCLXCL": "2026-12-25T13:00:29+01:00",  # ROGGEN
}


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


def upcoming(fs):
    """The shows from Mission Control that may still air: entered for BACK days ago or later, without airedAt."""
    since = (dt.date.today() - dt.timedelta(days=BACK)).isoformat()
    q = {"structuredQuery": {"from": [{"collectionId": "shows"}], "where": {"fieldFilter": {
        "field": {"fieldPath": "airDate"}, "op": "GREATER_THAN_OR_EQUAL", "value": _enc(since)}}}}
    r = fs.s.post(fs.base + ":runQuery", json=q, timeout=30); r.raise_for_status()
    out = [(d["document"]["name"].rsplit("/", 1)[1], {k: _val(v) for k, v in d["document"].get("fields", {}).items()})
           for d in r.json() if d.get("document")]
    return [(sid, sh) for sid, sh in out if sh.get("status") in ("new", "done") and not sh.get("airedAt") and not held(sh)]  # "form": old form


def poll(s, project):
    fs, found = FS(s, project), []

    def note(sid, sh, start):
        fs.set(f"shows/{sid}", {"airedAt": start}); sh["airedAt"] = start.isoformat()
        found.append(f"{sh.get('name')} - {sh.get('title')}")

    fresh = time.time() - _cache["t"] > REFRESH
    if fresh:
        _cache["shows"], _cache["t"] = upcoming(fs), time.time()
        for sid, sh in _cache["shows"]:
            if sh.get("driveId") in BEFORE:
                note(sid, sh, dt.datetime.fromisoformat(BEFORE[sh["driveId"]]))
    if any(not sh.get("airedAt") for _, sh in _cache["shows"]):
        # what is on now, and now and then the last 10 titles, so that a pause of this job misses nothing
        played = [requests.get(RK + "current", timeout=20)]
        if fresh:
            played.append(requests.get(RK + "ckoi", params={"limit": 10}, timeout=20))
        for r in played:
            r.raise_for_status()
            cur = r.json() or []
            for x in cur if isinstance(cur, list) else [cur]:
                if not x.get("started_at"):
                    continue
                start = when(x["started_at"])
                if start.tzinfo is None:
                    start = start.replace(tzinfo=dt.timezone.utc)
                hit = match(_cache["shows"], x.get("title"), artist_of(x), start)
                if hit:
                    note(*hit, start)
    return "show aired: " + ("; ".join(found) or "nothing new")
