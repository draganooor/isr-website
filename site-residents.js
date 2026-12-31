// Which resident pages the website shows right now, in its order (Dragan 20.12.2026): one place for the main page
// (index.html) and the residents list in the Mission Control community (portal/community.js), so a resident appears in the
// list exactly when their page becomes visible on the site, and disappears with it.
// Plain script (no module): window.ISR_SITE.load(base) -> { d: all residents with their edits, all: shown pages, wait: pages
// hidden only for their photo }. base = path to the site root ("" on the main page, "../" in /resident and /admin).
(function () {
let B = "";
const getJSON = async u => { const r = await fetch(u, { cache: "no-store" }); if (!r.ok) throw new Error(r.status); return r.json(); };
const localUrl = u => typeof u === "string" && /^[a-z0-9/_.-]+$/i.test(u) ? u : "";
const fbUrl = u => typeof u === "string" && u.startsWith("https://firebasestorage.googleapis.com/") ? u : "";
const NEW_FROM = (d => new Date(d.getFullYear(), d.getMonth() - 1, 1))(new Date());
const joined = r => r.since ? new Date(+r.since.slice(0, 4), +r.since.slice(5, 7) - 1, 1) : r.joinedAt ? new Date(r.joinedAt) : null;
const isNew = r => { const j = joined(r); return !!j && j >= NEW_FROM; };
// resident photos: same rules as portal/photos.js ("ok" | "top" | "check" | "no"; ISR's choice beats the automatic check)
const photoId = url => { try { return decodeURIComponent(String(url).split("/o/")[1].split("?")[0]).split("/").pop().replace(/\.\w+$/, ""); } catch (e) { return ""; } };
const photoStatus = (url, picks, quality) => (picks?.v || {})[photoId(url)] || quality?.[url]?.v || "new";
// profile changes residents made in the resident area and ISR approved (Firestore, see firestore.rules)
const residentEdits = () => getJSON(B + "chat-config.json").then(c => Promise.all([
  getJSON(`https://firestore.googleapis.com/v1/projects/${c.firebase.projectId}/databases/(default)/documents/public/residents?key=${c.firebase.apiKey}`)
    .then(d => JSON.parse(d.fields.data.stringValue || "{}")).catch(() => ({})),
  // pages residents publish themselves in the resident area (pages/{slug}), newest wins over older approved changes
  getJSON(`https://firestore.googleapis.com/v1/projects/${c.firebase.projectId}/databases/(default)/documents/pages?pageSize=500&key=${c.firebase.apiKey}`)
    .then(d => d.documents || []).catch(() => []),
  // ISR's choices per photo (admin tab "Fotos") and the automatic photo check (scripts/photo_quality.py)
  getJSON(`https://firestore.googleapis.com/v1/projects/${c.firebase.projectId}/databases/(default)/documents/photoPicks?pageSize=500&key=${c.firebase.apiKey}`)
    .then(d => Object.fromEntries((d.documents || []).map(x => [x.name.split("/").pop(), { t: Date.parse(x.fields?.t?.timestampValue || 0) || 0, v: Object.fromEntries(Object.entries(x.fields?.v?.mapValue?.fields || {}).map(([k, y]) => [k, y.stringValue])) }]))).catch(() => ({})),
  getJSON(B + "photo-quality.json").catch(() => ({}))
])).then(([over, pages, picks, quality]) => {
  const v = x => x == null ? null : "stringValue" in x ? x.stringValue : "mapValue" in x ? Object.fromEntries(Object.entries(x.mapValue.fields || {}).map(([k, y]) => [k, v(y)]))
    : "arrayValue" in x ? (x.arrayValue.values || []).map(v) : null;
  for (const d of pages) {
    const f = d.fields || {}, slug = d.name.split("/").pop(), p = { name: v(f.name), bio: v(f.bio) || "", links: v(f.links) || {}, photoUrl: v(f.photoUrl) || "", photos: v(f.photos) || [] };
    // resident photos (Dragan 16.12.2026): a page photo ISR blocked (or the automatic check refused) is not shown, the
    // site keeps the older photo; the other approved photos show as a small gallery under the bio
    const st = u => photoStatus(u, picks[slug], quality);
    p.photoChosen = p.photoUrl; // the DJ's own choice, shown anyway while only signed-in residents show (signedNow)
    if (p.photoUrl && st(p.photoUrl) === "no") p.photoUrl = "";
    p.gallery = p.photos.filter(u => u && u !== p.photoUrl && ["ok", "top"].includes(st(u)));
    p.photoOk = !!p.photoUrl && ["ok", "top"].includes(st(p.photoUrl));
    p.photoPick = p.photoUrl ? ((picks[slug] || {}).v || {})[photoId(p.photoUrl)] || "" : ""; // ISR's own choice
    p.photoTime = +photoId(p.photoUrl) || 0; // upload time (ms), the photo's file name
    p.pickTime = (picks[slug] || {}).t || 0; // when ISR last chose in the admin tab "Fotos"
    over[slug] = { ...(over[slug] || {}), ...p, t: (over[slug] || {}).t || Date.parse(d.createTime) };
    if (!p.photoUrl) { if ((over[slug] || {}).photoUrl === "") delete over[slug].photoUrl; }
  }
  return over;
}).catch(() => ({}));
// who is paying on Patreon right now (scripts/patreon_logins.py, every few minutes): hides and shows resident pages
const patreonNow = () => getJSON(B + "chat-config.json").then(c => getJSON(`https://firestore.googleapis.com/v1/projects/${c.firebase.projectId}/databases/(default)/documents/public/patreon?key=${c.firebase.apiKey}`))
  .then(d => JSON.parse(d.fields.data.stringValue || "{}")).catch(() => ({}));
// day each paying resident joined on Patreon (scripts/patreon_logins.py, every few minutes): newest residents first
const joinedNow = () => getJSON(B + "chat-config.json").then(c => getJSON(`https://firestore.googleapis.com/v1/projects/${c.firebase.projectId}/databases/(default)/documents/public/joined?key=${c.firebase.apiKey}`))
  .then(d => JSON.parse(d.fields.data.stringValue || "{}")).catch(() => ({}));
// residents who signed in to Mission Control (scripts/signed_in.py, every 15 min). Dragan 19.12.2026: until most residents
// have signed in, only their pages show, whatever the photo; the others stay hidden until they sign in. null = rule off.
const signedNow = () => getJSON(B + "chat-config.json").then(c => getJSON(`https://firestore.googleapis.com/v1/projects/${c.firebase.projectId}/databases/(default)/documents/public/signedin?key=${c.firebase.apiKey}`))
  .then(d => new Set(JSON.parse(d.fields.data.stringValue || "[]"))).catch(() => null);

async function load(base = "") {
  B = base;
  let [d, over, pay, jd, photoHidden, signed, notify] = await Promise.all([getJSON(B + "residents.json"), residentEdits(), patreonNow(), joinedNow(),
    getJSON(B + "photo-hidden.json").catch(() => ({})), signedNow(), getJSON(B + "photo-notify.json").catch(() => [])]);
  const known = new Set(d.map(r => r.slug));
  d = d.map(r => over[r.slug] ? { ...r, ...over[r.slug], name: r.name, bio: over[r.slug].bio || r.bio } : r)
    .concat(Object.entries(over).filter(([k, o]) => !known.has(k) && o.name).map(([slug, o]) => ({ ...o, slug, featured: true, joinedAt: o.added || o.t }))); // residents added in the resident area
  d.forEach(r => { r.new = isNew(r); if (r.slug in pay && !r.alwaysActive) r.active = pay[r.slug]; });
  // test logins never show on the site: the current one "Gandra" (slug isr-test, scripts/test_login.py) and the old
  // ones, whose page data can outlive the deleted login ("DJ Payment" showed up again on 19.12.2026)
  const TEST = new Set(["isr-test", "dj-payment", "test-dj"]);
  // residents who joined most recently first (Dragan 16.12.2026): the Patreon start day, else the month from residents.json,
  // else the day ISR added them in the resident area; residents without any date at the end, with a photo first, then A–Z
  const day = r => jd[r.slug] ? Date.parse(jd[r.slug]) : +(joined(r) || 0);
  // pages hidden until the DJ uploads a good photo (photo-hidden.json, Dragan 16.12.2026): back as soon as the new
  // page photo passed the photo check or ISR approved it
  // only a photo uploaded after the page was hidden counts (or one ISR approved by hand in the admin tab "Fotos")
  // (a choice ISR made before the page was hidden doesn't count either: the stricter standard of 19.12.2026 came later)
  const waitsForPhoto = r => r.slug in photoHidden && !((["ok", "top"].includes(r.photoPick) && r.pickTime > Date.parse(photoHidden[r.slug] || 0))
    || (r.photoOk && r.photoTime > Date.parse(photoHidden[r.slug] || 0)));
  // no photo at all to show (none uploaded, or the only one blocked): page hidden until a good photo is there
  // (Dragan 19.12.2026: "solange kein gutes Foto da ist, einfach das Profil ausblenden"), back by itself once it is
  const noPhoto = r => !(fbUrl(r.photoUrl) || localUrl(r.photo));
  // while only signed-in residents show: their page with the photo they chose, even one the photo check refused; El Figo always
  // (Dragan 19.12.2026, he is the absolute exception)
  if (signed) d.forEach(r => { if (signed.has(r.slug) && !fbUrl(r.photoUrl) && fbUrl(r.photoChosen)) r.photoUrl = r.photoChosen; });
  // no photo of their own uploaded, and the old photo from the former website failed the photo check (hidden list or photo
  // mail): while their show runs and in "Coming up", the photo uploaded with the show comes first (Dragan 31.12.2026, Alex Manzo)
  d.forEach(r => { r.weakOld = !fbUrl(r.photoUrl) && r.photo === `photos/${r.slug}.jpg` && (r.slug in photoHidden || (notify || []).includes(r.slug)); });
  const shows = r => signed ? (signed.has(r.slug) || r.slug === "el-figo") : !waitsForPhoto(r);
  const real = r => r.active !== false && !TEST.has(r.slug) && !noPhoto(r);
  const wait = d.filter(r => real(r) && !shows(r));
  const all = d.filter(r => real(r) && shows(r))
    .sort((a, b) => day(b) - day(a) || (b.photo ? 1 : 0) - (a.photo ? 1 : 0) || String(a.name || "").localeCompare(String(b.name || "")));
  return { d, all, wait, joined: jd };
}
window.ISR_SITE = { load, fbUrl, localUrl };
})();
