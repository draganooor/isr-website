"""Fetch the latest public comments from the Ibiza Stardust Radio Instagram account into instagram.json.

Works with both kinds of Meta token, stored as the repository secret IG_TOKEN:
- a system user token from the "Unified Login" setup (new apps, never expires) -> graph.facebook.com
- an Instagram Login user token (older apps, 60 days) -> graph.instagram.com
The Instagram account is found automatically; set the repository variable IG_USER_ID if that fails.
Only the DJ posters count (Dragan, 12.12.2026): every recent post that has the DJ as collaborator (or @-mentions
them in the caption) is read, and each comment carries the handles of its post ("h"). The website chat then shows
only the comments under the poster of the DJ who is on air. Other posts are ignored.
The optional variable IG_MEDIA_ID pins one post instead (its comments count for every DJ).
"""
import json, os, re, sys, unicodedata
from datetime import datetime, timezone
import requests

FB = "https://graph.facebook.com/v21.0"
IG = "https://graph.instagram.com"
API = FB
TOKEN = os.environ.get("IG_TOKEN", "").strip()
IG_USER = os.environ.get("IG_USER_ID", "").strip()
PIN = os.environ.get("IG_MEDIA_ID", "").strip()
SCAN = 40          # newest posts searched for DJ posters
MAX_AGE_DAYS = 10  # posters go up 3 days before the show; older posts are not read
MENTION = re.compile(r"@([A-Za-z0-9._]{1,30})")
KEEP = 1000        # comments written to instagram.json (several shows fit)
ARCHIVE_DAYS = 120 # instagram-archive.json keeps comments this long so DJs can read them per set


def get(path, **params):
    params["access_token"] = TOKEN
    r = requests.get(f"{API}/{path}", params=params, timeout=20)
    if r.status_code != 200:
        msg = r.json().get("error", {}).get("message", r.text[:200]) if r.headers.get("content-type", "").startswith("application/json") else r.text[:200]
        raise RuntimeError(f"{path}: HTTP {r.status_code}: {msg}")
    return r.json()


def norm(s):
    s = unicodedata.normalize("NFKD", s.lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return s.translate(str.maketrans("0@1!|3457$", "ooiiieasts"))


def load_words():
    try:
        words = json.load(open("moderation.json", encoding="utf-8")).get("words", [])
    except Exception:
        words = []
    return [w for w in (re.sub(r"[^a-z]", "", norm(x)) for x in words) if len(w) > 2]


BAD = load_words()
LINK = re.compile(r"(https?://|www\.|\b[a-z0-9-]+\.(com|net|org|de|io|ly|me|ru|xyz|top|info|biz|link|click)\b)", re.I)


def ok(text, user):
    for s in (text, user):
        n = norm(s)
        flat = re.sub(r"[^a-z]", "", n)
        for w in BAD:
            if (len(w) > 4 and w in flat) or re.search(rf"(^|[^a-z]){w}([^a-z]|$)", n):
                return False
    if LINK.search(text):
        return False
    if not re.search(r"[\w☀-\U0001FAFF]", text):
        return False
    return True


def iso(ts):
    """Instagram sends 2026-11-28T18:00:00+0000; Safari only parses the +00:00 form."""
    return re.sub(r"([+-]\d\d)(\d\d)$", r"\1:\2", ts or "")


def account():
    """Find the Instagram business account the token may read: {"id", "username"}."""
    global API
    if IG_USER:
        d = get(IG_USER, fields="id,username")
        return {"id": d["id"], "username": d.get("username", "")}
    try:  # system user / Facebook login token: Instagram account linked to a Facebook page, or assigned directly
        for p in get("me/accounts", fields="instagram_business_account{id,username}", limit=50).get("data", []):
            ig = p.get("instagram_business_account")
            if ig:
                return {"id": ig["id"], "username": ig.get("username", "")}
    except Exception as e:
        print("me/accounts:", e)
    try:  # business that owns the token's app: its Instagram accounts
        for b in get("me/businesses", fields="id", limit=10).get("data", []):
            for ig in get(f"{b['id']}/instagram_business_accounts", fields="id,username").get("data", []) + get(f"{b['id']}/owned_instagram_accounts", fields="id,username").get("data", []):
                return {"id": ig["id"], "username": ig.get("username", "")}
    except Exception as e:
        print("businesses:", e)
    API = IG  # older Instagram Login token
    d = get("me", fields="user_id,username")
    return {"id": d.get("user_id") or d.get("id"), "username": d.get("username", "")}


def comments(media_id):
    out, after = [], None
    for _ in range(10):  # up to 500 comments, newest pages first
        d = get(f"{media_id}/comments", fields="id,text,timestamp,username", limit=50, **({"after": after} if after else {}))
        out += d.get("data", [])
        after = d.get("paging", {}).get("cursors", {}).get("after") if d.get("paging", {}).get("next") else None
        if not after:
            break
    return out


def main():
    if not TOKEN:
        print("IG_TOKEN is not set, skipping Instagram comments.")
        return
    me = account()
    username = me.get("username") or "ibizastardustradio"
    found, posts = [], []

    def handles(m):
        h = set()
        try:
            for c in get(f"{m['id']}/collaborators", fields="username").get("data", []):
                if c.get("username"):
                    h.add(c["username"].lower())
        except Exception as e:
            print("collaborators not available for", m.get("permalink"), e)
        h |= {x.lower().rstrip(".") for x in MENTION.findall(m.get("caption") or "")}
        h.discard(username.lower())
        return sorted(h)

    if PIN:
        m = get(PIN, fields="id,permalink,timestamp")
        picked = [(m, ["*"])]
    else:
        media = get(f"{me['id']}/media", fields="id,permalink,timestamp,comments_count,caption", limit=SCAN).get("data", [])
        cutoff = datetime.now(timezone.utc).timestamp() - MAX_AGE_DAYS * 86400
        picked = []
        for m in media:
            try:
                if datetime.fromisoformat(iso(m.get("timestamp", ""))).timestamp() < cutoff:
                    continue
            except Exception:
                pass
            h = handles(m)
            if h:
                picked.append((m, h))
        print("DJ posters:", [(m.get("permalink"), h) for m, h in picked])
    for m, h in picked:
        posts.append({"url": m.get("permalink", ""), "h": h, "ts": iso(m.get("timestamp", ""))})
        if m.get("comments_count", 1):
            found += [dict(c, _h=h, _post=m.get("permalink", "")) for c in comments(m["id"])]

    seen, items = set(), []
    for c in sorted(found, key=lambda c: c.get("timestamp", ""), reverse=True):
        text, user = (c.get("text") or "").strip(), (c.get("username") or "").strip()
        if not text or not user or c["id"] in seen or user.lower() == username.lower() or not ok(text, user):
            continue
        seen.add(c["id"])
        items.append({"id": c["id"], "user": user, "text": text[:200], "ts": iso(c.get("timestamp", "")), "h": c["_h"], "post": c["_post"]})
        if len(items) >= KEEP:
            break

    archive(items)
    out = {"profile": f"https://www.instagram.com/{username}", "posts": posts, "items": items}
    try:
        old = json.load(open("instagram.json", encoding="utf-8"))
        old.pop("updated", None)
        if old == out:
            print("No new Instagram comments.")
            return
    except Exception:
        pass
    out["updated"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    json.dump(out, open("instagram.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"Wrote {len(items)} Instagram comments.")


def archive(items):
    """Keep every comment for a while; the resident area shows a DJ the ones written during their set."""
    try:
        old = json.load(open("instagram-archive.json", encoding="utf-8"))
    except Exception:
        old = []
    known = {c["id"] for c in old}
    new = [c for c in items if c["id"] not in known]
    if not new:
        return
    cutoff = datetime.now(timezone.utc).timestamp() - ARCHIVE_DAYS * 86400
    def ts(c):
        try:
            return datetime.fromisoformat(c["ts"]).timestamp()
        except Exception:
            return 0
    keep = sorted((c for c in old + new if ts(c) > cutoff), key=lambda c: c["ts"], reverse=True)[:5000]
    json.dump(keep, open("instagram-archive.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"Archived {len(new)} new comments.")


def refresh():
    """Long-lived tokens last 60 days; refreshing gives a fresh 60 days. Writes the new token to a temp file for the workflow."""
    r = requests.get(f"{IG}/refresh_access_token", params={"grant_type": "ig_refresh_token", "access_token": TOKEN}, timeout=20)
    r.raise_for_status()
    tok = r.json()["access_token"]
    print(f"::add-mask::{tok}")
    with open(os.path.join(os.environ.get("RUNNER_TEMP", "/tmp"), "ig_token"), "w") as f:
        f.write(tok)


if __name__ == "__main__":
    try:
        refresh() if sys.argv[1:] == ["refresh"] else main()
    except Exception as e:
        print("Instagram fetch failed:", e)
        sys.exit(1)
