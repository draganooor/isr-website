"""ISR Stories: short articles in our own words about the most important Ibiza news (Dragan, 16.12.2026).

articles.json holds every story, newest first:
  {"slug", "date": "yyyy-mm-dd", "title", "teaser", "body": [paragraph, ...], "cat",
   "source", "source_url", "image", "image_credit"}
This script builds one static page per story (news/<slug>/index.html, good for Google) and the archive page news/index.html.

Usage:
  python scripts/build_articles.py                  # rebuild all pages from articles.json
  python scripts/build_articles.py --add FILE       # check a new story (JSON object), add it on top, rebuild
The GitHub action "Publish article" runs the second form with the story passed in as base64."""
import html, json, os, re, sys, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILE = os.path.join(ROOT, "articles.json")
SITE = "https://" + open(os.path.join(ROOT, "CNAME")).read().strip()
CATS = {"DJs & Music", "Line-ups", "Clubs & Parties", "Stars", "Scene"}
e = lambda s: html.escape(str(s or ""), quote=True)


def check(a, existing):
    """Refuses a story that would break the page or the news rules (blocked sources, GTA, sport, politics)."""
    need = ["slug", "date", "title", "teaser", "body", "cat", "source", "source_url"]
    miss = [k for k in need if not a.get(k)]
    if miss:
        raise SystemExit(f"missing: {', '.join(miss)}")
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", a["slug"]) or len(a["slug"]) > 90:
        raise SystemExit("slug: lowercase words joined by '-'")
    if any(x["slug"] == a["slug"] for x in existing):
        raise SystemExit("slug already used")
    if any(x["source_url"] == a["source_url"] for x in existing):
        raise SystemExit("this source story already has an article")
    datetime.date.fromisoformat(a["date"])
    if a["cat"] not in CATS:
        raise SystemExit(f"cat must be one of {sorted(CATS)}")
    if not isinstance(a["body"], list) or not all(isinstance(p, str) and p.strip() for p in a["body"]):
        raise SystemExit("body: list of paragraphs")
    words = sum(len(p.split()) for p in a["body"])
    if not 120 <= words <= 500:
        raise SystemExit(f"body has {words} words, keep it between 120 and 500")
    for k in ("source_url", "image"):
        if a.get(k) and not a[k].startswith("https://"):
            raise SystemExit(f"{k} must start with https://")
    sys.path.insert(0, os.path.join(ROOT, "scripts"))
    import fetch_news as fn                                   # same rules as the automatic news
    item = {"title": a["title"], "teaser": a["teaser"], "url": a["source_url"], "source": a["source"]}
    if fn.blocked_source(item):
        raise SystemExit("blocked source or topic (The Sun, GTA, sport ...)")
    if fn.POLITICS.search(a["title"] + " " + a["teaser"]):
        raise SystemExit("no politics")
    a["body"] = [" ".join(p.split()) for p in a["body"]]
    return a


def nice_date(d):
    d = datetime.date.fromisoformat(d)
    return f"{d.day} {d.strftime('%B %Y')}"


HEAD = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · Ibiza Stardust Radio</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="{ogtype}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{image}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" href="{up}img/favicon-64.png">
<style>
:root{{color-scheme:light;--bg:#f8f6f2;--ink:#1c1c1e;--mute:#6e6a66;--line:rgba(28,28,30,.1)}}
*{{box-sizing:border-box}}
body{{margin:0;background:var(--bg);color:var(--ink);font:300 18px/1.7 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}}
main{{max-width:760px;margin:0 auto;padding:48px max(5vw,18px) 80px}}
a{{color:inherit}}
h1{{font-size:clamp(32px,5.5vw,50px);font-weight:200;letter-spacing:-.035em;line-height:1.08;margin:6px 0 14px}}
p{{margin:0 0 18px}}
.mute,small{{color:var(--mute)}}
small{{font-size:14px}}
small b{{font-weight:500;color:var(--ink)}}
.back{{display:block;width:max-content;margin-bottom:28px;text-decoration:none;color:var(--mute);font-size:16px}}
.lead{{font-size:21px;color:var(--mute);margin-bottom:28px}}
figure{{margin:0 0 30px}}
figure img{{width:100%;aspect-ratio:1.91;object-fit:cover;border-radius:14px;background:#17140f}}
figcaption{{font-size:13px;color:var(--mute);margin-top:6px}}
.src{{border-top:1px solid var(--line);padding-top:18px;margin-top:34px;font-size:15px}}
.cta{{display:inline-flex;align-items:center;min-height:48px;padding:0 24px;border-radius:99px;background:var(--ink);color:#fff;text-decoration:none;font-weight:400;font-size:16px;margin-top:18px}}
.list{{list-style:none;padding:0;margin:30px 0 0}}
.list li{{border-top:1px solid var(--line);padding:22px 0}}
.list a{{text-decoration:none;display:grid;grid-template-columns:180px minmax(0,1fr);gap:20px;align-items:start}}
.list img{{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:10px;background:#17140f}}
.list h2{{font-size:22px;font-weight:300;letter-spacing:-.02em;line-height:1.25;margin:2px 0 6px}}
.list p{{font-size:15px;color:var(--mute);margin:0}}
.list a:hover h2{{text-decoration:underline;text-underline-offset:3px;text-decoration-thickness:1px}}
@media(max-width:600px){{.list a{{grid-template-columns:minmax(0,1fr);gap:10px}}body{{font-size:17px}}}}
</style>
<script async src="https://plausible.io/js/pa-rRraWJuU1-Lz2gz2w1bWf.js"></script>
<script>window.plausible=window.plausible||function(){{(plausible.q=plausible.q||[]).push(arguments)}},plausible.init=plausible.init||function(i){{plausible.o=i||{{}}}};plausible.init({{transformRequest:function(p){{if(/ISRApp/.test(navigator.userAgent))try{{var u=new URL(p.u);u.searchParams.set("utm_source","App");p.u=u.href}}catch(e){{}}return p}}}})</script>
{ld}
</head>
<body>
<main>
"""


def article_page(a):
    url = f"{SITE}/news/{a['slug']}/"
    img = a.get("image") or f"{SITE}/img/logo-512.png"
    ld = {"@context": "https://schema.org", "@type": "NewsArticle", "headline": a["title"], "description": a["teaser"],
          "datePublished": a["date"], "image": [img], "mainEntityOfPage": url,
          "author": {"@type": "Organization", "name": "Ibiza Stardust Radio"},
          "publisher": {"@type": "Organization", "name": "Ibiza Stardust Radio", "logo": {"@type": "ImageObject", "url": f"{SITE}/img/logo-512.png"}}}
    out = HEAD.format(title=e(a["title"]), desc=e(a["teaser"]), url=e(url), image=e(img), up="../../", ogtype="article",
                      ld='<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False).replace("</", "<\\/") + "</script>")
    out += '<a class="back" href="../">← All ISR Stories</a>\n'
    out += f'<small><b>{e(a["cat"])}</b> · ISR Story · <time datetime="{e(a["date"])}">{e(nice_date(a["date"]))}</time></small>\n'
    out += f'<h1>{e(a["title"])}</h1>\n<p class="lead">{e(a["teaser"])}</p>\n'
    if a.get("image"):
        cap = f'<figcaption>Image: {e(a.get("image_credit") or a["source"])}</figcaption>'
        out += f'<figure><img src="{e(a["image"])}" alt="" referrerpolicy="no-referrer" loading="eager">{cap}</figure>\n'
    out += "".join(f"<p>{e(p)}</p>\n" for p in a["body"])
    out += (f'<p class="src">Source: <a href="{e(a["source_url"])}" target="_blank" rel="noopener">original story on {e(a["source"])}</a>. '
            'Summary in our own words by Ibiza Stardust Radio.</p>\n')
    out += '<a class="cta" href="../../">▶ Listen to Ibiza Stardust Radio</a>\n</main>\n</body>\n</html>\n'
    return out


def archive_page(items):
    out = HEAD.format(title="ISR Stories", desc="The most important Ibiza club and DJ news, summed up by Ibiza Stardust Radio.",
                      url=e(f"{SITE}/news/"), image=e(f"{SITE}/img/logo-512.png"), up="../", ogtype="website", ld="")
    out += '<a class="back" href="../">← Ibiza Stardust Radio</a>\n<h1>ISR Stories</h1>\n'
    out += '<p class="mute">The most important news from Ibiza\'s clubs, parties and DJs, summed up in our own words once or twice a week.</p>\n'
    out += '<ul class="list">\n'
    for a in items:
        im = f'<img src="{e(a["image"])}" alt="" referrerpolicy="no-referrer" loading="lazy">' if a.get("image") else '<span></span>'
        out += (f'<li><a href="{e(a["slug"])}/">{im}<div><small><b>{e(a["cat"])}</b> · {e(nice_date(a["date"]))}</small>'
                f'<h2>{e(a["title"])}</h2><p>{e(a["teaser"])}</p></div></a></li>\n')
    if not items:
        out += '<li class="mute">The first story is coming soon.</li>\n'
    out += '</ul>\n</main>\n</body>\n</html>\n'
    return out


def build(items):
    os.makedirs(os.path.join(ROOT, "news"), exist_ok=True)
    for a in items:
        d = os.path.join(ROOT, "news", a["slug"])
        os.makedirs(d, exist_ok=True)
        open(os.path.join(d, "index.html"), "w", encoding="utf-8").write(article_page(a))
    open(os.path.join(ROOT, "news", "index.html"), "w", encoding="utf-8").write(archive_page(items))


def main():
    items = json.load(open(FILE, encoding="utf-8")) if os.path.exists(FILE) else []
    if len(sys.argv) == 3 and sys.argv[1] == "--add":
        a = check(json.load(open(sys.argv[2], encoding="utf-8")), items)
        items = sorted([a] + items, key=lambda x: x["date"], reverse=True)
        json.dump(items, open(FILE, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print("added:", a["slug"], "->", f"{SITE}/news/{a['slug']}/")
    build(items)
    print("stories:", len(items))


if __name__ == "__main__":
    main()
