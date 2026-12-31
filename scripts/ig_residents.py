"""Residents' own Instagram posts as suggestions in the community chat (Dragan 31.12.2026): every resident is offered only the
posts of their OWN account, never those of others. Nothing is shared without their tap (portal/ig-chat.js).

Source: Meta "business_discovery" (public posts of business and creator accounts; no stories, no private or personal accounts).
Needs a token with instagram_basic, instagram_manage_insights, pages_read_engagement (IG_TOKEN; on the Mac mini from 1Password).
Handle: the Instagram link on the resident's page, else the one of their newest booking (residents-instagram.json); never changed.

  python scripts/ig_residents.py check   counts how many residents' accounts can be read, writes nothing
  python scripts/ig_residents.py         test: only the permanent test login gets posts, of the account in private/igTest.handle
  python scripts/ig_residents.py all     every resident with access, and the test login as above (Dragan's OK: 31.12.2026)

igSuggest/{uid}: items (see ig_suggest.py), handle, checked (ISO time), miss. "done" belongs to the DJ and is never touched.
Logs only counts, the repository is public."""
import datetime as dt, json, os, sys, time
import requests
import ig_suggest as own
import paypal_donations as pp
from sync_calendar import ig_name, session

API = "https://graph.facebook.com/v21.0"
TOKEN = os.environ.get("IG_TOKEN", "").strip()
KEEP = 6            # posts per resident
PER_RUN = 15        # Meta counts the calls of the whole app (about 200 per hour), the live chat's Instagram comments need theirs too:
                    # with a run every 15 minutes 60 calls per hour, everyone's turn comes about every three hours
MAX_USE = 60        # percent of the app's allowance used by all scripts together: from here on the rest waits for the next run
MISS_H = 24         # accounts Meta doesn't show (personal, renamed): asked again after a day, so that switching to Business or Creator soon counts
FIELDS = "username,media.limit({}){{id,caption,media_type,media_url,thumbnail_url,permalink,timestamp}}".format(KEEP)
LIMIT_CODES = {4, 17, 32, 613}


USE = [0]


class Stop(Exception):
    """No point in asking further: call limit, or the token isn't allowed to."""


def call(path, **params):
    r = requests.get(f"{API}/{path}", params={**params, "access_token": TOKEN}, timeout=30)
    try:
        USE[0] = max([0] + [v for v in json.loads(r.headers.get("x-app-usage") or "{}").values() if isinstance(v, (int, float))])
    except (ValueError, AttributeError):
        pass
    try:
        d = r.json()
    except ValueError:
        d = {}
    if r.status_code != 200:
        code = (d.get("error") or {}).get("code")
        if code in LIMIT_CODES or code in (10, 190, 200):
            raise Stop(f"Meta error {code}")
        return None
    return d


def discover(me, handle):
    """The account's latest posts, or None when Meta doesn't show the account."""
    d = call(me, fields=f"business_discovery.username({handle}){{{FIELDS}}}")
    b = (d or {}).get("business_discovery")
    return None if b is None else (b.get("username") or handle, (b.get("media") or {}).get("data", []))


def items(s, user, media, known):
    out = []
    for m in media[:KEEP]:
        if m.get("id") in known:
            out.append(known[m["id"]]); continue
        src = m.get("thumbnail_url") if m.get("media_type") == "VIDEO" else m.get("media_url")
        if not src or not m.get("permalink") or not str(m.get("id", "")).isdigit():
            continue  # Meta leaves out the picture of some reels: those can still be shared as a link
        try:
            img = own.store(s, m["id"], src)
        except Exception:
            continue  # tried again in the next round
        out.append({"id": m["id"], "url": m["permalink"], "img": img, "cap": (m.get("caption") or "")[:2200], "user": user,
                    "at": own.fi.iso(m.get("timestamp"))})
    return out


def docs(fs, coll):
    out, tok = [], None
    while True:
        r = fs.s.get(f"{fs.base}/{coll}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=60); r.raise_for_status()
        j = r.json()
        out += [(d["name"].rsplit("/", 1)[1], {k: pp._val(v) for k, v in d.get("fields", {}).items()}) for d in j.get("documents", [])]
        tok = j.get("nextPageToken")
        if not tok:
            return out


def residents(fs):
    """{uid: handle} of everyone with a resident login that is open."""
    pages = {slug: (p.get("links") or {}).get("instagram") for slug, p in docs(fs, "pages")}
    book = json.load(open(os.path.join(own.ROOT, "residents-instagram.json"), encoding="utf-8"))
    out, none = {}, 0
    for uid, a in docs(fs, "access"):
        if a.get("test") or a.get("disabled") or a.get("role") in ("guest", "preview") or not a.get("slug"):
            continue
        h = ig_name(pages.get(a["slug"]) or "") or ig_name(book.get(a["slug"]) or "")
        if h:
            out[uid] = h
        else:
            none += 1
    return out, none


def age_h(iso):
    try:
        return (dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(iso)).total_seconds() / 3600
    except (TypeError, ValueError):
        return 1e9


def turn(who, state):
    """Whose turn it is: longest not looked at first; a changed handle at once, accounts Meta doesn't show once a day."""
    def due(uid):
        x = state.get(uid, {})
        return x.get("handle") != who[uid] or not x.get("miss") or age_h(x.get("checked")) >= MISS_H
    def key(uid):
        x = state.get(uid, {})
        return -1e10 if x.get("handle") != who[uid] else -age_h(x.get("checked"))
    return sorted(filter(due, who), key=key)[:PER_RUN]


def main():
    mode = (sys.argv[1:] or ["test"])[0]
    if mode not in ("test", "check", "all"):
        sys.exit("unknown mode")
    if not TOKEN:
        print("IG_TOKEN is not set"); return
    s, project = session()
    fs = pp.FS(s, project)
    own.fi.TOKEN = TOKEN
    me = own.fi.account()["id"]
    if mode == "check":
        who, none = residents(fs)
        ok = no = 0
        for h in sorted(set(who.values())):
            try:
                found = discover(me, h)
            except Stop as e:
                print("stopped early:", e); break
            ok, no = ok + (found is not None), no + (found is None)
            time.sleep(0.4)
        print(f"{len(who)} residents with a handle, {none} without; accounts: {ok} readable, {no} not readable")
        return
    h = ig_name((fs.get("private/igTest") or {}).get("handle") or "")
    who = {uid: h for uid, _ in fs.query("access", "test", True)} if h else {}
    if mode == "all":
        who = {**residents(fs)[0], **who}
    state = {uid: x for uid, x in docs(fs, "igSuggest") if uid in who}
    seen = new = miss = 0; note = ""
    for uid in turn(who, state):
        if USE[0] >= MAX_USE:
            note = f"; {USE[0]}% of Meta's allowance used, the rest next time"; break
        cur, h = state.get(uid), who[uid]
        old = {x["id"]: x for x in (cur or {}).get("items") or []} if (cur or {}).get("handle") == h else {}
        try:
            got = discover(me, h)
        except Stop as e:
            if str(e) not in {f"Meta error {c}" for c in LIMIT_CODES}:
                raise
            note = f"; {e} (call limit), the rest next time"; break
        data = {"handle": h, "checked": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "miss": got is None}
        if got is None:
            miss += 1
            if (cur or {}).get("handle") != h:
                data["items"] = []  # never keep the posts of an account that isn't theirs any more
        else:
            data["items"] = items(s, got[0], got[1], old)
            seen += 1; new += len([x for x in data["items"] if x["id"] not in old])
        if cur is None or "done" not in cur:
            data["done"] = {}
        fs.set(f"igSuggest/{uid}", data)
        time.sleep(0.4)
    print(f"Instagram posts of residents ({mode}): {seen} accounts read, {new} new posts, {miss} not readable{note}")


if __name__ == "__main__":
    try:
        main()
    except Stop as e:
        print("stopped:", e); sys.exit(1)
    except Exception as e:  # no names, addresses or tokens in the public log
        print("failed:", type(e).__name__, getattr(getattr(e, "response", None), "status_code", "")); sys.exit(1)
