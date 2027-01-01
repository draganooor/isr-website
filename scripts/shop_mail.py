"""Started by hand, Actions -> "Shop mail" (Dragan 01.01.2027): the mail "the ISR Shop is open" (portal/merch-mail.js merchOpenMail) to every resident login, in the DJ's language and with
the DJ's own name on the articles. One document per DJ: a second run sends nobody a second mail. Prints only counts. MODE=count: makes every mail and sends nothing."""
import collections, datetime as dt, hashlib, json, os, re, secrets, subprocess, time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import AuthorizedSession
import contacts, paypal_donations as pp
DRY = os.environ.get("MODE") != "send"
TEXT = """🎉 The ISR Shop is open!

Your personal merch with your own DJ name is here: T-shirts, hoodies, caps, mugs and much more, shipped worldwide. You'll find it in Mission Control under "ISR Shop".

Opening offer: 10% off everything until Sunday, 3 January, midnight Ibiza time.

https://ibizastardustradio.com/resident/#merch"""  # as posted in the chat, its translations are used
SITE = "https://ibizastardustradio.com/"; MID = "shop-open-2027-01-01"; BUCKET = "isr-chat.firebasestorage.app"
info = json.loads(os.environ["GCP_SA_KEY"])
s = AuthorizedSession(service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/devstorage.read_write"]))
fs = pp.FS(s, info["project_id"]); P = f"announceOut/{MID}"
shop = fs.get("public/merchShop") or {}; m = fs.get(f"community/announcements/msgs/{MID}") or {}; promo = shop.get("promo") or {}; tr = m.get("tr") or {}
print("dry", DRY, "open", shop.get("open"), "promo", promo, "text ok", m.get("text") == TEXT, "translations", len(tr), "already sent", (fs.get(P) or {}).get("shopMails"))
if not (shop.get("open") and promo.get("until", 0) > time.time() * 1000 and m.get("text") == TEXT and m.get("trSrc") == TEXT and len(tr) > 30):
    raise SystemExit("not ready, nothing sent")
promo = {"pct": int(promo["pct"]), "until": int(promo["until"])}
if not DRY:  # the version in the browser must know this mail
    r = requests.get(SITE + "portal/merch-mail.js?x=" + secrets.token_hex(4), timeout=30); assert r.ok and "pic ||" in r.text, "not live"
to, tok, seen, left = {}, None, set(), collections.Counter()
db = contacts.load(fs)  # contact list: who unsubscribed or can't be reached, and the unsubscribe links
while True:
    j = s.get(f"{fs.base}/access", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=30); j.raise_for_status(); j = j.json()
    for d in j.get("documents", []):
        acc = {k: pp._val(v) for k, v in d.get("fields", {}).items()}; mail = (acc.get("email") or "").strip().lower()
        if mail and not (acc.get("disabled") or acc.get("test") or acc.get("role") in ("guest", "preview", "admin")):  # as in community_announce.py
            k, pid = contacts.key(contacts.norm_mail(mail)), acc.get("pid")
            why = "no valid address" if not contacts.valid(contacts.norm_mail(mail)) else "second login" if k in seen or (pid and pid in seen) else "blocked" if k in db.block else ""
            seen |= {k, pid} if pid else {k}
            if why: left[why] += 1; continue
            to.setdefault(mail, {"unsub": (db.by.get(k) or {}).get("u") or "", "lang": (acc.get("lang") or "en").lower(), "name": str(acc.get("name") or "").strip(), "id": hashlib.sha256((MID + mail).encode()).hexdigest()[:24]})
    tok = j.get("nextPageToken")
    if not tok: break
print("residents", len(to), "left out", dict(left), "without unsubscribe link", sum(not x["unsub"] for x in to.values()), "languages", dict(collections.Counter(x["lang"] for x in to.values())), "without name", sum(not x["name"] for x in to.values()), "longest", max(len(x["name"]) for x in to.values()))
assert 150 < len(to) < 300 and len({x["id"] for x in to.values()}) == len(to), "unexpected number, nothing sent"
# characters the name font of the shop does not have
odd = {c for x in to.values() for c in x["name"] if not re.match("[\u0000-\u024f\u02bc\u02c6\u02da\u02dc\u0300-\u0304\u0308\u0338\u0370-\u045f\u0490\u0491\u1e00-\u1eff\u2000-\u206f\u20ac\u2116\u2122]", c)}
print("characters outside the font", [hex(ord(c)) for c in odd], "in names", sum(bool(set(x["name"]) & odd) for x in to.values()))
json.dump({x["id"]: x["name"] for x in to.values() if x["name"] and not set(x["name"]) & odd}, open("/tmp/names.json", "w"))
subprocess.run(["node", "shop_render.js", "/tmp/names.json", "/tmp/pics"], check=True)
res = json.load(open("/tmp/pics/result.json")); ok = {i for i, v in res.items() if v is True}
pics = {i: open(f"/tmp/pics/{i}.jpg", "rb").read() for i in ok}
assert all(len(b) > 30000 and b[:2] == b"\xff\xd8" for b in pics.values())
print("own picture", len(ok), "picture with Your DJ Name", len(to) - len(ok), "MB", round(sum(map(len, pics.values())) / 1e6, 1))
def store(i, data):
    """A new address nobody can guess; read back before it goes into a mail."""
    path, token = f"merchmail/{i}.jpg", secrets.token_urlsafe(24)
    s.post(f"https://storage.googleapis.com/upload/storage/v1/b/{BUCKET}/o", params={"uploadType": "multipart"}, timeout=60, files={
        "meta": (None, json.dumps({"name": path, "contentType": "image/jpeg", "cacheControl": "public, max-age=31536000", "metadata": {"firebaseStorageDownloadTokens": token}}), "application/json"),
        "file": (None, data, "image/jpeg")}).raise_for_status()
    u = f"https://firebasestorage.googleapis.com/v0/b/{BUCKET}/o/{quote(path, safe='')}?alt=media&token={token}"
    r = requests.get(u, timeout=30); r.raise_for_status(); assert r.content == data and r.headers["content-type"] == "image/jpeg", "picture differs"
    return u
def make(x, pic):
    l = x["lang"]
    msg = pp.render("merch-open", text=TEXT, src="en", tr=tr, promo=promo, site=SITE, lang=l, unsub=x["unsub"], **({"pic": pic} if pic else {}))
    used = re.findall(r'<img src="([^"]+)" width="550"', msg["html"])
    assert x["unsub"] not in json.dumps(msg["web"]) if x["unsub"] else True
    assert not x["unsub"] or "mail/unsubscribe/?t=" in msg["html"] and "mail/unsubscribe/?t=" in msg["text"], "no unsubscribe link"
    assert used == [(pic or SITE + "img/mail-shop-open.jpg").replace("&", "&amp;")] and msg["subject"] and "undefined" not in msg["html"] and msg["html"].count("merchmail") == (1 if pic else 0), "mail not as expected"
    return msg
if DRY:
    u = store("test", open("../img/mail-shop-open.jpg", "rb").read()); print("storage ok")
    with ThreadPoolExecutor(8) as ex: n = len(list(ex.map(lambda x: make(x, u), to.values())))
    print("mails made", n); raise SystemExit(0)
now = dt.datetime.now(dt.timezone.utc)
def send(x):
    i = "shopopen-" + x["id"]
    if fs.get("mail/" + i): return i, 409
    msg = make(x, store(x["id"], pics[x["id"]]) if x["id"] in ok else None); web = msg.pop("web"); fs.web_mail(web["id"], web["kind"], web["args"])
    r = s.post(f"{fs.base}/mail", params={"documentId": i}, timeout=30, json={"fields": {k: pp._enc(v) for k, v in {"to": x["mail"], "kind": "merch-open", "t": now, "message": msg}.items()}})
    if r.status_code != 409: r.raise_for_status()
    return i, r.status_code
def safe(x):
    for n in range(3):
        try: return send(x)
        except Exception as e: err = type(e).__name__; time.sleep(3)
    return "", err
with ThreadPoolExecutor(6) as ex: res = list(ex.map(safe, [{**x, "mail": k} for k, x in to.items()]))
print("queued", dict(collections.Counter(c for _, c in res))); fs.set(P, {"shopMails": sum(bool(i) for i, _ in res)})
for _ in range(30):
    time.sleep(20)
    with ThreadPoolExecutor(8) as ex: c = collections.Counter(((d or {}).get("delivery") or {}).get("state") or "waiting" for d in ex.map(lambda x: fs.get("mail/" + x[0]), [r for r in res if r[0]]))
    print("delivery", dict(c), flush=True)
    if not (set(c) - {"SUCCESS", "ERROR"}): break
if any(not i for i, _ in res): raise SystemExit("some were not sent, run again")
