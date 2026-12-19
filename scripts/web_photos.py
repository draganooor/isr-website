"""Small web copies of the photos residents upload themselves under "Your page" (Dragan, 19.12.2026: on the iPhone,
in Safari and in Chrome, many resident photos stayed grey, half loaded or showed a "?").

Residents upload their photos straight from the camera (up to 3024x4032, several MB each) to Firebase Storage. The
homepage shows dozens of them at once, which is too much for an iPhone: the downloads break off half way. The photos in
photos/ are at most 1200 px and a few hundred KB, and those always load.

This script makes the same kind of copy of every uploaded photo: photos/web/<id>.jpg, at most 1200 px on the long side,
and writes photo-web.json {Storage URL: "photos/web/<id>.jpg"}. index.html shows the copy instead of the upload (the
face box in faces.json stays keyed by the Storage URL; the copy has the same proportions). The uploads themselves are
never changed. Copies of photos no longer used are removed.

  python scripts/web_photos.py            # new uploads only
  python scripts/web_photos.py --check    # exit 1 if there are new uploads (no OpenCV needed), 0 if nothing to do
"""
import hashlib, json, os, sys, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from face_focus import sources  # every photo the site can show for a resident

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "photo-web.json")
DIR = os.path.join(ROOT, "photos", "web")
MAX = 1200


def path_for(url):
    return "photos/web/" + hashlib.sha1(url.encode()).hexdigest()[:16] + ".jpg"


def make(url, path):
    import cv2, numpy as np
    data = urllib.request.urlopen(url, timeout=60).read()
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)  # turns the photo upright (EXIF), like browsers do
    if img is None:
        raise ValueError("not an image")
    h, w = img.shape[:2]
    k = min(1.0, MAX / max(w, h))
    if k < 1:
        img = cv2.resize(img, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 85, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])
    if not ok:
        raise ValueError("could not encode")
    with open(os.path.join(ROOT, path), "wb") as f:
        f.write(buf.tobytes())


def main():
    urls = [s for s in sources() if s.startswith("https://")]
    old = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}
    todo = [u for u in urls if u not in old or not os.path.exists(os.path.join(ROOT, old[u]))]
    if "--check" in sys.argv:
        print(len(todo), "new upload(s)"); sys.exit(1 if todo else 0)
    os.makedirs(DIR, exist_ok=True)
    out = {u: old[u] for u in urls if u in old and u not in todo}
    for u in todo:
        p = path_for(u)
        try:
            make(u, p)
        except Exception as e:
            print("skip", u[:90], e); continue  # the site shows the upload itself; try again next run
        out[u] = p
        print(p)
    used = {os.path.basename(p) for p in out.values()}
    if urls:  # Firestore readable: copies of photos no longer used go
        for f in os.listdir(DIR):
            if f.endswith(".jpg") and f not in used:
                os.remove(os.path.join(DIR, f))
    else:
        out = {**old, **out}
    out = dict(sorted(out.items()))
    if out != old:
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump(out, f, separators=(",", ":")); f.write("\n")
    print(len(todo), "new,", len(out), "web copies")


if __name__ == "__main__":
    main()
