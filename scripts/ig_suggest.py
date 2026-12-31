"""Own Instagram posts as suggestions in the community chat: "Your new post. Share it in the chat?" (Dragan 29.12.2026).

So far only a test: the permanent test login (access.test) and ISR's admin page get the posts of @ibizastardustradio itself,
in the channel "test" that nobody else sees (portal/ig-chat.js, firestore.rules testCh). No resident gets anything.
For the residents Meta's "business_discovery" is needed, and ISR's token doesn't have the permissions for it yet
(instagram_manage_insights, pages_read_engagement).

igSuggest/{uid | "isr"}: items [{id, url, img, cap, user, at}] newest first; done {id: true} belongs to the DJ.
The pictures are copied to Storage community-ig/{post id}.jpg (addresses from Instagram expire after some days).
The first run also fills the empty test channel with a short made-up conversation, so the new look can be judged at once.
Runs with the Instagram comments (.github/workflows/instagram.yml). Logs only counts."""
import datetime as dt, io, json, os, secrets, sys, urllib.parse
import requests
from PIL import Image
from google.oauth2 import service_account
from google.auth.transport.requests import AuthorizedSession
import fetch_instagram as fi
import paypal_donations as pp

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUCKET = json.load(open(os.path.join(ROOT, "chat-config.json")))["firebase"]["storageBucket"]
GCS = "https://storage.googleapis.com"
KEEP, SIDE = 12, 640


def store(s, post, src):
    r = requests.get(src, timeout=60); r.raise_for_status()
    im = Image.open(io.BytesIO(r.content)).convert("RGB"); im.thumbnail((SIDE, SIDE))
    b = io.BytesIO(); im.save(b, "JPEG", quality=82)
    path, token = f"community-ig/{post}.jpg", secrets.token_urlsafe(24)
    s.post(f"{GCS}/upload/storage/v1/b/{BUCKET}/o", params={"uploadType": "media", "name": path}, data=b.getvalue(),
           headers={"Content-Type": "image/jpeg"}, timeout=60).raise_for_status()
    obj = urllib.parse.quote(path, safe="")
    s.patch(f"{GCS}/storage/v1/b/{BUCKET}/o/{obj}", json={"metadata": {"firebaseStorageDownloadTokens": token}}, timeout=30).raise_for_status()
    return f"https://firebasestorage.googleapis.com/v0/b/{BUCKET}/o/{obj}?alt=media&token={token}"


def own_posts(s, known):
    me = fi.account()
    out = []
    for m in fi.get(f"{me['id']}/media", fields="id,caption,media_type,media_url,thumbnail_url,permalink,timestamp", limit=KEEP).get("data", []):
        if m["id"] in known:
            out.append(known[m["id"]]); continue
        src = m.get("thumbnail_url") if m.get("media_type") == "VIDEO" else m.get("media_url")
        if not src or not m.get("permalink"):
            continue
        out.append({"id": m["id"], "url": m["permalink"], "img": store(s, m["id"], src), "cap": (m.get("caption") or "")[:2200],
                    "user": me.get("username") or "ibizastardustradio", "at": fi.iso(m.get("timestamp"))})
    return out


def sample(fs, posts):
    """Made-up names and messages; the shared posts are real ones of ISR."""
    now = dt.datetime.now(dt.timezone.utc)
    p = posts[3:] or posts
    talk = [
        ("ISR", "Testkanal: Nur ISR und der Test-Login sehen das hier. Namen und Gespräche sind erfunden, die Posts sind echte von unserem Instagram-Konto."),
        ("Nova Rey", "Welche Kopfhörer nehmt ihr für laute Terrassen? Meine geben langsam auf."),
        ("Kaito M", "Seit zwei Jahren die gleichen geschlossenen, halten alles aus 🎧"),
        ("Luma Sol", 0),
        ("Nova Rey", "Welches Modell genau?"),
        ("Kaito M", "Schick ich dir gleich, muss kurz nachsehen."),
        ("Dario Vent", 1), ("Mila Orr", 2), ("Tomo K", 3), ("Ines Vale", 4), ("Rafa Lune", 5),
        ("Dario Vent", "Ist jemand im Mai auf der Insel? Würde gern ein B2B machen."),
        ("Ines Vale", "Ich! Ab dem 12. Lass uns schreiben."),
        ("Tomo K", "Ab dem 20. bin ich auch da, dann B2B2B 😄"),
    ]
    for i, (who, what) in enumerate(talk):
        isr = who == "ISR"
        d = {"uid": "isr" if isr else "demo-" + who.split()[0].lower(), "slug": "", "name": "Ibiza Stardust Radio" if isr else who,
             "text": what if isinstance(what, str) else "", "t": now - dt.timedelta(minutes=3 * (len(talk) - i))}
        if isr:
            d["isr"] = True
        if not isinstance(what, str):
            d["ig"] = p[what % len(p)]
        fs.set(f"community/test/msgs/sample-{i:02d}", d, merge=False)


def main():
    if not fi.TOKEN:
        print("IG_TOKEN is not set"); return
    info = json.loads(os.environ["GCP_SA_KEY"])
    s = AuthorizedSession(service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/cloud-platform"]))
    fs = pp.FS(s, info["project_id"])
    # with a handle in private/igTest the test login gets the posts of that account instead (scripts/ig_residents.py)
    tests = [] if (fs.get("private/igTest") or {}).get("handle") else [uid for uid, _ in fs.query("access", "test", True)]
    old = (fs.get("igSuggest/isr") or {}).get("items") or []
    posts = own_posts(s, {x["id"]: x for x in old})
    if not posts:
        print("no posts found"); return
    for key in ["isr", *tests]:
        cur = fs.get(f"igSuggest/{key}")
        if (cur or {}).get("items") != posts:
            fs.set(f"igSuggest/{key}", {"items": posts, **({} if cur and "done" in cur else {"done": {}})})
    if not fs.get("private/igTest"):
        sample(fs, posts); fs.set("private/igTest", {"sample": True})
    print(f"Instagram suggestions: {len(posts)} posts, {len(posts) - len([x for x in posts if x in old])} new, {len(tests)} test login(s)")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # never stops the comments job; no addresses or tokens in the public log
        print("Instagram suggestions failed:", type(e).__name__, getattr(getattr(e, "response", None), "status_code", "")); sys.exit(1)
