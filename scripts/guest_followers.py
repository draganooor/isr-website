"""Instagram follower count of every guest DJ, shown on the admin page behind the handle (Dragan, 14.12.2026).

Every guest submission (collection "guests", new /guest page and the old Google Form import) has the Instagram handle
the DJ typed. This script looks up the follower count and stores it in the guest document:
  igFollowers   number of followers (int)
  igCheckedAt   when it was looked up (ISO time, UTC)
  igMiss        how often the lookup failed (the admin page then shows nothing behind the handle)
The handle itself is never changed (copy & paste rule), it is only read.

Sources, in this order:
1. Meta Graph API "business_discovery" with ISR's Instagram token (secret IG_TOKEN): works for every business or
   creator account, which most DJs have. The token needs the permission pages_read_engagement (or business_management)
   besides instagram_basic; on 14.12.2026 it had only instagram_basic/_manage_comments/_content_publish/_manage_messages,
   so Meta answered "(#10) Application does not have permission" until the token is created again with it.
2. Instagram's public profile endpoint (the same one instagram.com uses), for personal accounts. Instagram refuses it
   from GitHub's servers (HTTP 429 on 14.12.2026); then the guest stays without a number and is tried again later.

What gets looked up per run:
- guests without a number yet (new submissions show their number within the hour),
- guests still waiting in "Neu" whose number is older than REFRESH_DAYS,
- failed lookups again after a pause (at most MAX_MISS tries).
Counts read by hand (e.g. in ISR's logged-in browser) can be stored with the workflow input "counts"
(JSON {"username": followers, ...}, env COUNTS): every guest with that handle gets the number.
Run: hourly workflow .github/workflows/guest-followers.yml. "python scripts/guest_followers.py all" refreshes everyone."""
import datetime as dt, json, os, re, sys, time
import requests
from sync_calendar import session

FB = "https://graph.facebook.com/v21.0"
TOKEN = os.environ.get("IG_TOKEN", "").strip()
IG_USER = os.environ.get("IG_USER_ID", "").strip()
PER_RUN = 120          # Graph API allows about 200 calls per hour
REFRESH_DAYS = 14
MAX_MISS = 4
MISS_PAUSE_H = 24
HANDLE = re.compile(r"[A-Za-z0-9._]{1,30}")
WEB = "https://i.instagram.com/api/v1/users/web_profile_info/"
WEB_HEADERS = {"x-ig-app-id": "936619743392459",
               "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"}


def handle(raw):
    """The username inside what the DJ typed: "@dj_x", "dj_x ", "instagram.com/dj_x/?hl=de", "IG: dj_x" ... """
    s = (raw or "").strip()
    m = re.search(r"instagram\.com/([A-Za-z0-9._]{1,30})", s, re.I)
    if m:
        return m.group(1).lower()
    s = re.sub(r"^(ig|insta|instagram)\s*[:\-]\s*", "", s, flags=re.I).strip().lstrip("@").strip().rstrip(".,;/")
    m = HANDLE.fullmatch(s)
    return m.group(0).lower() if m else ""


def val(v):
    for k in ("stringValue", "integerValue", "booleanValue", "doubleValue", "timestampValue"):
        if k in v:
            return v[k]
    return None


class Graph:
    def __init__(self):
        self.me = None
        if not TOKEN:
            print("IG_TOKEN is not set: only the public profile lookup is used.")
            return
        try:
            if IG_USER:
                self.me = IG_USER
            else:
                for p in self.get("me/accounts", fields="instagram_business_account{id}", limit=50).get("data", []):
                    if p.get("instagram_business_account"):
                        self.me = p["instagram_business_account"]["id"]; break
                if not self.me:
                    for b in self.get("me/businesses", fields="id", limit=10).get("data", []):
                        for path in ("instagram_business_accounts", "owned_instagram_accounts"):
                            d = self.get(f"{b['id']}/{path}", fields="id").get("data", [])
                            if d:
                                self.me = d[0]["id"]; break
                        if self.me:
                            break
        except Exception as e:
            print("Graph API account not found:", e)
        print("Graph API account:", self.me or "none (business_discovery not available)")
        try:  # which permissions the token has (business_discovery needs instagram_basic + pages_read_engagement or business_management)
            print("token permissions:", ", ".join(p["permission"] for p in self.get("me/permissions").get("data", []) if p.get("status") == "granted"))
        except Exception as e:
            print("token permissions not readable:", e)

    def get(self, path, **params):
        params["access_token"] = TOKEN
        r = requests.get(f"{FB}/{path}", params=params, timeout=20)
        d = r.json() if r.headers.get("content-type", "").startswith(("application/json", "text/javascript")) else {}
        if r.status_code != 200:
            raise RuntimeError(f"HTTP {r.status_code}: {(d.get('error') or {}).get('message', r.text[:200])}")
        return d

    def followers(self, user):
        if not self.me:
            return None
        try:
            d = self.get(self.me, fields=f"business_discovery.username({user}){{followers_count}}")
            return int(d["business_discovery"]["followers_count"])
        except Exception as e:
            print(f"  graph @{user}: {e}"[:200])
            return None


def web(user):
    try:
        r = requests.get(WEB, params={"username": user}, headers=WEB_HEADERS, timeout=20)
        if r.status_code == 200:
            return int(r.json()["data"]["user"]["edge_followed_by"]["count"])
        print(f"  web @{user}: HTTP {r.status_code}")
    except Exception as e:
        print(f"  web @{user}: {e}"[:200])
    return None


def guests(s, fs):
    out, tok = [], None
    while True:
        r = s.get(f"{fs}/guests", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=60)
        r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            out.append((d["name"].rsplit("/", 1)[1], {k: val(v) for k, v in d.get("fields", {}).items()}))
        tok = j.get("nextPageToken")
        if not tok:
            return out


def age_h(ts):
    try:
        return (dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(ts.replace("Z", "+00:00"))).total_seconds() / 3600
    except Exception:
        return 1e9


def due(x, everyone):
    if not handle(x.get("instagram")):
        return False
    if everyone:
        return True
    if x.get("igFollowers") is None:
        miss = int(x.get("igMiss") or 0)
        return miss == 0 or (miss < MAX_MISS and age_h(x.get("igCheckedAt") or "") > MISS_PAUSE_H)
    return x.get("status") == "new" and age_h(x.get("igCheckedAt") or "") > REFRESH_DAYS * 24


def main():
    s, project = session()
    fs = os.environ.get("FS_BASE", "https://firestore.googleapis.com/v1") + f"/projects/{project}/databases/(default)/documents"
    counts = {k.lower().lstrip("@"): int(v) for k, v in json.loads(os.environ.get("COUNTS") or "{}").items() if str(v).isdigit()}
    if counts:
        now, n = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), 0
        for gid, x in guests(s, fs):
            user = handle(x.get("instagram"))
            if user in counts:
                data = {"igFollowers": {"integerValue": str(counts[user])}, "igCheckedAt": {"stringValue": now},
                        "igMiss": {"integerValue": "0"}, "igUser": {"stringValue": user}}
                s.patch(f"{fs}/guests/{gid}", params=[("updateMask.fieldPaths", k) for k in data], json={"fields": data}, timeout=30).raise_for_status()
                n += 1
        print(f"stored {n} guests from {len(counts)} given counts")
        return
    everyone = "all" in sys.argv[1:]
    todo = [(gid, x) for gid, x in guests(s, fs) if due(x, everyone)]
    # newest submissions first, so the "Neu" list is filled before old ones
    todo.sort(key=lambda t: (t[1].get("status") != "new", t[1].get("igFollowers") is not None, age_h(t[1].get("t") or "")))
    print(f"{len(todo)} guests to look up")
    g, cache, found, missed, web_ok = Graph(), {}, 0, 0, True
    for gid, x in todo[:PER_RUN]:
        user = handle(x.get("instagram"))
        if user not in cache:
            n = g.followers(user)
            if n is None and web_ok:
                n = web(user)
                if n is None and found == 0 and missed >= 5:
                    web_ok = False  # Instagram blocks this server: stop asking for this run
            cache[user] = n
            time.sleep(0.5)
        n, now = cache[user], dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        if n is None:
            data = {"igMiss": {"integerValue": str(int(x.get("igMiss") or 0) + 1)}, "igCheckedAt": {"stringValue": now}}
            missed += 1
        else:
            data = {"igFollowers": {"integerValue": str(n)}, "igCheckedAt": {"stringValue": now}, "igMiss": {"integerValue": "0"},
                    "igUser": {"stringValue": user}}
            found += 1
        s.patch(f"{fs}/guests/{gid}", params=[("updateMask.fieldPaths", k) for k in data], json={"fields": data}, timeout=30).raise_for_status()
        print(f"  {gid} @{user}: {n if n is not None else '-'}")
    print(f"done: {found} found, {missed} not found")


if __name__ == "__main__":
    main()
