"""Pre-selection of submitted tracks for the daily rotation (Dragan, 19.12.2026). Read-only test.

Takes the tracks residents sent in Mission Control ("Your Tracks", Firestore "tracks") and the old "Releases" Google Form
(MP3s in Drive), and measures each one: style (Essentia Discogs-EffNet, 400 Discogs styles), voice vs. instrumental,
danceability, loudness (EBU R128 integrated, range, true peak), clipping, real bandwidth (low-bitrate / lossy upscales),
stereo width, low end. Writes /tmp/track_review.json; the workflow encrypts it into the log. Nothing is changed anywhere."""
import json, os, re, subprocess, sys, tempfile, time
import numpy as np, requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request

BUCKET = os.environ.get("STORAGE_BUCKET", "isr-chat.firebasestorage.app")
GCS = "https://storage.googleapis.com"
RELEASE_SHEET_ID = "1b16ArX5u9X2S1AcnaXwpqeyPezieYm2Vgd9TyT8EPY0"
M = os.environ.get("MODELS", "/tmp/models")


def session():
    info = json.loads(os.environ["GCP_SA_KEY"])
    c = service_account.Credentials.from_service_account_info(info, scopes=[
        "https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/devstorage.read_only",
        "https://www.googleapis.com/auth/cloud-platform"])
    c.refresh(Request())
    s = requests.Session(); s.headers["Authorization"] = "Bearer " + c.token
    return s, info["project_id"]


def val(v):
    for k in ("stringValue", "integerValue", "booleanValue", "doubleValue", "timestampValue"):
        if k in v:
            return v[k]
    return None


def fs_get(s, base, path):
    r = s.get(f"{base}/{path}", timeout=30)
    return {k: val(v) for k, v in r.json().get("fields", {}).items()} if r.ok else {}


def fs_all(s, base, coll):
    out, tok = [], None
    while True:
        r = s.get(f"{base}/{coll}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=60); r.raise_for_status()
        j = r.json()
        out += [(d["name"].rsplit("/", 1)[1], {k: val(v) for k, v in d.get("fields", {}).items()}) for d in j.get("documents", [])]
        tok = j.get("nextPageToken")
        if not tok:
            return out


def drive_session(s, base):
    conf, priv = fs_get(s, base, "config/drive"), fs_get(s, base, "private/google")
    secret = os.environ.get("GOOGLE_OAUTH_SECRET", "").strip()
    if not (conf.get("clientId") and priv.get("refresh") and secret):
        return None
    r = requests.post("https://oauth2.googleapis.com/token", data={"refresh_token": priv["refresh"], "client_id": conf["clientId"],
                      "client_secret": secret, "grant_type": "refresh_token"}, timeout=30)
    if not r.ok:
        print("drive token failed", r.status_code); return None
    g = requests.Session(); g.headers["Authorization"] = "Bearer " + r.json()["access_token"]
    return g


def ffprobe(p):
    o = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration,bit_rate:stream=sample_rate,channels,codec_name,bit_rate",
                        "-of", "json", p], capture_output=True, text=True)
    j = json.loads(o.stdout or "{}"); st = (j.get("streams") or [{}])[0]; f = j.get("format") or {}
    return {"codec": st.get("codec_name"), "sr": int(st.get("sample_rate") or 0), "ch": int(st.get("channels") or 0),
            "kbps": round(int(st.get("bit_rate") or f.get("bit_rate") or 0) / 1000), "dur": round(float(f.get("duration") or 0))}


def loudness(p):
    e = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", p, "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True, text=True).stderr
    tail = e[e.rfind("Summary:"):]
    g = lambda k: float(m.group(1)) if (m := re.search(k + r":\s+(-?[\d.]+|-inf)", tail)) and m.group(1) != "-inf" else None
    return {"lufs": g("I"), "lra": g("LRA"), "tp": g("Peak")}


def decode(p, sr=44100):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-ac", "2", "-ar", str(sr), "-f", "f32le", "-"], capture_output=True).stdout
    a = np.frombuffer(raw, dtype=np.float32)
    return a.reshape(-1, 2) if a.size % 2 == 0 else a[:-1].reshape(-1, 2)


def signal_stats(x, sr=44100):
    mono = x.mean(1)
    n = 8192
    # spectrum over the middle 60 % (skips intros/outros)
    seg = mono[int(len(mono) * .2):int(len(mono) * .8)]
    hops = range(0, max(1, len(seg) - n), max(n, len(seg) // 300))
    win = np.hanning(n); spec = np.zeros(n // 2 + 1)
    for i in hops:
        f = seg[i:i + n]
        if len(f) == n:
            spec += np.abs(np.fft.rfft(f * win)) ** 2
    freqs = np.fft.rfftfreq(n, 1 / sr); db = 10 * np.log10(spec / spec.max() + 1e-20)
    ref = db[(freqs > 2000) & (freqs < 6000)].mean()
    above = freqs[(db > ref - 35) & (freqs > 8000)]
    cutoff = int(above.max()) if above.size else 8000
    band = lambda a, b: spec[(freqs >= a) & (freqs < b)].sum()
    tot = spec.sum() + 1e-20
    L, R = x[:, 0], x[:, 1]
    corr = float(np.corrcoef(L, R)[0, 1]) if L.std() > 0 and R.std() > 0 else 1.0
    side = float(((L - R) ** 2).mean() / (((L + R) ** 2).mean() + 1e-20))
    clip = int((np.abs(x) >= 0.999).sum())
    # crest factor in 3 s blocks (squashed masters ~< 8 dB)
    b = sr * 3; crest = []
    for i in range(0, len(mono) - b, b):
        f = mono[i:i + b]; rms = np.sqrt((f ** 2).mean())
        if rms > 1e-3:
            crest.append(20 * np.log10(np.abs(f).max() / rms))
    return {"cutoff_hz": cutoff, "sub_pct": round(100 * band(20, 60) / tot, 1), "bass_pct": round(100 * band(60, 250) / tot, 1),
            "mid_pct": round(100 * band(250, 4000) / tot, 1), "high_pct": round(100 * band(4000, 20000) / tot, 2),
            "stereo_corr": round(corr, 2), "side_ratio": round(side, 3), "clipped_samples": clip,
            "crest_db": round(float(np.median(crest)), 1) if crest else None}


class Models:
    def __init__(self):
        from essentia.standard import MonoLoader, TensorflowPredictEffnetDiscogs, TensorflowPredict2D, RhythmExtractor2013, KeyExtractor
        self.load = MonoLoader
        self.emb = TensorflowPredictEffnetDiscogs(graphFilename=f"{M}/discogs-effnet-bs64-1.pb", output="PartitionedCall:1")
        self.genre = TensorflowPredict2D(graphFilename=f"{M}/genre_discogs400-discogs-effnet-1.pb", input="serving_default_model_Placeholder", output="PartitionedCall:0")
        self.labels = json.load(open(f"{M}/genre_discogs400-discogs-effnet-1.json"))["classes"]
        self.heads = {}
        for name in ("voice_instrumental", "danceability", "mood_party", "mood_relaxed", "mood_aggressive", "approachability_regression", "engagement_regression"):
            p = f"{M}/{name}-discogs-effnet-1.pb"
            if os.path.exists(p):
                meta = json.load(open(p[:-3] + ".json"))
                out = "model/Softmax" if "regression" not in name else "model/Identity"
                self.heads[name] = (TensorflowPredict2D(graphFilename=p, output=out), meta.get("classes"))
        self.rhythm, self.key = RhythmExtractor2013(method="multifeature"), KeyExtractor()

    def run(self, p):
        a = self.load(filename=p, sampleRate=16000, resampleQuality=4)()
        e = self.emb(a)
        g = self.genre(e).mean(0)
        top = [(self.labels[i], round(float(g[i]), 3)) for i in np.argsort(-g)[:6]]
        out = {"styles": top}
        for name, (m, cls) in self.heads.items():
            v = m(e).mean(0)
            out[name] = round(float(v[0]), 3) if "regression" in name else {c: round(float(x), 3) for c, x in zip(cls, v)}
        if "voice_instrumental" in self.heads:  # share of ~3 s windows with singing/speech (mean alone hides full songs)
            m, cls = self.heads["voice_instrumental"]; v = m(e)[:, list(cls).index("voice")]
            out["voice_windows_pct"] = round(100 * float((v > 0.5).mean()), 1)
            out["voice_peak"] = round(float(np.percentile(v, 90)), 3)
        a44 = self.load(filename=p, sampleRate=44100)()
        bpm, *_ = self.rhythm(a44); k, scale, strength = self.key(a44)
        out.update(bpm=round(float(bpm), 1), key=f"{k} {scale}")
        return out


def intro_stats(x, sr=44100):
    """DJ intro check (Dragan: no radio edit = long beat-only start). Harmonic share per 2 s block (median-filter HPSS on
    the spectrogram); intro_beat_s = seconds from the start until the harmonic share first reaches 75 % of the track's median."""
    from scipy.ndimage import median_filter
    mono = x.mean(1)[: sr * 240]
    n, hop = 2048, 1024
    frames = np.lib.stride_tricks.sliding_window_view(mono, n)[::hop] * np.hanning(n)
    S = np.abs(np.fft.rfft(frames, axis=1)).T  # freq x time
    S = S[int(150 * n / sr):int(8000 * n / sr)]  # above kick and bass, where pads, chords and leads live
    H, P = median_filter(S, size=(1, 17)), median_filter(S, size=(17, 1))
    harm = (H ** 2 / (H ** 2 + P ** 2 + 1e-12) * S ** 2).sum(0) / ((S ** 2).sum(0) + 1e-12)
    per = int(2 * sr / hop); blocks = [float(harm[i:i + per].mean()) for i in range(0, len(harm) - per, per)]
    if not blocks:
        return {}
    med = float(np.median(blocks)); first = next((i for i, b in enumerate(blocks) if b >= med * 0.75), len(blocks))
    return {"intro_beat_s": 2 * first, "harm_first30": round(float(np.mean(blocks[:15])), 3), "harm_median": round(med, 3)}


def analyse(models, p):
    r = {**ffprobe(p), **loudness(p)}
    try:
        r.update(intro_stats(decode(p)))
    except Exception as ex:
        r["intro_error"] = str(ex)[:200]
    try:
        r.update(signal_stats(decode(p)))
    except Exception as ex:
        r["sig_error"] = str(ex)[:200]
    try:
        r.update(models.run(p))
    except Exception as ex:
        r["model_error"] = str(ex)[:200]
    return r


def main():
    s, project = session()
    base = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"
    models = Models()
    items = []
    for tid, t in fs_all(s, base, "tracks"):
        items.append({"src": "mc", "id": tid, "status": t.get("status"), "artist": t.get("artist") or t.get("name"), "name": t.get("name"),
                      "title": t.get("title"), "t": t.get("t"), "path": t.get("path"), "driveId": t.get("driveId"), "plays": t.get("plays"),
                      "releaseLink": t.get("releaseLink"), "masteredBy": t.get("masteredBy"), "rightsOk": t.get("rightsOk")})
    only_new = os.environ.get("ONLY_NEW") == "1"  # daily pre-selection: only tracks waiting for a decision
    if only_new:
        items = [x for x in items if x["status"] == "new"]
    g = drive_session(s, base)
    if g and not only_new:
        r = g.get(f"https://sheets.googleapis.com/v4/spreadsheets/{RELEASE_SHEET_ID}/values/A2:J400", timeout=30)
        if r.ok:
            for i, row in enumerate(r.json().get("values", []), start=2):
                row += [""] * (10 - len(row))
                if row[8]:
                    continue  # row written by the website (already in the list above)
                fid = (re.search(r"id=([\w-]+)", row[4]) or [None, None])[1]
                items.append({"src": "form", "id": f"row{i}", "status": "form", "artist": row[2].strip(), "title": row[3].strip(),
                              "t": row[0], "released": row[6], "label": row[7].strip(), "driveId": fid})
        else:
            print("release sheet", r.status_code)
    print(f"{len(items)} tracks to check")
    out = []
    with tempfile.TemporaryDirectory() as d:
        for n, it in enumerate(items, 1):
            p = os.path.join(d, "a")
            try:
                if it.get("path"):
                    r = s.get(f"{GCS}/storage/v1/b/{BUCKET}/o/{requests.utils.quote(it['path'], safe='')}", params={"alt": "media"}, timeout=300)
                elif it.get("driveId") and g:
                    r = g.get(f"https://www.googleapis.com/drive/v3/files/{it['driveId']}", params={"alt": "media"}, timeout=300)
                else:
                    it["error"] = "no file"; out.append(it); continue
                if not r.ok:
                    it["error"] = f"download {r.status_code}"; out.append(it); continue
                open(p, "wb").write(r.content)
                t0 = time.time(); it.update(analyse(models, p)); it["secs"] = round(time.time() - t0)
            except Exception as ex:
                it["error"] = str(ex)[:200]
            print(f"{n}/{len(items)} {it.get('src')} {it.get('status')} {it.get('secs', '-')}s {it.get('error', '')}")
            out.append(it)
    json.dump({"created": time.strftime("%Y-%m-%d %H:%M:%S"), "tracks": out}, open("/tmp/track_review.json", "w"))


if __name__ == "__main__":
    sys.exit(main())
