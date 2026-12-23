"""Automatic first look at every photo residents upload under "Your page" in Mission Control (up to 5 each,
Dragan 16.12.2026), so ISR only has to pick by hand where the machine is unsure.

Poster rule (Dragan 14.12.2026): posters only with a very good real portrait. A photo passes ("ok") when
- a face is found (no logo, graphic, cover, landscape or back view),
- the face is big enough to be a portrait (not a far-away crowd shot),
- there is room above the head (headroom, the poster bar and logo need space; heads must never be cut off),
- the face is sharp and not too dark or blown out,
- the photo is big enough for a 1080x1350 poster.
Verdict "v": "ok" (used for posters without anyone looking), "check" (the machine is unsure: soft focus, small, little
headroom, small face; ISR decides in the admin tab "Fotos") or "no" (no face at all, or far too small).
Since Dragan's model photos (19.12.2026) also: close-up, head turned away, busy background -> "check".
Limits were tuned on ISR's own photos (16.12.2026): a professional shot with a soft face (focus on the hand) only gets
"check", because Dragan does use such photos.

Writes photo-quality.json: {photo URL: {"v": "ok"|"check"|"no", "why": [German reasons], "w", "h", "face", "sharp", "busy"}}.
"score" (0-100, sharpness, size, face size) ranks a resident's photos. The admin page (tab "Fotos") shows it next to each
photo; ISR's own choice there always wins (photoPicks/{slug}: "ok", "no" or "top").
Posters (scripts/archive_drive.py): only the very best photo (Dragan 16.12.2026: "we want the best possible quality, the
sharpest, most professional photos", the 5 uploads are there to pick from). Photos ISR marked "top" rotate; without a
"top" mark the approved photo with the highest score is used, alone.

  python scripts/photo_quality.py            # new photos only
  python scripts/photo_quality.py --all      # every photo again
  python scripts/photo_quality.py --check    # exit 1 if there are new photos (no OpenCV needed)
  python scripts/photo_quality.py --try a.jpg b.jpg   # print the verdict for local files (to tune the limits)
"""
import json, os, sys, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import face_focus  # noqa: E402  (same YuNet face finder the website crop uses)

ROOT = face_focus.ROOT
OUT = os.path.join(ROOT, "photo-quality.json")

MIN_SIDE, TINY = 1000, 600  # px of the shorter side; the poster is 1080 wide (below TINY: "no")
# Dragan's model photos (19.12.2026, /mnt/project-files/resident-fotos-post/): studio portraits, upper body, calm plain
# background, face sharp and well lit, looking into the camera. Measured: face 0.17-0.23 of the height, busy <= 0.025.
MIN_FACE = 0.10      # face height as part of the photo height: smaller = snapshot at the decks, not a portrait
MAX_FACE = 0.38      # bigger = close-up (Newman 19.12.2026: "zu sehr Close-up")
MAX_TURN = 0.30      # nose off the middle of the eyes, in eye distances: head turned away
MAX_BUSY = 0.06      # edge share outside the face: busy background (club, crowd, street)
MIN_HEADROOM = 0.0   # room above the top of the head (estimated) as part of the photo height
MIN_SHARP = 40       # variance of the Laplacian on the face, scaled to 128 px face height
DARK, BRIGHT = 45, 225


def gallery():
    """Every photo residents uploaded under "Your page": pages/{slug}.photos plus the page photo (photoUrl)."""
    c = json.load(open(os.path.join(ROOT, "chat-config.json"), encoding="utf-8"))["firebase"]
    url = f"https://firestore.googleapis.com/v1/projects/{c['projectId']}/databases/(default)/documents/pages?pageSize=500&key={c['apiKey']}"
    docs = json.load(urllib.request.urlopen(url, timeout=30)).get("documents", [])
    out = []
    for d in docs:
        f = d.get("fields", {})
        urls = [v.get("stringValue", "") for v in f.get("photos", {}).get("arrayValue", {}).get("values", [])]
        urls.append(f.get("photoUrl", {}).get("stringValue", ""))
        out += [u for u in urls if u.startswith("https://firebasestorage.googleapis.com/")]
    return list(dict.fromkeys(out))


def judge(img):
    import cv2, numpy as np
    H, W = img.shape[:2]
    why, res, hard = [], {"w": W, "h": H}, False
    if min(W, H) < MIN_SIDE:
        why.append(f"klein ({W}×{H} px)"); hard = min(W, H) < TINY
    faces = None
    best = None
    for size in (1024, 640, 320):
        fs, w, h = face_focus.faces_at(img, size)
        fs = [f for f in fs if min(f[2], f[3]) >= 0.04 * min(w, h)]
        if fs and (best is None or max(f[4] for f in fs) > max(f[4] for f in best[0])):
            best = (fs, w, h)
    if best is None:
        why.append("kein Gesicht erkannt (Grafik, Logo, Rückenansicht?)")
        res.update(v="no", why=why, face=0, sharp=0, busy=0, score=0)
        return res
    fs, w, h = best
    f = max(fs, key=lambda x: x[2] * x[3])
    k = W / w
    x, y, fw, fh = [round(v * k) for v in f[:4]]
    res["face"] = round(fh / H, 3)
    if fh / H < MIN_FACE:
        why.append("Gesicht klein (Schnappschuss/Pult?)")
    elif fh / H > MAX_FACE:
        why.append("Close-up, zu nah")
    # looking into the camera: the nose sits between the eyes (Dragan's examples 19.12.2026 all look straight at us)
    if len(f) >= 15:
        ex = (f[5] + f[7]) / 2; ed = abs(f[7] - f[5]) or 1
        res["turn"] = round(abs(f[9] - ex) / ed, 2)
        if res["turn"] > MAX_TURN:
            why.append("Blick nicht in die Kamera / Profil")
    top = y - 0.45 * fh  # YuNet's box starts at the brows; the hair line sits about half a face higher
    if top / H < MIN_HEADROOM:
        why.append("wenig/kein Platz über dem Kopf")
    x0, y0, x1, y1 = max(x, 0), max(y, 0), min(x + fw, W), min(y + fh, H)
    crop = cv2.cvtColor(img[y0:y1, x0:x1], cv2.COLOR_BGR2GRAY) if x1 > x0 and y1 > y0 else None
    if crop is None or crop.size == 0:
        why.append("Gesicht nicht auswertbar")
        res.update(v="no", why=why, sharp=0, busy=0, score=0)
        return res
    crop = cv2.resize(crop, (max(1, round(crop.shape[1] * 128 / crop.shape[0])), 128), interpolation=cv2.INTER_AREA if crop.shape[0] > 128 else cv2.INTER_CUBIC)
    sharp = float(cv2.Laplacian(crop, cv2.CV_64F).var())
    res["sharp"] = round(sharp)
    if sharp < MIN_SHARP:
        why.append("Gesicht unscharf")
    light = float(crop.mean())
    if light < DARK:
        why.append("Gesicht zu dunkel")
    elif light > BRIGHT:
        why.append("Gesicht überbelichtet")
    # busy background: share of edge pixels outside the face, on a 512 px copy (only a note, never a reason to fail)
    g = cv2.cvtColor(cv2.resize(img, (512, round(512 * H / W))), cv2.COLOR_BGR2GRAY)
    e = cv2.Canny(g, 80, 160) > 0
    s = 512 / W
    e[max(0, round(y0 * s) - 20):round(y1 * s) + 60, max(0, round(x0 * s) - 20):round(x1 * s) + 20] = False
    res["busy"] = round(float(e.mean()), 3)
    if res["busy"] > MAX_BUSY:
        why.append("Hintergrund unruhig")
    res["v"] = "no" if hard else "check" if why else "ok"
    # quality score 0-100 to find the single best photo (Dragan 16.12.2026: only the sharpest, most professional photo goes
    # on the posters, even when the others are good too): sharpness counts most, then size, then a portrait-like face size
    import math
    res["score"] = round(100 * (0.5 * min(1.0, math.log10(max(sharp, 1.0)) / 3) + 0.3 * min(1.0, min(W, H) / 2000)
                               + 0.2 * (1.0 if 0.12 <= res["face"] <= 0.5 else 0.6)) - (15 if res["busy"] > 0.12 else 0))
    res["why"] = why
    return res


def main():
    if "--try" in sys.argv:
        import cv2
        for p in sys.argv[sys.argv.index("--try") + 1:]:
            print(p, json.dumps(judge(cv2.imread(p)), ensure_ascii=False))
        return
    try:
        srcs = gallery()
    except Exception as e:
        print("pages not readable:", e); return
    old = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}
    todo = srcs if "--all" in sys.argv else [s for s in srcs if s not in old]
    if "--check" in sys.argv:
        print(len(todo), "new photo(s)"); sys.exit(1 if todo else 0)
    out = {s: old[s] for s in srcs if s in old}  # deleted photos drop out
    for s in todo:
        try:
            img = face_focus.load(s)
            out[s] = judge(img) if img is not None else {"v": "no", "why": ["Datei nicht lesbar"]}
        except Exception as e:
            print("skip", s, e); continue  # next run
        print(s, out[s])
    out = dict(sorted(out.items()))
    if out != old:
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, separators=(",", ":")); f.write("\n")
    print(len(todo), "looked at,", sum(1 for v in out.values() if v.get("v") == "ok"), "ok of", len(out))


if __name__ == "__main__":
    main()
