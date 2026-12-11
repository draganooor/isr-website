"""Ibiza news rotation for news.json (headline, short teaser, link, image) from public RSS feeds.
Runs every 8 hours: the freshest story not shown before goes on top, the bottom one drops off, so the site always
shows 21 stories. If there are fewer than 21 (first run), it fills up with the newest candidates.
Only headlines and short teasers are shown; every item links to the original article.
Every story is about Ibiza AND entertainment (music, house, clubs, events, celebrities), never politics, and the original
article must be in English: nothing is translated."""
import html, json, os, re, time
from email.utils import parsedate_to_datetime
import requests
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FEEDS = [
    ("Mixmag", "https://mixmag.net/rss.xml"),
    ("DJ Mag", "https://djmag.com/rss.xml"),
    ("DJ Mag", "https://djmag.com/feeds/news"),
    ("Ibiza Spotlight", "https://www.ibiza-spotlight.com/rss.xml"),
    ("Resident Advisor", "https://ra.co/xml/news.xml"),
    ("EDM.com", "https://edm.com/.rss/full/"),
    ("Dancing Astronaut", "https://dancingastronaut.com/feed/"),
    ("We Rave You", "https://weraveyou.com/feed/"),
    ("Magnetic Magazine", "https://www.magneticmag.com/.rss/full/"),
    ("Data Transmission", "https://datatransmission.co/feed/"),
    ("Ibiza Spotlight", "https://www.ibiza-spotlight.com/feeds/news.xml"),
    ("Ibiza Live Radio", "https://ibizaliveradio.com/feed/"),
    ("Ibiza Global Radio", "https://www.ibizaglobalradio.com/feed/"),
    ("Pure Ibiza Radio", "https://www.pureibizaradio.com/feed/"),
    ("Ibiza Spotlight", "https://www.ibiza-spotlight.com/night/news/rss.xml"),
    ("The Ibizan", "https://theibizan.com/feed/"),
    ("Bing", "https://www.bing.com/news/search?q=Ibiza+club&qft=sortbydate%3d%221%22&format=rss"),
    ("Bing", "https://www.bing.com/news/search?q=Ibiza+DJ&qft=sortbydate%3d%221%22&format=rss"),
    ("Bing", "https://www.bing.com/news/search?q=Ibiza+house+music&qft=sortbydate%3d%221%22&format=rss"),
    ("Bing", "https://www.bing.com/news/search?q=Ibiza+beach+club&qft=sortbydate%3d%221%22&format=rss"),
    ("Bing", "https://www.bing.com/news/search?q=Ibiza+beach+bar&qft=sortbydate%3d%221%22&format=rss"),
    ("Bing", "https://www.bing.com/news/search?q=Ibiza+nightlife&qft=sortbydate%3d%221%22&format=rss"),
] + [("Bing", f"https://www.bing.com/news/search?q={q}&qft=sortbydate%3d%221%22&format=rss") for q in
     ("Ushuaia+Ibiza", "Pacha+Ibiza", "Amnesia+Ibiza", "Hi+Ibiza", "DC10+Ibiza", "Ibiza+beach", "Ibiza+closing+party", "Ibiza+opening+party")] + [
    ("Bing", f"https://www.bing.com/news/search?q={q}&format=rss") for q in      # by relevance: reaches further back, for filling up
    ("Ibiza+club", "Ibiza+DJ", "Ibiza+house+music", "Ibiza+beach+club", "Ibiza+nightlife", "Ibiza+season+2026", "Ibiza+superclub", "Ibiza+techno",
     "UNVRS+Ibiza", "Circoloco+Ibiza", "Cafe+del+Mar+Ibiza", "Ibiza+residency", "Ibiza+festival", 
     "Ibiza+Rocks", "Ibiza+sunset",
     "Ibiza+yacht", "Ibiza+superyacht", "Ibiza+villa+star", "Ibiza+celebrity", "Ibiza+Messi", "Ibiza+Rosberg",
     "Ibiza+footballer", "Ibiza+luxury")]
# English market (mkt=en-US / en-GB): English-language sources, so more stories survive the English-only check
FEEDS += [("Bing", f"https://www.bing.com/news/search?q={q}&format=rss&setlang=en&mkt={m}") for m in ("en-US", "en-GB") for q in
          ("Ibiza+club", "Ibiza+DJ", "Ibiza+house+music", "Ibiza+residency", "Ibiza+party", "Ibiza+nightlife", "Ibiza+celebrity", "Ibiza+2027",
           "Ushuaia+Ibiza", "Pacha+Ibiza", "Amnesia+Ibiza", "Hi+Ibiza", "UNVRS+Ibiza", "DC10+Ibiza", "Circoloco", "Ibiza+Rocks", "Cafe+del+Mar+Ibiza",
           "Ibiza+Calvin+Harris", "Ibiza+David+Guetta", "Ibiza+Carl+Cox", "Ibiza+Black+Coffee", "Ibiza+Solomun", "Ibiza+Fisher+DJ",
           "Ibiza+Glitterbox", "Ibiza+Defected", "Ibiza+elrow", "Ibiza+Ministry+of+Sound", "Ibiza+Music+On", "Ibiza+ANTS", "Ibiza+Paradise+Jamie+Jones",
           "Ibiza+Swedish+House+Mafia", "Ibiza+Martin+Garrix", "Ibiza+yacht+star", "Ibiza+holiday+star")]
KEEP = 21                 # stories on the site
PIN_FILE = "news-pinned.json"  # pinned stories: stay on top until "until", replaced only by a newer story about the same person or venue
SEEN_FILE = "news-seen.json"   # every story link ever shown, so a dropped story never comes back
SCENE = re.compile(r"\bdj|yacht|yate|superyacht|boat|barco|catamaran|villa|mansion|mansión|luxury|lujo|lujoso|celebrit|famos|stars?\b|estrellas?\b|footballer|futbolista|messi|rosberg|ronaldo|beckham|neymar|kardashian|gossip|cotilleo|honeymoon|luna de miel|vacaciones|holidays?\b|paparazz|influencer|supermodel|model\b|modelo|club|beach ?bar|chiringuito|nightlife|sunset|terrace|venue|dance|party|parties|house|techno|music|track|closing|opening|festival|residen|line-?up|ushua|amnesia|pacha|h[iï] ibiza|unvrs|dc-?10|circoloco|balearic", re.I)
NOT_SCENE = re.compile(r"(classic|classics|anthems|style) ibiza|ibiza[- ](classics|anthems|style|night)|vape|tax\b|airport|ferry|police|holiday deal|tanker|capsiz|crash|dead\b|died|arrest|court|hotel deal|yoga|restaurant|tapas", re.I)
# Only Ibiza and its house scene: the island, its clubs and venues
IBIZA = re.compile(r"ibiza|eivissa|balearic|amnesia|pacha|ushua[iï]a|h[iï] ibiza|dc-?10|ibiza rocks|caf[eé] del mar|sant antoni|playa d.en bossa|cova santa|akasha|unvrs|circoloco|ant(?:ology)? ibiza", re.I)
# stories about Ibiza brands abroad, or not in a Latin script (the site is read in English / European languages)
ABROAD = re.compile(r"dub[aá]i|barcelona|shôko|world.s most exclusive|melbourne|sidney myer|music bowl|australia|sydney|brooklyn|new york|nyc|miami|tokyo|shibuya|dubai|london|k[öo]ln|cologne|berlin|paris|las vegas|mykonos|tulum|return(s|ing)? to (?!ibiza)|phuket|thailand|bali\b|asia\b|india\b|china|singapore|hong kong|mexico|brazil|argentina|cape town|south africa|egypt|malta|croatia|greece|portugal|lisbon|amsterdam|madrid|milan|rome|world tour|u\.s\.|\busa?\b|america|canada|\btour\b", re.I)
# Ibiza parties, clubs and DJs abroad (Circoloco in Phuket, a winter festival in Tulum ...) are welcome when it is about the music
MUSIC = re.compile(r"\bdj|music|house|techno|trance|electronic|party|parties|festival|club|rave|residen|line-?up|b2b|set\b|"
                   r"circoloco|ushua|amnesia|pacha|h[iï] ibiza|unvrs|dc-?10|cafe del mar|caf[eé] del mar|ibiza rocks|ants\b|elrow|glitterbox|music on", re.I)
def not_abroad(t):
    return not ABROAD.search(t) or MUSIC.search(t)
NON_LATIN = re.compile(r"[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F\u20AC\u2122\[\]]")
# sources never taken over, by name or by domain (Dragan, 09.12.2026: no news from The Sun)
BLOCK_SOURCES = {"the sun"}
BLOCK_DOMAINS = ("thesun.co.uk", "thesun.ie", "the-sun.com")
# exception (Dragan, 11.12.2026): personal stories of the very big sports stars with a home or life on Ibiza (Messi, Zidane, ...) may stay
STARS = re.compile(r"messi|zidane|ronaldo|beckham|neymar|rosberg|ibrahimovi|benzema|mbapp[eé]|guardiola", re.I)
PERSONAL = re.compile(r"villa|house|home|mansion|mansión|casa|yacht|yate|holiday|vacation|vacaciones|family|familia|wife|girlfriend|kids|children|"
                      r"birthday|wedding|honeymoon|party|parties|dinner|beach|summer", re.I)
def star_story(t):
    return bool(STARS.search(t) and IBIZA.search(t) and PERSONAL.search(t))
def blocked_source(item):
    t = (item.get("title") or "") + " " + (item.get("teaser") or "")
    host = re.sub(r"^www\.", "", (item.get("url") or "").split("/")[2] if "//" in (item.get("url") or "") else "")
    return (item.get("source") or "").strip().lower() in BLOCK_SOURCES or any(host == d or host.endswith("." + d) for d in BLOCK_DOMAINS) \
        or bool(BLOCK_TOPICS.search((item.get("title") or "") + " " + (item.get("teaser") or ""))) \
        or (("sport" in (item.get("source") or "").lower() or "sport" in host or bool(SPORT.search(t))) and not star_story(t))
# topics never taken over, checked on headline and teaser (Dragan, 11.12.2026: no news about the video game GTA)
# no sports news at all (Dragan, 11.12.2026), also from sports sections such as Yahoo Sports
SPORT = re.compile(r"\bsports?\b|tennis|alcaraz|nadal|djokovic|\batp\b|\bwta\b|golf|formula ?1|\bf1\b|grand prix|motogp|\bnba\b|\bnfl\b|\bufc\b|"
                   r"boxing|boxer|cricket|rugby|olympic|athlete|tournament|premier league|champions league|la liga|padel|cycling|marathon runner|running race|triathlon", re.I)
BLOCK_TOPICS = re.compile(r"\bgta\b|\bgta ?(vi|6|v|5)\b|grand theft auto|vice city", re.I)
BLOCK = set(json.load(open(os.path.join(ROOT, "news-block.json")))) if os.path.exists(os.path.join(ROOT, "news-block.json")) else set()
# no politics and no dull local news, in Spanish, Catalan and English; checked on headline and teaser
POLITICS = re.compile(r"pol[ií]tic|psoe|\bpp\b|vox\b|podemos|sumar\b|s[aá]nchez|armengol|prohens|feij[oó]o|govern|gobierno|consell|ayuntamiento|ajuntament|council|mayor\b|alcald|minist|parlament|elecci|election|senad|diputad|congreso|partido|ley\b|law\b|decree|decreto|protest|manifestaci|huelga|strike|vivienda|housing|immigra|inmigra|pateras?|migrant|okupa|tribunal|juzgado|fiscal|sentencia|impuesto|ecotasa|tourist tax", re.I)
DULL = re.compile(r"exhibition|exposici[oó]n|exposici[oó]|gastronom|squid|calamar|conferenc|jornadas?\b|charla|homenaje|tribute to|obras|roadworks|tr[aá]fico|traffic|weather|tiempo en|lluvia|rain\b|school|colegio|hospital|sanidad|health|bus\b|autob[uú]s|water|agua\b|basura|rubbish|museum|museo|book|libro|anniversary of|aniversario de", re.I)
# besides Ibiza, every story must be about entertainment: music (above all house), clubs, parties, events or celebrities
FUN = re.compile(r"\bdj|music|house|techno|trance|electronic|\bedm\b|anthem|vinyl|record label|track|song|album|single\b|remix|club(?!.{0,3}de f)|party|parties|nightlife|dance|danc|rave|festival|concert|gig\b|show\b|"
                 r"line-?up|residen|opening|closing|season|sunset|award|celebrit|famous|star\b|stars\b|singer|rapper|actor|actress|model\b|influencer|"
                 r"footballer|messi|ronaldo|beckham|kardashian|yacht|paparazz|honeymoon|christmas|festive|ushua|amnesia|pacha|h[iï] ibiza|unvrs|dc-?10|circoloco", re.I)
# not entertainment, even when a club or a star is named: food, sport, crime, business, hotels, buildings
NOT_FUN = re.compile(r"michelin|restaurant|gastronom|where to eat|\beat\b|food|chef|dining|football club|fútbol|soccer|\bud ibiza|la liga|sponsor|"
                     r"missing|disappear|investigat|murder|stabb|drown|robbery|theft|drug|hotel (buys|deal|sale)|buys a hotel|real estate|property|"
                     r"architect|fortress|investor|acquisition|takeover|shares\b|profit|revenue", re.I)
# what matters most right now (Dragan, 11.12.2026): the big clubs and parties, their line-ups and resident DJs, and what is being planned.
# Such stories go first, both for the new story every 8 hours and when filling up
PRIORITY = re.compile(r"ushua|amnesia|pacha|h[iï] ibiza|unvrs|dc-?10|circoloco|ibiza rocks|caf[eé] del mar|\beden\b|o beach|destino|cova santa|akasha|"
                      r"music on|\bants\b|elrow|glitterbox|paradise|defected|ministry of sound|"
                      r"line-?up|residen|opening|closing|announce|unveil|reveal|returns? to ibiza|party|parties|season|2027|b2b|takeover", re.I)
def priority(item):
    return bool(PRIORITY.search(item["title"]))
def clean_story(title, teaser=""):
    t = title + " " + teaser
    return not POLITICS.search(t) and not DULL.search(title) and not NOT_FUN.search(t) and FUN.search(t)
def ok_story(title):
    return clean_story(title) and IBIZA.search(title) and not NOT_SCENE.search(title) and not_abroad(title) and not NON_LATIN.search(title)
# stories from Ibiza's own papers, or found by an Ibiza search, often don't say "Ibiza" in the headline:
# then the teaser must mention the island and the headline itself must be clearly about clubs, DJs or beach bars
STRICT = re.compile(r"\bdj|yacht|yate|superyacht|boat|barco|catamaran|villa|mansion|mansión|luxury|lujo|lujoso|celebrit|famos|stars?\b|estrellas?\b|footballer|futbolista|messi|rosberg|ronaldo|beckham|neymar|kardashian|gossip|cotilleo|honeymoon|luna de miel|vacaciones|holidays?\b|paparazz|influencer|supermodel|model\b|modelo|club|discoteca|disco\b|party|fiesta|house music|techno|beach ?bar|chiringuito|nightlife|ocio nocturno|closing|opening|cierre|residen|line-?up|festival|ushua|amnesia|pacha|h[iï] ibiza|unvrs|dc-?10|circoloco|caf[eé] del mar|sunset", re.I)
LOCAL = {"Ibiza Spotlight", "The Ibizan", "Pure Ibiza Radio"}
def ok_local(title, teaser, source):
    return clean_story(title, teaser) and (source in LOCAL or IBIZA.search(teaser)) and STRICT.search(title) and not NOT_SCENE.search(title) \
        and not_abroad(title + " " + teaser) and not NON_LATIN.search(title)
def same_story(a, b):
    import difflib
    if a.get("image") and a.get("image") == b.get("image"):
        return True
    if a.get("ihash") and b.get("ihash") and sum(x != y for x, y in zip(a["ihash"], b["ihash"])) < 20:
        return True
    if difflib.SequenceMatcher(None, a["title"].lower(), b["title"].lower()).ratio() > .6:
        return True
    big = lambda t: {" ".join(p) for w in [[x for x in re.findall(r"[a-zà-ÿ0-9\[\]]+", t.lower()) if len(x) > 3 and x not in STOP]] for p in zip(w, w[1:])}
    return bool(big(a["title"]) & big(b["title"]))             # e.g. both mention "golden moon": same topic
STOP = {"ibiza", "eivissa", "club", "clubs", "beach", "with", "from", "this", "that", "season", "2026", "2027", "para", "como", "los", "las", "best", "world", "mejor", "mejores"}
NS = {"media": "http://search.yahoo.com/mrss/", "content": "http://purl.org/rss/1.0/modules/content/", "atom": "http://www.w3.org/2005/Atom"}

def text(s, n=220):
    s = html.unescape(re.sub(r"<[^>]+>", " ", s or ""))
    s = " ".join(s.split())
    return (s[: n - 1].rsplit(" ", 1)[0] + "…") if len(s) > n else s

def img_of(it, raw):
    for tag in ("media:content", "media:thumbnail"):
        e = it.find(tag, NS)
        if e is not None and e.get("url"):
            return e.get("url")
    e = it.find("enclosure")
    if e is not None and (e.get("type") or "").startswith("image"):
        return e.get("url")
    m = re.search(r'<img[^>]+src="(https://[^"]+)"', raw or "")
    return m.group(1) if m else None

OG = re.compile(r'<meta[^>]+(?:property|name)=["\'](?:og:image|twitter:image)(?::src)?["\'][^>]*>', re.I)

PAGE = {}

def page_info(url):
    """Reads the article page once: its og:image and its language (<html lang>, og:locale, content-language)."""
    if url in PAGE:
        return PAGE[url]
    img, lang = None, None
    try:
        r = requests.get(url, timeout=15, headers={"User-Agent": "Mozilla/5.0 (ISR news)", "Accept-Language": "en"})
        head = r.text[:300000]
        for tag in OG.findall(head):
            m = re.search(r'content=["\']([^"\']+)', tag)
            if m and m.group(1).startswith("https://"):
                img = html.unescape(m.group(1)); break
        m = re.search(r'<html[^>]*\blang=["\']?([a-zA-Z]{2})', head) or \
            re.search(r'<meta[^>]+property=["\']og:locale["\'][^>]*content=["\']([a-zA-Z]{2})', head) or \
            re.search(r'([a-zA-Z]{2})', r.headers.get("Content-Language", ""))
        lang = m.group(1).lower() if m else None
    except Exception:
        pass
    PAGE[url] = (img, lang)
    return PAGE[url]

def og_image(url):
    """Fallback: read the article page's og:image when the feed has no picture."""
    return page_info(url)[0]

IHASH = {}
BAD_IMG = re.compile(r"logo|placeholder|default|avatar|icon|favicon|blank|spacer", re.I)

def good_image(url):
    """Only large landscape photos that fill the news card nicely (not cut off, not blurry, not a logo)."""
    if not url or not url.startswith("https://") or BAD_IMG.search(url.split("?")[0]):
        return False
    try:
        from io import BytesIO
        from PIL import Image
        r = requests.get(url, timeout=20, headers={"User-Agent": "Mozilla/5.0 (ISR news)"})
        if len(r.content) > 12_000_000:
            return False
        im = Image.open(BytesIO(r.content)); w, h = im.size
        if w < 800 or not 1.4 <= w / h <= 2.05:
            return False
        g = im.convert("L").resize((16, 9)); gp = list(g.getdata()); gm = sum(gp) / len(gp)
        IHASH[url] = "".join("1" if v > gm else "0" for v in gp)          # tiny fingerprint to spot the same photo twice
        small = im.convert("L").resize((32, 20))
        px = list(small.getdata()); mean = sum(px) / len(px)
        return sum((v - mean) ** 2 for v in px) / len(px) > 150   # not an empty / single-colour graphic
    except Exception:
        return False

def best_image(item):
    for u in (og_image(item["url"]), item.get("image")):
        if u and good_image(html.unescape(u)):
            return html.unescape(u)
    return None

def text_lang(t):
    """Language of a headline + teaser via Google's free endpoint (None if it can't tell)."""
    try:
        r = requests.get("https://clients5.google.com/translate_a/t",
                         params={"client": "dict-chrome-ex", "sl": "auto", "tl": "en", "q": t[:500]}, timeout=20)
        d = r.json()[0]
        return d[1] if isinstance(d, list) else "en"         # a plain string means nothing had to be translated
    except Exception as e:
        print("language check failed", type(e).__name__)
        return None

NOT_EN_URL = re.compile(r"\.(es|it|fr|de|pt|nl|br|ar|mx|cat)(/|$)|/(es|it|fr|de|pt|nl|ca)/", re.I)

def english(item):
    """The site is in English and so must be the article behind every story: no translated teasers of Spanish,
    Italian, French ... articles. Checked on the headline + teaser and on the article page itself."""
    if text_lang(item["title"] + ". " + item.get("teaser", "")) != "en":
        return False
    lang = page_info(item["url"])[1]
    if lang:
        return lang == "en"
    return not NOT_EN_URL.search(item["url"].split("?")[0].replace("/en/", "/"))

JUNK_TEASER = re.compile(r"breaking news to your phone|no password required|sign up|subscribe", re.I)

def main():
    items, seen = [], set()
    for source, url in FEEDS:
        try:
            r = requests.get(url, timeout=20, headers={"User-Agent": "Mozilla/5.0 (ISR news)"})
            root = ET.fromstring(r.content)
        except Exception as e:
            print("skip", source, url, type(e).__name__)
            continue
        entries = root.findall(".//item") or root.findall(".//atom:entry", NS)
        n = 0
        for it in entries[:100]:
            title = text(it.findtext("title") or it.findtext("atom:title", namespaces=NS), 140)
            link = it.findtext("link") or ""
            if not link:
                le = it.find("atom:link", NS)
                link = le.get("href") if le is not None else ""
            raw = it.findtext("description") or it.findtext("content:encoded", namespaces=NS) or it.findtext("atom:summary", namespaces=NS) or ""
            date = it.findtext("pubDate") or it.findtext("atom:updated", namespaces=NS) or ""
            try:
                ts = parsedate_to_datetime(date).timestamp()
            except Exception:
                ts = time.time()
            if "yahoo.com" in link and "/RU=" in link:
                from urllib.parse import unquote
                link = unquote(link.split("/RU=", 1)[1].split("/RK=", 1)[0])
            if "bing.com/news/apiclick" in link:
                from urllib.parse import urlparse, parse_qs
                link = (parse_qs(urlparse(link).query).get("url") or [""])[0]
            if time.time() - ts > 180 * 86400:
                continue
            if not SCENE.search(title + " " + raw) or NOT_SCENE.search(title):
                continue
            if not title or not link.startswith("https://") or link in seen:
                continue
            local_ok = False
            if not clean_story(title, text(raw, 600)):
                continue
            if not ok_story(title):
                if not ok_local(title, text(raw, 600), source if source != "Bing" else next((c.text for c in it if c.tag.endswith("Source") and c.text), "")):
                    continue
                local_ok = True
            seen.add(link)
            image = img_of(it, raw)
            src = source
            if source == "Yahoo":
                src = (it.findtext("source") or "").strip() or re.sub(r"^www\.", "", link.split("/")[2])
            if source == "Bing":
                src = next((c.text for c in it if c.tag.endswith("Source") and c.text), "News")
            items.append({"title": title, "teaser": text(raw), "url": link, "source": src,
                          "image": image if image and image.startswith("https://") else None, "ts": int(ts), **({"local_ok": True} if local_ok else {})})
            n += 1
        print("ok", source, url, n)
    items.sort(key=lambda x: -x["ts"])
    load = lambda f, d: json.load(open(os.path.join(ROOT, f), encoding="utf-8")) if os.path.exists(os.path.join(ROOT, f)) else d
    now = int(time.time())
    old = load("news.json", [])
    pins = [p for p in load(PIN_FILE, []) if p.get("until", 0) > now]          # pins past their date fall back into the normal rotation
    by_url = {o["url"]: o for o in old}
    pins = [p for p in pins if p["url"] in by_url]
    pinned = [by_url[p["url"]] for p in pins]
    pinned_urls = {p["url"] for p in pins}
    shown = []
    for o in old:                                                  # re-check what is on the site, drop repeats of the same story
        if o["url"] in pinned_urls:
            continue
        if not clean_story(o["title"], o.get("teaser", "")) or o.get("lang") != "en":
            continue
        if (ok_story(o["title"]) or o.get("local_ok") and not_abroad(o["title"] + " " + o.get("teaser", ""))) and o["url"] not in BLOCK and not blocked_source(o) and not any(same_story(o, x) for x in shown):
            shown.append(o)
    seen_urls = set(load(SEEN_FILE, [])) | {o["url"] for o in shown + pinned}
    seen_titles = {o["title"].lower() for o in shown + pinned}
    fresh = [i for i in items if i["url"] not in BLOCK and not blocked_source(i) and i["url"] not in seen_urls and i["title"].lower() not in seen_titles]
    fresh.sort(key=lambda x: (time.time() - x["ts"] > 7 * 86400, not priority(x), -x["ts"]))   # this week first, big clubs/line-ups first, newest first
    rotate = os.environ.get("GITHUB_EVENT_NAME") == "schedule"     # manual runs only fill up, scheduled runs rotate
    for o in shown:
        o.setdefault("added", o["ts"])
    keep = []
    for o in shown:                                                # stories without a nice picture are replaced
        if not o.get("img_ok"):
            o["image"] = best_image(o); o["img_ok"] = bool(o["image"]); o["ihash"] = IHASH.get(o["image"])
        if o["img_ok"]:
            keep.append(o)
    shown = keep
    def take(n, added):
        got = []
        while fresh and len(got) < n:
            f = fresh.pop(0)
            if any(same_story(f, x) for x in shown + got + pinned) or not english(f):
                continue
            f["lang"] = "en"
            img = best_image(f)
            if img:
                f["image"] = img; f["ihash"] = IHASH.get(img)
            if img and not any(same_story(f, x) for x in shown + got + pinned):
                f.update(image=img, img_ok=True, added=added(f)); got.append(f)
        return got
    for k, p in enumerate(pins):                                   # a pinned story is only replaced by a newer one about the same person or venue
        key = re.compile("|".join(re.escape(w) for w in p["keys"]), re.I)
        for f in list(fresh):
            if f["ts"] <= pinned[k]["ts"] or not key.search(f["title"]) or not english(f):
                continue
            if any(same_story(f, x) for x in shown + pinned[:k] + pinned[k + 1:]):
                continue
            img = best_image(f)
            if not img:
                continue
            fresh.remove(f)
            f.update(lang="en", image=img, ihash=IHASH.get(img), img_ok=True, added=now)
            print("pin replaced:", pinned[k]["title"], "->", f["title"])
            pinned[k] = f; p.update(url=f["url"], title=f["title"])
            break
    if rotate:                                                     # one new story on top every 8 hours
        shown = take(1, lambda f: now) + shown
    room = KEEP - len(pinned)
    if len(shown) < room:                                          # first run / quiet weeks: fill up below
        fresh.sort(key=lambda x: (not priority(x), -x["ts"]))
        shown += take(room - len(shown), lambda f: min(f["ts"], min([o["added"] for o in shown] or [now]) - 1))
    shown.sort(key=lambda x: -x["added"])
    out = pinned + shown[:room]                                    # pinned stories always on top
    for i in out:
        if JUNK_TEASER.search(i.get("teaser", "")):
            i["teaser"] = ""
    print("with good image:", sum(1 for i in out if i.get("img_ok")), "of", len(out), "| on top:", out[0]["title"] if out else "-")
    json.dump(out, open(os.path.join(ROOT, "news.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(pins,
              open(os.path.join(ROOT, PIN_FILE), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(sorted(seen_urls | {i["url"] for i in out})[-2000:], open(os.path.join(ROOT, SEEN_FILE), "w", encoding="utf-8"), indent=0)
    print("news items:", len(out))

if __name__ == "__main__":
    main()
