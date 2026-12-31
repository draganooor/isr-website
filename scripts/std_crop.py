"""Every resident photo cut to ISR's standard frame (Dragan 19.12.2026, his template IMG_1933 in the project folder
fotos-pruefung/zuschnitt/): portrait 3:4, the person in the middle, the face (YuNet box, brows to chin) 18.7 % of the
height, its top at 10 % from the top. Only cropped: the background stays as it is (Dragan: "nur zuschneiden"), the photo
is never scaled up and the upload itself is never changed.

Writes photo-std.json {photo: [left, top, width, height] as parts of the photo} and a web copy of the cut
(photos/std/<id>.jpg, at most 1200 px), which index.html shows instead of the photo; archive_drive cuts the poster photo
the same way. Photos the check refused ("no") and photos that would hardly change are left out.

  python scripts/std_crop.py            # new photos only (--all: every photo again)
  python scripts/std_crop.py --check    # exit 1 if there are new photos (no OpenCV needed)
"""
import hashlib, json, os, sys, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from face_focus import sources

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "photo-std.json")
DIR = os.path.join(ROOT, "photos", "std")
QUAL = os.path.join(ROOT, "photo-quality.json")
AR, FACE, TOP, MAX = 3 / 4, 0.187, 0.10, 1200


def box(img):
    """[left, top, width, height] in px of the standard frame, or None (no face)."""
    import face_focus as ff
    H, W = img.shape[:2]
    b = ff.detect(img)
    if not b:
        return None
    x0, y0, x1, y1 = b[0] * W, b[1] * H, b[2] * W, b[3] * H
    hc = (y1 - y0) / FACE
    hc = max(hc, (x1 - x0) / 0.6 / AR)  # two faces (duos): both stay in the frame
    if (y1 - y0) > 0.30 * H and (x1 - x0) < 0.6 * W:
        # sharp close-ups are fine (Dragan 31.12.2026, Alex Manzo), but the face goes exactly in the middle and as high as
        # the photo allows: the widest 3:4 frame centred on the face, starting just above the hair (YuNet's box starts at the brows)
        cx = (x0 + x1) / 2
        top = max(0.0, y0 - 0.75 * (y1 - y0))
        hc = min(H - top, 2 * min(cx, W - cx) / AR)
        wc = hc * AR
        # safety (31.12.2026): keep the normal cut if this one would clip the head (hair estimated half a face above the
        # brows), sit too close (face over 60 % of the frame) or the photo shows a club/crowd (several faces, unsure face, busy background)
        fs, _, _ = ff.faces_at(img, 640)
        sure = [f for f in fs if f[4] >= 0.6]
        if (fs and max(f[4] for f in fs) >= 0.85 and y0 - 0.45 * (y1 - y0) - top >= 0.05 * hc and (y1 - y0) <= 0.6 * hc and len(sure) <= 1 and busy(img, b) <= 0.06):
            return [round(cx - wc / 2), round(top), round(wc), round(hc)]
    hc = min(hc, H, W / AR)
    wc = hc * AR
    top = min(max(y0 - TOP * hc, 0), H - hc)
    left = min(max((x0 + x1) / 2 - wc / 2, 0), W - wc)
    return [round(left), round(top), round(wc), round(hc)]


def busy(img, b):
    """Share of edge pixels outside the face on a 512 px copy, as in photo_quality.py (club, crowd, street)."""
    import cv2
    H, W = img.shape[:2]
    g = cv2.cvtColor(cv2.resize(img, (512, round(512 * H / W))), cv2.COLOR_BGR2GRAY)
    e = cv2.Canny(g, 80, 160) > 0
    gh = e.shape[0]
    e[max(0, round(b[1] * gh) - 20):round(b[3] * gh) + 60, max(0, round(b[0] * 512) - 20):round(b[2] * 512) + 20] = False
    return float(e.mean())


def load(src):
    import cv2, numpy as np
    data = urllib.request.urlopen(src, timeout=60).read() if src.startswith("https://") else open(os.path.join(ROOT, src), "rb").read()
    return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)


def path_for(src):
    return "photos/std/" + hashlib.sha1(src.encode()).hexdigest()[:16] + ".jpg"


def main():
    srcs = sources()
    q = json.load(open(QUAL, encoding="utf-8")) if os.path.exists(QUAL) else {}
    srcs = [s for s in srcs if (q.get(s) or {}).get("v") != "no"]
    old = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}
    seen = old.get("_seen", [])
    todo = srcs if "--all" in sys.argv else [s for s in srcs if s not in seen]
    if "--check" in sys.argv:
        print(len(todo), "new photo(s)"); sys.exit(1 if todo else 0)
    import cv2
    os.makedirs(DIR, exist_ok=True)
    out = {s: v for s, v in old.items() if s in srcs and s not in todo}
    done = [s for s in seen if s in srcs and s not in todo]
    for s in todo:
        try:
            img = load(s)
            b = box(img) if img is not None else None
        except Exception as e:
            print("skip", s[:90], e); continue  # next run
        done.append(s)
        H, W = img.shape[:2]
        if not b or (b[2] >= 0.95 * W and b[3] >= 0.95 * H):
            continue  # no face, or the photo already is the frame
        l, t, w, h = b
        cut = img[t:t + h, l:l + w]
        k = min(1.0, MAX / max(w, h))
        if k < 1:
            cut = cv2.resize(cut, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA)
        ok, buf = cv2.imencode(".jpg", cut, [cv2.IMWRITE_JPEG_QUALITY, 85, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])
        if not ok:
            continue
        p = path_for(s)
        open(os.path.join(ROOT, p), "wb").write(buf.tobytes())
        out[s] = {"p": p, "b": [round(l / W, 4), round(t / H, 4), round(w / W, 4), round(h / H, 4)]}
        print(p, out[s]["b"])
    used = {os.path.basename(v["p"]) for v in out.values()}
    if srcs:
        for f in os.listdir(DIR):
            if f.endswith(".jpg") and f not in used:
                os.remove(os.path.join(DIR, f))
    res = dict(sorted(out.items())); res["_seen"] = sorted(done)
    if res != old:
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump(res, f, separators=(",", ":")); f.write("\n")
    print(len(todo), "looked at,", len(out), "cut to the standard frame")


if __name__ == "__main__":
    main()
