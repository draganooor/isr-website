"""Find the faces in every resident photo, so the website can crop each photo around the head (Dragan, 11.12.2026:
heads were cut off at the top or sat too low; "always pay attention to it in future").

Writes faces.json: {photo src: [x0, y0, x1, y1]} = the box around the face(s), as fractions of the photo's width and height,
or null when no face was found (the site then keeps its default crop). src is the local path (photos/x.jpg) or the
Firebase Storage URL a resident uploaded in the resident area (pages/{slug}.photoUrl). The photos themselves are never
changed; index.html only moves the visible part (object-position).

Boxes set by hand in faces-manual.json always win.

Only photos not looked at yet (new name, new upload URL or new file content) are looked at, so a new or replaced photo is picked up on the next run.
  python scripts/face_focus.py            # new photos only
  python scripts/face_focus.py --all      # look at every photo again
  python scripts/face_focus.py --check    # exit 1 if there are new photos (no OpenCV needed), 0 if nothing to do
"""
import hashlib, json, os, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "faces.json")
MANUAL = os.path.join(ROOT, "faces-manual.json")  # boxes set by hand, always win
SEEN = os.path.join(ROOT, "scripts", "faces-seen.json")  # which version of each local photo was looked at (a photo can be replaced under the same name)


def version(src):
    if src.startswith("https://"):
        return ""  # a new upload always gets a new Storage URL
    with open(os.path.join(ROOT, src), "rb") as f:
        return hashlib.sha1(f.read()).hexdigest()[:12]
MODEL = os.path.join(ROOT, "scripts", "models", "face_detection_yunet_2023mar.onnx")  # OpenCV Zoo YuNet, MIT licence


def sources():
    """Every photo the site can show for a resident: residents.json photos + photos residents uploaded themselves."""
    out = []
    for r in json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8")):
        if r.get("photo"):
            out.append(r["photo"])
    c = json.load(open(os.path.join(ROOT, "chat-config.json"), encoding="utf-8"))["firebase"]
    url = f"https://firestore.googleapis.com/v1/projects/{c['projectId']}/databases/(default)/documents/pages?pageSize=500&key={c['apiKey']}"
    try:
        docs = json.load(urllib.request.urlopen(url, timeout=30)).get("documents", [])
    except Exception as e:  # Firestore down: do the local photos, the uploads come next run
        print("pages not readable:", e); docs = []
    for d in docs:
        f = d.get("fields", {})
        # the page photo and the other photos of "Your page" (up to 5, Dragan 16.12.2026; the others show as a small gallery)
        for u in [f.get("photoUrl", {}).get("stringValue", "")] + [v.get("stringValue", "") for v in f.get("photos", {}).get("arrayValue", {}).get("values", [])]:
            if u.startswith("https://firebasestorage.googleapis.com/"):
                out.append(u)
    return list(dict.fromkeys(out))


def load(src):
    import cv2, numpy as np
    if src.startswith("https://"):
        data = urllib.request.urlopen(src, timeout=60).read()
    else:
        with open(os.path.join(ROOT, src), "rb") as f:
            data = f.read()
    return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)


DETS = {}


def faces_at(img, size):
    """YuNet at one size; big close-up faces are only found on a small copy, small faces only on a big one."""
    import cv2
    H, W = img.shape[:2]
    k = min(1.0, size / max(W, H))
    small = cv2.resize(img, (round(W * k), round(H * k)), interpolation=cv2.INTER_AREA) if k < 1 else img
    h, w = small.shape[:2]
    if not DETS:
        cv2.utils.logging.setLogLevel(cv2.utils.logging.LOG_LEVEL_ERROR)  # no warning per photo
    det = DETS.get(size) or DETS.setdefault(size, cv2.FaceDetectorYN.create(MODEL, "", (w, h), 0.6, 0.3, 5000))
    det.setInputSize((w, h))
    _, faces = det.detect(small)
    # x, y, w, h, score, then the 5 landmarks (right eye, left eye, nose, mouth corners) as x, y pairs
    return [] if faces is None else [[float(v) for v in f[:4]] + [float(f[-1])] + [float(v) for v in f[4:14]] for f in faces], w, h


def detect(img):
    """Box around the main face(s): the biggest face plus any other face at least half its size (duos, groups).
    Looks at three sizes and keeps the one with the surest face."""
    best = None
    for size in (1024, 640, 320):
        faces, w, h = faces_at(img, size)
        faces = [f for f in faces if min(f[2], f[3]) >= 0.04 * min(w, h)]  # tiny faces in the background (posters, crowd)
        if faces and (best is None or max(f[4] for f in faces) > max(f[4] for f in best[0])):
            best = (faces, w, h)
    if best is None:
        return None
    faces, w, h = best
    # only faces about as sure as the surest one: a print on a shirt or clasped hands can pass as a big, unsure "face"
    # and pushed the real head out of the frame (Yugothebishop, 26.12.2026)
    top = max(f[4] for f in faces)
    faces = [f for f in faces if f[4] >= top - 0.15]
    big = max(f[2] * f[3] for f in faces)
    keep = [f for f in faces if f[2] * f[3] >= 0.5 * big]
    x0 = min(f[0] for f in keep); y0 = min(f[1] for f in keep)
    x1 = max(f[0] + f[2] for f in keep); y1 = max(f[1] + f[3] for f in keep)
    cl = lambda v: round(min(max(v, 0.0), 1.0), 3)
    return [cl(x0 / w), cl(y0 / h), cl(x1 / w), cl(y1 / h)]


def main():
    srcs = sources()
    old = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}
    seen = json.load(open(SEEN, encoding="utf-8")) if os.path.exists(SEEN) else {}
    ver = {s: version(s) for s in srcs}
    todo = srcs if "--all" in sys.argv else [s for s in srcs if s not in old or seen.get(s, "") != ver[s]]
    if "--check" in sys.argv:
        print(len(todo), "new photo(s)"); sys.exit(1 if todo else 0)
    faces = {s: old[s] for s in srcs if s in old}  # photos no longer used drop out
    for s in todo:
        try:
            img = load(s)
            faces[s] = detect(img) if img is not None else None
        except Exception as e:
            print("skip", s, e); continue  # try again next run
        seen[s] = ver[s]
        print(s, faces[s])
    manual = json.load(open(MANUAL, encoding="utf-8")) if os.path.exists(MANUAL) else {}
    faces.update({k: v for k, v in manual.items() if k in faces})
    faces = dict(sorted(faces.items()))
    seen = {k: v for k, v in sorted(seen.items()) if k in faces}
    with open(SEEN, "w", encoding="utf-8") as f:
        json.dump(seen, f, separators=(",", ":")); f.write("\n")
    if faces != old:
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump(faces, f, separators=(",", ":"))
            f.write("\n")
    print(len(todo), "looked at,", sum(v is None for v in faces.values()), "without a face of", len(faces))


if __name__ == "__main__":
    main()
