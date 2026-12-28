"""Push messages from Mission Control to the residents' devices (ISR app Dragan 21.12.2026, browsers too since 22.12.2026).

Devices: residentPush/{uid}.tokens, the app's push tokens (without the "app:" prefix) of every device where the resident
is logged into Mission Control in the app (resident/app.js writes them on login), plus every device in
communityPush/{uid}.tokens (browsers, and "app:<token>"). App: native notification (scripts/app_push.py), browser: web push
(push-sw.js); a tap opens the page of Mission Control given as url.
Every resident gets all of them unless they switched one off under "Settings" in Mission Control
(communityPush/{uid}.prefs pay / wheel / photo, portal/community-push.js, Dragan 22.12.2026).

Messages (all one-time, the caller knows when something new happened):
- payment(): the Patreon charge was declined (scripts/patreon_logins.py locks the login)
- spin(): a new prize wheel spin is ready (scripts/prize_wheel.py issue)
- photos(): ISR marked a photo of the resident "no" in the admin tab "Fotos" (photoPicks/{slug}.v), checked in the
  calendar sync loop; photos already marked before 21.12.2026 are not announced.
Texts in the language the resident picked in Mission Control (access/{uid}.lang, Dragan 19.12.2026): see
scripts/resident_push_texts.py, English when a language is missing.
"""
import json
import app_push
import paypal_donations as pp
from community_push import prefs_of
from resident_push_texts import text

AREA = {"pay": "pay", "spin": "wheel", "photo": "photo"}  # message -> its switch in Mission Control
FCM = "https://fcm.googleapis.com/v1/projects/{}/messages:send"


def send(s, project, uid, kind, url="resident/", tag="isr-mc", dry=False):
    """Sends one notification (texts kind_t / kind_b in the resident's language) to every device of this resident.
    Returns the number of devices reached."""
    if not uid:
        return 0
    fs = pp.FS(s, project)
    d = fs.get(f"residentPush/{uid}") or {}
    c = fs.get(f"communityPush/{uid}") or {}
    if prefs_of(c)[AREA[kind]] == "off":
        return 0
    good = lambda x: [t for t in (x.get("tokens") or []) if isinstance(t, str) and t]
    toks = list(dict.fromkeys([app_push.APP_PREFIX + t for t in good(d)] + good(c)))  # each device once
    if not toks:
        return 0
    lang = (fs.get(f"access/{uid}") or {}).get("lang") or d.get("lang") or c.get("lang") or "en"
    title, body = text(lang, kind + "_t"), text(lang, kind + "_b")
    sent, dead = 0, set()
    for tok in toks:
        if dry:
            print("resident push (dry):", uid, tok[:10], title); sent += 1; continue
        if app_push.is_app(tok):
            msg = app_push.message(tok, title, body, 3 * 86400, url=url, tag=tag, data={"kind": tag})
        else:
            msg = {"token": tok, "data": {"kind": tag, "title": title, "body": body, "url": url, "tag": tag},
                   "webpush": {"headers": {"Urgency": "high", "TTL": str(3 * 86400)}, "notification": {"title": title, "body": body, "tag": tag}}}
        r = s.post(FCM.format(project), json={"message": msg}, timeout=30)
        if r.ok:
            sent += 1
        elif r.status_code == 404 or "UNREGISTERED" in r.text or ("INVALID_ARGUMENT" in r.text and "token" in r.text.lower()):
            dead.add(tok)
        else:
            print("resident push: FCM error", r.status_code, r.text[:300])
    if dead and not dry:
        if any(app_push.APP_PREFIX + t in dead for t in good(d)):
            fs.set(f"residentPush/{uid}", {"tokens": [t for t in good(d) if app_push.APP_PREFIX + t not in dead]})
        if any(t in dead for t in good(c)):
            fs.set(f"communityPush/{uid}", {"tokens": [t for t in good(c) if t not in dead]})
    return sent


def payment(s, project, uid, dry=False):
    return send(s, project, uid, "pay", url="resident/", tag="mc-payment", dry=dry)


def spin(s, project, uid, dry=False):
    return send(s, project, uid, "spin", url="resident/", tag="mc-wheel", dry=dry)


def photos(s, project, dry=False):
    """New "no" marks in photoPicks: one push per photo. State: private/photoNoPushed (list of "slug|url")."""
    fs = pp.FS(s, project)
    r = s.get(f"{fs.base}/photoPicks", params={"pageSize": 500}, timeout=30); r.raise_for_status()
    now = set()
    for doc in r.json().get("documents", []):
        slug = doc["name"].rsplit("/", 1)[1]
        v = pp._val(doc.get("fields", {}).get("v", {"mapValue": {}})) or {}
        now |= {f"{slug}|{url}" for url, mark in v.items() if mark == "no"}
    st = fs.get("private/photoNoPushed")
    if st is None:  # first run: what is already marked is old news
        if not dry:
            fs.set("private/photoNoPushed", {"data": json.dumps(sorted(now))})
        return f"photo push: started, {len(now)} earlier mark(s) not announced"
    done = set(json.loads(st.get("data") or "[]"))
    new = sorted(now - done)
    sent = 0
    for slug in sorted({k.split("|", 1)[0] for k in new}):
        for uid, a in fs.query("access", "slug", slug):
            if a.get("role") in ("guest", "preview") or a.get("disabled"):
                continue
            sent += send(s, project, uid, "photo", url="resident/#page", tag="mc-photo", dry=dry)
    if not dry and (new or (done - now)):
        fs.set("private/photoNoPushed", {"data": json.dumps(sorted(now))})
    return f"photo push: {len(new)} new mark(s), {sent} notification(s)"
