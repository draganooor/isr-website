// One real page per resident for Google and for sharing: dj/<slug>/index.html, the overview dj/index.html and sitemap.xml
// (02.01.2027). The profiles on the main page live behind "#dj-<slug>", which search engines don't treat as pages and which
// shows no DJ photo when the link is shared.
// Which residents get a page is decided by site-residents.js, the same file the website uses: a page appears when the
// profile shows on the site and is removed when it is hidden. Runs every hour in the "DJ pages" GitHub Action.
// Usage: node scripts/build_dj_pages.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const at = (...p) => path.join(ROOT, ...p);
const json = (f, fallback) => { try { return JSON.parse(fs.readFileSync(at(f), "utf8")); } catch (e) { if (fallback === undefined) throw e; return fallback; } };
const SITE = "https://" + fs.readFileSync(at("CNAME"), "utf8").trim();
const MARK = "<!-- built by scripts/build_dj_pages.mjs -->";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ld = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;

// site-residents.js falls back to "nothing known" when Firestore doesn't answer. Fine in a browser for a moment, but here it
// would write pages for residents who are hidden, so any failed Firestore request stops the build and keeps the old pages.
const failed = [];
const localFetch = async url => {
  if (!/^https:/.test(url)) return { ok: true, json: async () => json(url) };
  const r = await fetch(url).catch(e => ({ ok: false, status: e.message }));
  if (!r.ok) failed.push(`${new URL(url).pathname.split("/documents/")[1]}: ${r.status}`);
  return r;
};
const window = {};
const ctx = vm.createContext({ window, fetch: localFetch, console, URL, Date });
for (const f of ["site-residents.js", "social.js"]) vm.runInContext(fs.readFileSync(at(f), "utf8"), ctx, { filename: f });
const { all } = await window.ISR_SITE.load("");
if (failed.length) { console.error("Firestore did not answer, pages left as they are:", failed.join("; ")); process.exit(1); }

const shown = all.filter(r => /^[a-z0-9][a-z0-9-]*$/.test(r.slug) && r.name);
const isOurs = f => fs.existsSync(f) && fs.readFileSync(f, "utf8").includes(MARK);
const ours = dir => fs.existsSync(at(dir)) ? fs.readdirSync(at(dir)).filter(s => isOurs(at(dir, s, "index.html"))) : [];
const before = ours("dj").length;
if (!shown.length || shown.length < before / 2) { console.error(`only ${shown.length} residents (before: ${before}), pages left as they are`); process.exit(1); }

const WEB = json("photo-web.json", {}), STD = json("photo-std.json", {}), IG = json("residents-instagram.json", {});
const photo = r => { const p = window.ISR_SITE.fbUrl(r.photoUrl) || window.ISR_SITE.localUrl(r.photo); return STD[p]?.p || WEB[p] || p; };
const abs = p => /^https:/.test(p) ? p : `${SITE}/${p}`;
const links = r => ({ ...(r.links || {}), ...(IG[r.slug] ? { instagram: `https://www.instagram.com/${encodeURIComponent(IG[r.slug])}/` } : {}) });
const bio = r => r.bio || `${r.name} is a resident DJ on Ibiza Stardust Radio.`;
const short = (s, n) => { s = s.replace(/\s+/g, " ").trim(); const c = [...s]; return c.length <= n ? s : c.slice(0, n - 1).join("").replace(/\s+\S*$/, "") + "…"; };

const STYLE = `:root{color-scheme:light;--bg:#f8f6f2;--ink:#1c1c1e;--mute:#6e6a66;--line:rgba(28,28,30,.1)}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:300 18px/1.7 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:980px;margin:0 auto;padding:40px max(5vw,18px) 80px}
a{color:inherit}
h1{font-size:clamp(36px,6vw,60px);font-weight:200;letter-spacing:-.035em;line-height:1.08;margin:0 0 6px;overflow-wrap:anywhere}
h2{font-size:22px;font-weight:300;margin:34px 0 8px}
.mute{color:var(--mute)}
.back{display:block;width:max-content;margin-bottom:28px;text-decoration:none;color:var(--mute);font-size:16px}
.dj{display:grid;grid-template-columns:minmax(0,340px) minmax(0,1fr);gap:44px;align-items:start}
.dj>img{width:100%;aspect-ratio:3/4;object-fit:cover;object-position:50% 25%;border-radius:14px;background:#17140f}
.bio{white-space:pre-line;overflow-wrap:anywhere;margin:22px 0}
.btns{display:flex;flex-wrap:wrap;gap:12px;margin:24px 0}
.cta{display:inline-flex;align-items:center;min-height:48px;padding:0 24px;border-radius:99px;border:1px solid var(--ink);background:var(--ink);color:#fff;text-decoration:none;font-weight:400;font-size:16px}
.cta.alt{background:none;color:var(--ink)}
.links{display:flex;flex-wrap:wrap;gap:10px}
.slink{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:50%;border:1px solid var(--line)}
#next ul{list-style:none;margin:0;padding:0}
#next li{border-top:1px solid var(--line);padding:10px 0;font-size:16px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:26px 18px;list-style:none;padding:0;margin:34px 0 0}
.grid a{text-decoration:none;font-size:16px;line-height:1.35;display:block;overflow-wrap:anywhere}
.grid img{display:block;width:100%;aspect-ratio:3/4;object-fit:cover;object-position:50% 25%;border-radius:12px;background:#17140f;margin-bottom:8px}
@media(max-width:700px){.dj{grid-template-columns:minmax(0,1fr);gap:26px}body{font-size:17px}}`;
// the Plausible block every page carries (same as in build_articles.py)
const STATS = fs.readFileSync(at("scripts/build_articles.py"), "utf8").match(/<script async src="https:\/\/plausible[\s\S]*?<\/script>\n<script>[\s\S]*?<\/script>/)[0].replaceAll("{{", "{").replaceAll("}}", "}");

const head = ({ title, desc, url, image, up, type, data }) => `<!DOCTYPE html>
<html lang="en">
<head>
${MARK}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:site_name" content="Ibiza Stardust Radio">
<meta property="og:type" content="${type}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image)}">
<meta name="twitter:card" content="summary">
<link rel="icon" type="image/png" href="${up}img/favicon-64.png">
<style>
${STYLE}
</style>
${STATS}
${ld(data)}
</head>
<body>
<main>
`;

// next shows come from upcoming.json in the browser, so a page only changes when the profile changes
const NEXT = slug => `<script>
fetch("../../upcoming.json").then(r => r.json()).then(u => {
  const f = o => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", ...o });
  const day = f({ weekday: "short", day: "numeric", month: "short" }), t = f({ hour: "2-digit", minute: "2-digit" });
  const l = (u[${JSON.stringify(slug)}] || []).filter(x => new Date(x.end) > Date.now()).slice(0, 4);
  if (!l.length) return;
  const ul = document.querySelector("#next ul");
  for (const x of l) { const li = document.createElement("li"), s = new Date(x.start); li.textContent = day.format(s) + ", " + t.format(s) + "–" + t.format(new Date(x.end)); ul.append(li); }
  document.getElementById("next").hidden = false;
}).catch(() => {});
</script>
`;

function djPage(r) {
  const url = `${SITE}/dj/${r.slug}/`, img = photo(r), L = links(r);
  const same = Object.values(L).filter(u => /^https:\/\/[^\s"'<>]+$/.test(u || "")).sort(); // fixed order: Firestore returns the links in a different order every time
  return head({ title: `${r.name} · Resident DJ on Ibiza Stardust Radio`, desc: short(bio(r), 155), url, image: abs(img), up: "../../", type: "profile",
    data: { "@context": "https://schema.org", "@type": "ProfilePage", url, mainEntity: { "@type": "Person", name: r.name, jobTitle: "DJ", description: short(bio(r), 300), image: abs(img), url, ...(same.length ? { sameAs: same } : {}), affiliation: { "@type": "RadioStation", name: "Ibiza Stardust Radio", url: SITE + "/" } } } })
    + `<a class="back" href="../">← All resident DJs</a>
<div class="dj">
<img src="${esc(/^https:/.test(img) ? img : "../../" + img)}" alt="${esc(r.name)}">
<div>
<h1>${esc(r.name)}</h1>
<div class="mute">Resident DJ on Ibiza Stardust Radio</div>
<div class="btns"><a class="cta" href="../../">▶ Listen live</a><a class="cta alt" href="../../#dj-${esc(r.slug)}">Full profile</a></div>
<p class="bio">${esc(bio(r))}</p>
<div class="links">${window.ISR_LINKS.html(L)}</div>
<section id="next" hidden><h2>Next shows <span class="mute">Ibiza time</span></h2><ul></ul></section>
</div>
</div>
</main>
${NEXT(r.slug)}</body>
</html>
`;
}

function listPage(rs) {
  const url = `${SITE}/dj/`, desc = "Meet the resident DJs of Ibiza Stardust Radio: house, deep, afro and melodic sets from around the world, live around the clock.";
  return head({ title: "Resident DJs · Ibiza Stardust Radio", desc, url, image: `${SITE}/img/logo-512.png`, up: "../", type: "website",
    data: { "@context": "https://schema.org", "@type": "CollectionPage", name: "Resident DJs of Ibiza Stardust Radio", url } })
    + `<a class="back" href="../">← Ibiza Stardust Radio</a>
<h1>Resident DJs</h1>
<div class="mute">House, deep, afro and melodic sets from DJs around the world.</div>
<ul class="grid">
${rs.map(r => { const p = photo(r); return `<li><a href="${r.slug}/"><img src="${esc(/^https:/.test(p) ? p : "../" + p)}" alt="" loading="lazy">${esc(r.name)}</a></li>`; }).join("\n")}
</ul>
</main>
</body>
</html>
`;
}

// addresses of the old website (/team/<name>-<number>) that DJs still link to: GitHub Pages has no redirects, so a small
// page forwards at once, which Google counts as a permanent move
const movedPage = r => `<!DOCTYPE html>
<html lang="en"><head>${MARK}<meta charset="utf-8"><title>${esc(r.name)} · Ibiza Stardust Radio</title>
<link rel="canonical" href="${SITE}/dj/${r.slug}/"><meta http-equiv="refresh" content="0; url=/dj/${r.slug}/"></head>
<body><a href="/dj/${r.slug}/">${esc(r.name)}</a></body></html>
`;

function write(dir, pages) { // {folder: html}; folders we made earlier and no longer need are removed
  for (const s of ours(dir)) if (!(s in pages)) fs.rmSync(at(dir, s), { recursive: true });
  for (const [s, html] of Object.entries(pages)) { fs.mkdirSync(at(dir, s), { recursive: true }); fs.writeFileSync(at(dir, s, "index.html"), html); }
}
write("dj", Object.fromEntries(shown.map(r => [r.slug, djPage(r)])));
fs.writeFileSync(at("dj/index.html"), listPage([...shown].sort((a, b) => a.name.localeCompare(b.name, "en"))));
const old = {};
for (const o of json("residents-site.json", [])) {
  const m = String(o.source || "").match(/\/team\/([a-z0-9-]+)$/), r = m && shown.find(x => x.slug === o.slug);
  if (r) old[m[1]] = movedPage(r);
}
write("team", old);

const urls = ["", "dj/", "news/", "join/", "guest/", ...shown.map(r => `dj/${r.slug}/`).sort(), ...json("articles.json", []).map(a => `news/${a.slug}/`)];
fs.writeFileSync(at("sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${SITE}/${u}</loc></url>`).join("\n")}\n</urlset>\n`);
console.log(`DJ pages: ${shown.length}, old addresses: ${Object.keys(old).length}, sitemap: ${urls.length}`);
