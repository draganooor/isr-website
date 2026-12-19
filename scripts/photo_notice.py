"""Tells every resident whose page is hidden for a weak photo (photo-hidden.json, Dragan 19.12.2026) once by email,
from ISR's resident address (Trigger Email extension, mail/ collection): "upload a better photo under Your page".
Runs when photo-hidden.json changes on main (and by hand). Each DJ gets the mail only once (photoNotice/{slug}).
The address is the DJ's Mission Control login (access/{uid}.email, every paying patron has one).
Nothing personal is logged: only the slug and whether a mail was queued."""
import datetime as dt, json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from build_dj_calendars import session
from paypal_donations import FS, render, SITE

# languages the mail exists in (portal/notice-mail.js PHOTO); the DJ's language = the one they picked, else the first of their browser languages
# Mission Control saw at login (access/{uid}.langs) that we have, else English (Dragan 19.12.2026: "in their language")
# reason ISR named for one DJ, adds a sentence to the mail (portal/notice-mail.js WHY)
REASONS = {"newman": "closeup"}  # Dragan 19.12.2026: "sein Foto ist einfach zu sehr Close-up"
LANGS = {"en", "de", "es", "it", "fr", "pt", "nl", "da", "cs", "el", "et", "fi", "hu", "bg", "hr", "bs", "sr", "tr", "ja"}


def lang_of(accs):
    # the language the DJ picked in Mission Control (access/{uid}.lang, Dragan 19.12.2026) comes first
    for a in accs:
        if str(a.get("lang") or "") in LANGS:
            return a["lang"]
    for a in accs:
        for l in a.get("langs") or []:
            c = str(l).lower().split("-")[0]
            c = "sr" if c == "sh" else c
            if c in LANGS:
                return c
    return "en"

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    hidden = json.load(open(os.path.join(ROOT, "photo-hidden.json"), encoding="utf-8"))
    names = {r["slug"]: r["name"] for r in json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8"))}
    s, project = session()
    fs = FS(s, project)
    now = dt.datetime.now(dt.timezone.utc)
    sent = 0
    pmap = json.load(open(os.path.join(ROOT, "patreon-map.json"), encoding="utf-8"))
    cache = []
    def patrons():
        if not cache and os.environ.get("PATREON_TOKEN"):
            import sync_patreon
            cache.extend(sync_patreon.members(os.environ["PATREON_TOKEN"]))
        return cache
    for slug in hidden:
        if fs.get(f"photoNotice/{slug}"):
            continue
        accs = [a for _, a in fs.query("access", "slug", slug) if a.get("email") and not a.get("disabled") and a.get("role", "resident") != "guest"]
        if not accs:  # no login yet: the email of their Patreon membership (patreon-map.json)
            mid = pmap.get(slug)
            mail = next((m["email"] for m in patrons() if m["id"] == mid and m.get("email")), "") if mid else ""
            if not mail:
                print(slug, "no Mission Control login and no Patreon email, not sent"); continue
            accs = [{"email": mail}]
        page = fs.get(f"pages/{slug}") or {}
        name = names.get(slug) or page.get("name") or accs[0].get("name") or slug
        lang = lang_of(accs)
        msg = render("photo", name=name, site=SITE, lang=lang, why=REASONS.get(slug, ""))
        for to in dict.fromkeys(a["email"].strip().lower() for a in accs):
            fs.add("mail", {"to": to, "kind": "photo-notice", "t": now, "message": msg})
        fs.set(f"photoNotice/{slug}", {"t": now.isoformat(), "mails": len(accs), "lang": lang})
        print(slug, "queued", lang); sent += 1
    print(sent, "mail(s) queued of", len(hidden), "hidden pages")


if __name__ == "__main__":
    main()
