"""Tells every resident whose page is hidden for a weak photo (photo-hidden.json, Dragan 19.12.2026) once by email,
from ISR's resident address (Trigger Email extension, mail/ collection): "upload a better photo under Your page".
Runs when photo-hidden.json changes on main (and by hand). Each DJ gets the mail only once (photoNotice/{slug}); since
Dragan's photo standard (19.12.2026) it is the standard mail (portal/photo-standard-mail.js, photoStandard/{slug}).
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
# Dragan's photo standard (19.12.2026, his 3 model photos): what Claude saw on each of the 91 pages that missed it, one by one.
# Keys = portal/photo-standard-mail.js REASON keys. These DJs get the standard mail (with the 3 model photos) even if they had the
# first photo mail already. Reasons of 9 DJs updated on 26.12.2026 after their new photos (checked again by Claude). Every page hidden from now on gets the standard mail too (once, photoStandard/{slug}).
WHY2 = {
    "dj-alex-lees": ["decks"], "st-rm": ["decks", "busy"], "b-a-r-t-w": ["text"], "dj-pleasure": ["face"],
    "el-ay-kay": ["selfie", "closeup"], "spee-deejay": ["text"], "djcj": ["decks", "dark"], "pm2am": ["busy", "small"],
    "dj-ka-h-register": ["decks"], "dj-eve-lin": ["decks"], "nolimit-dj": ["cut"], "dj-g-i-o-giovanni": ["small"],
    "dj-karl-donovan": ["decks"], "r-jay": ["small"], "hellaehill": ["closeup", "busy"], "antonia-deeson": ["decks"],
    "david-cee": ["busy", "gaze"], "g-teo": ["decks"], "chester-c": ["busy"], "kelulu": ["busy"],
    "antonio-fenicelli": ["text"], "dj-erikk-raphael": ["small", "gaze"], "will-j": ["selfie", "closeup"], "jay-livin": ["small"],
    "stas": ["small"], "georgie-b": ["gaze"], "maxim-beller": ["decks", "gaze"], "ivanfajardo": ["dark", "gaze"],
    "lp-remix": ["decks"], "heidi-b": ["text"], "yaz-kay": ["text", "closeup"], "dj-xx2": ["closeup", "dark"],
    "dj-steve-ph": ["selfie", "busy"], "deejayfly": ["decks", "dark"], "dj-leniwave": ["small"], "dj-sabsonic": ["text", "closeup"],
    "gemstone-james": ["busy"], "mani": ["gaze", "text"], "rakiri": ["face", "busy"], "dee-j-pava": ["decks", "busy"],
    "midular": ["text", "closeup"], "maiknifiko": ["selfie"], "dr-gee": ["decks"], "messy-jordan": ["filter", "closeup"],
    "dennis-feldmann": ["decks", "text"], "dj-luigi": ["decks"], "joey-se": ["filter", "closeup"], "mark-birdage": ["selfie", "dark"],
    "scotty-bounce": ["decks"], "lenardj": ["decks"], "phonomoon": ["decks"], "dj-bk": ["decks"],
    "dj-speedy": ["closeup"], "dj-akoj": ["gaze"], "tian-maier": ["small", "busy"], "francesco-effe-deejay": ["dark"],
    "philoop-2-0": ["decks"], "ian-p": ["selfie", "closeup"], "oneofyou": ["decks"], "spacemonkey": ["text", "gaze"],
    "nyc-og-dj-bonds": ["closeup"], "dj-dan-carver": ["selfie", "filter"], "frank-tyra": ["cut", "closeup"], "dj-kevin-rucker": ["decks"],
    "dj-la-x": ["decks"], "jan-syre": ["busy"], "dj-mapj": ["selfie", "closeup"], "will-stock": ["decks"],
    "james-bidwell": ["decks"], "alex-mac": ["decks"], "luca-pigatto": ["decks"], "souljan": ["busy", "small"],
    "bookings-yugothebishop": ["gaze"], "deep-k": ["busy"], "sir-phelentine": ["decks"], "dj-cuccino": ["busy"],
    "paul-scenic": ["cut"], "john-alenca": ["small"], "smbeats": ["text"], "dj-iperformer": ["small"],
    "smiley": ["selfie"], "alex-malagoli": ["text"], "kas-money": ["decks"], "genia-dj": ["decks", "text"],
    "frankie-wright": ["dark", "cut"], "cfbt": ["bright"], "pkb": ["selfie", "busy"], "dj-ronybee": ["filter", "gaze"],
    "mourad-kohail": ["small"], "nick-sancilio": ["text"], "p-la-cangri-boss-of-the-block": ["gaze"],
}
LANGS = {"en", "de", "es", "it", "fr", "pt", "nl", "da", "cs", "el", "et", "fi", "hu", "bg", "hr", "bs", "sr", "tr", "ja",
         "ar", "he", "pl", "ro", "sk", "sl", "mk", "sq", "sv", "no", "lt", "lv", "ru", "uk", "ca", "zh", "ko", "hi", "id", "vi", "th"}


def lang_of(accs):
    # the language the DJ picked in Mission Control (access/{uid}.lang, Dragan 19.12.2026) comes first
    for a in accs:
        if str(a.get("lang") or "") in LANGS:
            return a["lang"]
    for a in accs:
        for l in a.get("langs") or []:
            c = str(l).lower().split("-")[0]
            c = {"sh": "sr", "nb": "no", "nn": "no", "iw": "he", "in": "id"}.get(c, c)
            if c in LANGS:
                return c
    return "en"

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    hidden = json.load(open(os.path.join(ROOT, "photo-hidden.json"), encoding="utf-8"))
    # mail only, the page stays online (Dragan 26.12.2026: "verschicke die E-Mail, aber lass die Websites online")
    notify = json.load(open(os.path.join(ROOT, "photo-notify.json"), encoding="utf-8"))
    page_hidden = set(hidden)
    hidden = {**{k: "" for k in notify}, **hidden}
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
        if fs.get(f"photoStandard/{slug}") or (fs.get(f"photoNotice/{slug}") and slug not in WHY2):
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
        why = WHY2.get(slug) or ([REASONS[slug]] if slug in REASONS else [])
        msg = render("photo2", name=name, site=SITE, lang=lang, why=why, visible=slug not in page_hidden, examples=[f"{SITE}img/photo-examples/{i}.jpg" for i in (1, 2, 3)])
        for to in dict.fromkeys(a["email"].strip().lower() for a in accs):
            fs.add("mail", {"to": to, "kind": "photo-notice", "t": now, "message": msg})
        fs.set(f"photoNotice/{slug}", {"t": now.isoformat(), "mails": len(accs), "lang": lang})
        fs.set(f"photoStandard/{slug}", {"t": now.isoformat(), "mails": len(accs), "lang": lang})
        print(slug, "queued", lang); sent += 1
    print(sent, "mail(s) queued of", len(hidden), "hidden pages")


if __name__ == "__main__":
    main()
