"""Ibiza news rotation for news.json (headline, short teaser, link, image) from public RSS feeds.
Runs every 8 hours: the freshest story not shown before goes on top, the bottom one drops off, so the site always
shows 21 stories. If there are fewer than 21 (first run), it fills up with the newest candidates.
Only headlines and short teasers are shown; every item links to the original article."""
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
    ("Bing", "https://www.bing.com/news/search?q=Ibiza+club&qft=sortbydate%3d%221%22&format=rss"),
    ("Bing", "https://www.bing.com/news/search?q=Ibiza+DJ&qft=sortbydate%3d%221%22&format=rss"),
    ("Bing", "https://www.bing.com/news/search?q=Ibiza+house+music&qft=sortbydate%3d%221%22&format=rss"),
    ("Bing", "https://www.bing.com/news/search?q=Ibiza+beach+club&qft=sortbydate%3d%221%22&format=rss"),
    ("Bing", "https://www.bing.com/news/search?q=Ibiza+beach+bar&qft=sortbydate%3d%221%22&format=rss"),
    ("Bing", "https://www.bing.com/news/search?q=Ibiza+nightlife&qft=sortbydate%3d%221%22&format=rss"),
]
KEEP = 21                 # stories on the site
SEEN_FILE = "news-seen.json"   # every story link ever shown, so a dropped story never comes back
SCENE = re.compile(r"\bdj|club|beach ?bar|chiringuito|nightlife|sunset|terrace|venue|dance|party|parties|house|techno|music|track|closing|opening|festival|residen|line-?up|ushua|amnesia|pacha|h[iï] ibiza|unvrs|dc-?10|circoloco|balearic", re.I)
NOT_SCENE = re.compile(r"(classic|classics|anthems|style) ibiza|ibiza[- ](classics|anthems|style|night)|vape|tax\b|property|airport|ferry|police|holiday deal|tanker|capsiz|crash|dead\b|died|arrest|court|hotel deal|yoga", re.I)
# Only Ibiza and its house scene: the island, its clubs and venues
IBIZA = re.compile(r"ibiza|eivissa|balearic|amnesia|pacha|ushua[iï]a|h[iï] ibiza|dc-?10|ibiza rocks|caf[eé] del mar|sant antoni|playa d.en bossa|cova santa|akasha|unvrs|circoloco|ant(?:ology)? ibiza", re.I)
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

def og_image(url):
    """Fallback: read the article page's og:image when the feed has no picture."""
    try:
        r = requests.get(url, timeout=15, headers={"User-Agent": "Mozilla/5.0 (ISR news)"})
        for tag in OG.findall(r.text[:300000]):
            m = re.search(r'content=["\']([^"\']+)', tag)
            if m and m.group(1).startswith("https://"):
                return html.unescape(m.group(1))
    except Exception:
        pass
    return None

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
        for it in entries[:60]:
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
            if "bing.com/news/apiclick" in link:
                from urllib.parse import urlparse, parse_qs
                link = (parse_qs(urlparse(link).query).get("url") or [""])[0]
            if time.time() - ts > 120 * 86400:
                continue
            if not SCENE.search(title + " " + raw) or NOT_SCENE.search(title):
                continue
            if not title or not link.startswith("https://") or link in seen:
                continue
            if not IBIZA.search(title):
                continue
            seen.add(link)
            image = img_of(it, raw)
            src = source
            if source == "Bing":
                src = next((c.text for c in it if c.tag.endswith("Source") and c.text), "News")
            items.append({"title": title, "teaser": text(raw), "url": link, "source": src,
                          "image": image if image and image.startswith("https://") else None, "ts": int(ts)})
            n += 1
        print("ok", source, url, n)
    items.sort(key=lambda x: -x["ts"])
    load = lambda f, d: json.load(open(os.path.join(ROOT, f), encoding="utf-8")) if os.path.exists(os.path.join(ROOT, f)) else d
    shown = [o for o in load("news.json", []) if IBIZA.search(o["title"]) and not NOT_SCENE.search(o["title"])]
    seen_urls = set(load(SEEN_FILE, [])) | {o["url"] for o in shown}
    seen_titles = {o["title"].lower() for o in shown}
    fresh = [i for i in items if i["url"] not in seen_urls and i["title"].lower() not in seen_titles]
    fresh.sort(key=lambda x: (time.time() - x["ts"] > 7 * 86400, not x["image"], -x["ts"]))   # this week first, with a picture first
    now = int(time.time())
    if fresh:                                                     # one new story on top per run
        pick = fresh.pop(0); pick["added"] = now; shown.insert(0, pick)
    if len(shown) < KEEP:                                          # first run / quiet weeks: fill up below
        fresh.sort(key=lambda x: -x["ts"])
        shown += [dict(f, added=f["ts"]) for f in fresh[:KEEP - len(shown)]]
    for o in shown:
        o.setdefault("added", o["ts"])
    shown.sort(key=lambda x: -x["added"])
    out = shown[:KEEP]
    for i in out:
        if i["image"]:
            i["image"] = html.unescape(i["image"])
        else:
            i["image"] = og_image(i["url"])
    print("with image:", sum(1 for i in out if i["image"]), "of", len(out), "| on top:", out[0]["title"] if out else "-")
    json.dump(out, open(os.path.join(ROOT, "news.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(sorted(seen_urls | {i["url"] for i in out})[-2000:], open(os.path.join(ROOT, SEEN_FILE), "w", encoding="utf-8"), indent=0)
    print("news items:", len(out))

if __name__ == "__main__":
    main()
