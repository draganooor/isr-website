"""Push messages from Mission Control to the residents' phones (ISR app, Dragan 21.12.2026).

Devices: residentPush/{uid}.tokens, the app's push tokens (without the "app:" prefix) of every device where the resident
is logged into Mission Control in the app (resident/app.js writes them on login). Sent as native notifications
(scripts/app_push.py); a tap opens the page of Mission Control given as url.

Messages (all one-time, the caller knows when something new happened):
- payment(): the Patreon charge was declined (scripts/patreon_logins.py locks the login)
- spin(): a new prize wheel spin is ready (scripts/prize_wheel.py issue)
- photos(): ISR marked a photo of the resident "no" in the admin tab "Fotos" (photoPicks/{slug}.v), checked in the
  calendar sync loop; photos already marked before 21.12.2026 are not announced.
Texts in English like Mission Control's default; the resident's language (residentPush/{uid}.lang) can get its own
texts later.
"""
import json
import app_push
import paypal_donations as pp

FCM = "https://fcm.googleapis.com/v1/projects/{}/messages:send"


def send(s, project, uid, title, body, url="resident/", tag="isr-mc", dry=False):
    """Sends one notification to every app device of this resident. Returns the number of devices reached."""
    if not uid:
        return 0
    fs = pp.FS(s, project)
    d = fs.get(f"residentPush/{uid}") or {}
    toks = [t for t in (d.get("tokens") or []) if isinstance(t, str) and t]
    sent, dead = 0, []
    for tok in toks:
        if dry:
            print("resident push (dry):", uid, tok[:10], title); sent += 1; continue
        r = s.post(FCM.format(project), json={"message": app_push.message(tok, title, body, 3 * 86400, url=url, tag=tag, data={"kind": tag})}, timeout=30)
        if r.ok:
            sent += 1
        elif r.status_code == 404 or "UNREGISTERED" in r.text or ("INVALID_ARGUMENT" in r.text and "token" in r.text.lower()):
            dead.append(tok)
        else:
            print("resident push: FCM error", r.status_code, r.text[:300])
    if dead and not dry:
        fs.set(f"residentPush/{uid}", {"tokens": [t for t in toks if t not in dead]})
    return sent


def payment(s, project, uid, dry=False):
    return send(s, project, uid, "Your Patreon payment didn't go through",
                "Your Mission Control access is paused. Please check your payment on Patreon: everything unlocks by itself once it goes through.",
                url="resident/", tag="mc-payment", dry=dry)


def spin(s, project, uid, dry=False):
    return send(s, project, uid, "Your prize wheel spin is ready 🎡",
                "Open Mission Control and give the wheel a spin.", url="resident/", tag="mc-wheel", dry=dry)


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
        n = sum(1 for k in new if k.startswith(slug + "|"))
        for uid, a in fs.query("access", "slug", slug):
            if a.get("role") == "guest":
                continue
            sent += send(s, project, uid, "A photo of yours was not approved" if n == 1 else f"{n} photos of yours were not approved",
                         "We only use sharp, professional portraits with your face clearly visible. Please upload a better one under Your Page.",
                         url="resident/#page", tag="mc-photo", dry=dry)
    if not dry and (new or (done - now)):
        fs.set("private/photoNoPushed", {"data": json.dumps(sorted(now))})
    return f"photo push: {len(new)} new mark(s), {sent} notification(s)"
