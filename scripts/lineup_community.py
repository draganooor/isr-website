"""Weekly line-up poster into the Mission Control Resident Chat (#general) as ISR, photo without text (Dragan 27.12.2026).
Input: lineup_community.json {"id": "<unique message id>", "url": "<public image URL>"}. Same id twice = posted once.
Optional "text": message text; without "url" the message is text only (e.g. calls to residents)."""
import datetime as dt, io, json, os, uuid
import requests
from PIL import Image
from google.oauth2 import service_account
from google.auth.transport.requests import AuthorizedSession
import paypal_donations as pp
BUCKET = os.environ.get("STORAGE_BUCKET", "isr-chat.firebasestorage.app")
cfg = json.load(open("lineup_community.json"))
info = json.loads(os.environ["GCP_SA_KEY"])
s = AuthorizedSession(service_account.Credentials.from_service_account_info(info, scopes=[
    "https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/devstorage.read_write"]))
fs = pp.FS(s, info["project_id"])
MID = cfg["id"]
if fs.get(f"community/general/msgs/{MID}"):
    print("already posted"); raise SystemExit
img = None
if cfg.get("url"):
    raw = requests.get(cfg["url"], timeout=60); raw.raise_for_status()
    im = Image.open(io.BytesIO(raw.content)).convert("RGB")
    buf = io.BytesIO(); im.save(buf, "JPEG", quality=90)
    path, token = f"community/general/isr/{MID}.jpg", str(uuid.uuid4())
    up = s.post(f"https://storage.googleapis.com/upload/storage/v1/b/{BUCKET}/o", params={"uploadType": "multipart"},
                files={"meta": (None, json.dumps({"name": path, "contentType": "image/jpeg", "cacheControl": "public, max-age=604800",
                                                   "metadata": {"firebaseStorageDownloadTokens": token}}), "application/json"),
                       "file": (None, buf.getvalue(), "image/jpeg")}, timeout=60)
    up.raise_for_status()
    url = f"https://firebasestorage.googleapis.com/v0/b/{BUCKET}/o/{requests.utils.quote(path, safe='')}?alt=media&token={token}"
    img = {"path": path, "url": url, "w": im.width, "h": im.height}
now = dt.datetime.now(dt.timezone.utc)
doc = {"uid": "isr", "slug": "", "name": "Ibiza Stardust Radio", "isr": True, "text": cfg.get("text", ""), "t": now}
if img: doc["img"] = img
if not img and not doc["text"]: raise SystemExit("nothing to post")
r = s.post(f"{fs.base}/community/general/msgs", params={"documentId": MID}, timeout=30,
           json={"fields": {k: pp._enc(v) for k, v in doc.items()}})
print("post:", r.status_code); r.raise_for_status()
fs.set("communityMeta/last", {"general": now})
m = fs.get(f"community/general/msgs/{MID}") or {}
print("stored:", bool(m), "img:", bool(m.get("img")), "text chars:", len(m.get("text") or ""))
