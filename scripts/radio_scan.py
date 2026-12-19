"""24-hour scan of ISR's daily rotation (Dragan, 19.12.2026): learns what single tracks Dragan plays, to pre-select
submitted tracks the same way. Read-only. Shows (artist "... - RESIDENT DJ" / "... - GUEST SHOW", or longer than 15 min)
and jingles (under 100 s) are skipped.

record SECONDS: records the public stream in 10-minute pieces and notes every track Radio King's widget API reports.
analyse: cuts each fully recorded single track out of the recording and measures it like scripts/track_review.py
(style, singing, intro, loudness ...). Result: /tmp/radio_scan.json (the workflow encrypts it into the log)."""
import datetime as dt, glob, json, os, subprocess, sys, time
import requests

API = "https://api.radioking.io/widget/radio/ibiza-stardust-radio-1/track/current"
STREAM = "https://play.radioking.io/ibiza-stardust-radio-1"
D = "/tmp/scan"


def is_show(t):
    a = f"{t.get('artist') or ''} {t.get('title') or ''}".upper()
    return "RESIDENT DJ" in a or "GUEST SHOW" in a or (t.get("duration") or 0) > 900


def record(secs):
    os.makedirs(D, exist_ok=True)
    t0 = time.time()
    ff = subprocess.Popen(["ffmpeg", "-hide_banner", "-loglevel", "error", "-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "30",
                           "-i", STREAM, "-c:a", "libmp3lame", "-b:a", "192k", "-f", "segment", "-segment_time", "600", "-strftime", "1", f"{D}/seg-%Y%m%d%H%M%S.mp3"])
    log, last = open(f"{D}/tracks.jsonl", "a"), None
    while time.time() - t0 < secs:
        try:
            c = requests.get(API, timeout=15).json() or {}
            if c.get("started_at") and c.get("started_at") != last:
                last = c["started_at"]
                c["seen_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
                log.write(json.dumps(c) + "\n"); log.flush()
                print("now:", c.get("artist"), "-", c.get("title"), "show" if is_show(c) else "")
        except Exception as ex:
            print("api", ex)
        if ff.poll() is not None:  # stream dropped: start again
            print("ffmpeg ended, restarting"); return record(secs - (time.time() - t0))
        time.sleep(15)
    ff.terminate(); ff.wait(30)


def when(s):
    return dt.datetime.fromisoformat(str(s).replace("Z", "+00:00"))


def analyse():
    sys.path.insert(0, os.path.dirname(__file__))
    from track_review import Models, analyse as measure
    segs = []
    for f in sorted(glob.glob(f"{D}/seg-*.mp3")):
        start = dt.datetime.strptime(os.path.basename(f)[4:18], "%Y%m%d%H%M%S").replace(tzinfo=dt.timezone.utc)
        dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], capture_output=True, text=True).stdout or 0)
        segs.append((start, dur, f))
    rows = [json.loads(l) for l in open(f"{D}/tracks.jsonl")] if os.path.exists(f"{D}/tracks.jsonl") else []
    models, out, seen = Models(), [], set()
    for i, t in enumerate(rows):
        key = (t.get("artist"), t.get("title"))
        if is_show(t) or key in seen:
            continue
        a, b = when(t["started_at"]), when(t["end_at"]) if t.get("end_at") else (when(rows[i + 1]["started_at"]) if i + 1 < len(rows) else None)
        if not b or (b - a).total_seconds() < 100:
            continue
        cover = [s for s in segs if s[0] <= a + dt.timedelta(seconds=5) and s[0] + dt.timedelta(seconds=s[1]) >= b - dt.timedelta(seconds=5)]
        parts = [s for s in segs if s[0] < b and s[0] + dt.timedelta(seconds=s[1]) > a]
        if not parts or parts[0][0] > a + dt.timedelta(seconds=5) or parts[-1][0] + dt.timedelta(seconds=parts[-1][1]) < b - dt.timedelta(seconds=5):
            continue  # not fully recorded
        lst = f"{D}/list.txt"; open(lst, "w").write("".join(f"file '{s[2]}'\n" for s in parts))
        clip = f"{D}/clip.mp3"
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", lst, "-ss", str((a - parts[0][0]).total_seconds() + 4),
                        "-t", str((b - a).total_seconds()), "-c", "copy", clip], check=False)
        try:
            r = measure(models, clip)
        except Exception as ex:
            r = {"error": str(ex)[:200]}
        r.update(artist=t.get("artist"), title=t.get("title"), started_at=t["started_at"], rk_duration=t.get("duration"))
        out.append(r); seen.add(key)
        print(len(out), t.get("artist"), "-", t.get("title"), r.get("voice_windows_pct"), r.get("intro_beat_s"))
    json.dump({"created": time.strftime("%Y-%m-%d %H:%M:%S"), "plays": len(rows), "tracks": out}, open("/tmp/radio_scan.json", "w"))


if __name__ == "__main__":
    record(int(sys.argv[2])) if sys.argv[1] == "record" else analyse()
