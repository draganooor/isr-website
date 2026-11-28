"""Collect all resident profiles (name, bio, photo) from the old Radio King site
and merge them into residents.json. Runs in GitHub Actions (see .github/workflows)."""
import io, json, os, re, sys, time, unicodedata
import requests
from bs4 import BeautifulSoup, NavigableString, Tag, Comment
from PIL import Image

BASE = "https://www.ibizastardustradio.com"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PHOTOS = os.path.join(ROOT, "photos")
LIMIT = int(os.environ.get("LIMIT", "0"))
S = requests.Session()
S.headers["User-Agent"] = "Mozilla/5.0 (ISR site migration)"

def get(url):
    for i in range(3):
        try:
            r = S.get(url, timeout=30)
            if r.status_code == 200:
                return r
        except requests.RequestException:
            pass
        time.sleep(2 * (i + 1))
    return None

def norm(s):
    s = unicodedata.normalize("NFKD", s or "")
    return "".join(c for c in s.lower() if c.isalnum())

def listing():
    links, seen, page = [], set(), 1
    while True:
        url = f"{BASE}/team" if page == 1 else f"{BASE}/team-{page}"
        r = get(url)
        if not r:
            break
        soup = BeautifulSoup(r.text, "html.parser")
        new = 0
        for a in soup.select("a[href]"):
            h = a["href"]
            if h.startswith("/"):
                h = BASE + h
            m = re.match(rf"{re.escape(BASE)}/team/([a-z0-9-]+)-(\d+)/?$", h)
            if m and h not in seen:
                seen.add(h); links.append((h, m.group(1))); new += 1
        if new == 0 or page > 20:
            break
        page += 1
        time.sleep(0.3)
    return links

SKIP = re.compile(r"^(\d[\d.,\s]*\s*(views?|vues?|aufrufe)?|home|residents|share|partager)$", re.I)
BLOCK = {"p", "div", "br", "li", "h2", "h3", "h4", "section", "article"}

def bio_after(h1):
    parts, cur = [], []
    for el in h1.next_elements:
        if isinstance(el, Tag):
            if el.name in ("form", "footer", "script", "style", "nav", "iframe"):
                if el.name in ("form", "footer"):
                    break
                continue
            if el.name in ("h1", "h2") and parts + cur:
                break
            if el.name in BLOCK and cur:
                parts.append(" ".join(cur)); cur = []
        elif isinstance(el, NavigableString) and not isinstance(el, Comment):
            if el.parent and el.parent.name in ("script", "style", "button", "label", "a"):
                continue
            t = " ".join(str(el).split())
            if t and not SKIP.match(t):
                cur.append(t)
    if cur:
        parts.append(" ".join(cur))
    return "\n\n".join(p for p in parts if len(p) > 1).strip()

def profile(url, slug):
    r = get(url)
    if not r:
        return None, None
    soup = BeautifulSoup(r.text, "html.parser")
    h1 = soup.find("h1")
    name = h1.get_text(" ", strip=True) if h1 else slug
    img = None
    for i in soup.find_all("img"):
        src = i.get("src") or i.get("data-src") or ""
        if "/upload/equipes/" in src:
            img = src if src.startswith("http") else BASE + src
            break
    box = soup.select_one(".afficher-content .wrap") or soup.select_one(".afficher-content")
    if box:
        for junk in box.select("div.col-xs-4, img, .infos-article, script, style"):
            junk.decompose()
        for br in box.find_all("br"):
            br.replace_with("\n")
        paras = []
        blocks = box.find_all(["p", "li", "h2", "h3", "h4"]) or [box]
        for b in blocks:
            for line in b.get_text("").split("\n"):
                t = " ".join(line.split())
                if t:
                    paras.append(t)
        if not box.find_all(["p", "li"]):
            paras = [" ".join(l.split()) for l in box.get_text("\n").split("\n") if l.strip()]
        bio = "\n\n".join(paras)
    else:
        bio = bio_after(h1) if h1 else ""
    return {"name": name, "slug": slug, "bio": bio, "photo_url": img, "source": url}, r.text

def save_photo(url, slug):
    r = get(url.replace("/normal/", "/original/")) or get(url)
    if not r or not r.headers.get("content-type", "").startswith("image"):
        r = get(url)
    if not r:
        return None
    try:
        im = Image.open(io.BytesIO(r.content)).convert("RGB")
        im.thumbnail((1200, 1200), Image.LANCZOS)
        path = os.path.join(PHOTOS, f"{slug}.jpg")
        im.save(path, "JPEG", quality=84, optimize=True, progressive=True)
        return f"photos/{slug}.jpg"
    except Exception as e:
        print("photo fail", slug, e)
        return None

def hero_images():
    """Homepage slideshow pictures (party photos) in original size."""
    r = get(BASE + "/")
    if not r:
        return
    srcs = []
    for m in re.findall(r'/upload/slide/normal/[A-Za-z0-9._-]+\.(?:jpe?g|png)', r.text):
        if m not in srcs:
            srcs.append(m)
    out = os.path.join(ROOT, "img", "hero")
    os.makedirs(out, exist_ok=True)
    names = []
    for i, src in enumerate(srcs[:24]):
        rr = get(BASE + src.replace("/normal/", "/original/")) or get(BASE + src)
        if not rr:
            continue
        try:
            im = Image.open(io.BytesIO(rr.content)).convert("RGB")
            im.thumbnail((2000, 2000), Image.LANCZOS)
            name = f"slide-{i + 1:02d}.jpg"
            im.save(os.path.join(out, name), "JPEG", quality=82, optimize=True, progressive=True)
            names.append({"src": f"img/hero/{name}", "w": im.width, "h": im.height})
        except Exception as e:
            print("hero fail", src, e)
    json.dump(names, open(os.path.join(out, "hero.json"), "w"), indent=1)
    print("hero images:", len(names))

def main():
    os.makedirs(PHOTOS, exist_ok=True)
    hero_images()
    links = listing()
    print("profiles found:", len(links))
    if LIMIT:
        links = links[:LIMIT]
    site, used, fails = [], {}, []
    for n, (url, slug) in enumerate(links):
        base = slug
        used[base] = used.get(base, 0) + 1
        if used[base] > 1:
            slug = f"{base}-{used[base]}"
        p, html = profile(url, slug)
        if not p:
            fails.append(url); continue
        if n == 0 and os.environ.get("DEBUG"):
            os.makedirs(os.path.join(ROOT, "debug"), exist_ok=True)
            open(os.path.join(ROOT, "debug", "sample-profile.html"), "w", encoding="utf-8").write(html)
        p["photo"] = save_photo(p.pop("photo_url"), slug) if p.get("photo_url") else None
        if not p["photo"]:
            p.pop("photo_url", None)
        site.append(p)
        time.sleep(0.3)
    json.dump(site, open(os.path.join(ROOT, "residents-site.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    # merge into residents.json (form bios win, they are newer)
    path = os.path.join(ROOT, "residents.json")
    cur = json.load(open(path, encoding="utf-8"))
    by_slug = {r["slug"]: r for r in cur}
    by_name = {norm(r["name"]): r for r in cur}
    for p in site:
        base = re.sub(r"-\d+$", "", p["slug"])
        r = by_slug.get(p["slug"]) or by_slug.get(base) or by_name.get(norm(p["name"]))
        if not r:
            r = {"name": p["name"], "slug": p["slug"]}
            cur.append(r); by_slug[p["slug"]] = r
        if p.get("photo"):
            r["photo"] = p["photo"]
        if not r.get("bio") and p.get("bio"):
            r["bio"] = p["bio"]
    json.dump(cur, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print(f"done: {len(site)} profiles, {sum(1 for p in site if p.get('photo'))} photos, {len(fails)} failed")
    for f in fails:
        print("FAILED", f)

if __name__ == "__main__":
    main()
