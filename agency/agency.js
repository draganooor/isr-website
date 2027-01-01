// Public agency page of a resident (Dragan 01.01.2027): /agency/?dj=<slug>. Shown while scripts/agency.py lists the slug in
// public/agency.slugs (paid, or the test login). Bio, links and photos are the resident page's; tech rider, more photos and links
// to other mixes and videos come from agency/{slug} (Mission Control, resident/agency.js), the sets from the show archive (public/archive).
// Booking requests go to agencyRequests/ and are mailed to the DJ by scripts/agency.py; the DJ's address is never shown.
import { auth, authM, db, fsM, $, esc, fbPhoto } from "../portal/fb.js";

const slug = new URLSearchParams(location.search).get("dj") || "", TEST = "isr-test", STEP = 10;
const read = (c, id) => fsM.getDoc(fsM.doc(db, c, id)).then(d => d.exists() ? d.data() : null);
const day = d => d ? new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }) : "";
const local = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
let DJ = null, SETS = [], shown = STEP, PLAYER = false;

const PLAY = '<svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M5 2l13 8-13 8z"/></svg>';
const SITE = { "www.youtube.com": "YouTube", "www.mixcloud.com": "Mixcloud", "soundcloud.com": "SoundCloud", "on.soundcloud.com": "SoundCloud" };
function drawSets() {
  $("#list").innerHTML = SETS.slice(0, shown).map(x => {
    const head = `<span><b>${esc(x.t || "Show")}</b><time>${esc(day(x.d))}${PLAYER ? "" : " · plays on Mixcloud"}</time></span>`;
    return PLAYER ? `<li>${head}<iframe loading="lazy" allow="autoplay; encrypted-media" title="${esc(x.t || "Show")}" src="https://player-widget.mixcloud.com/widget/iframe/?${esc(new URLSearchParams({ feed: x.k, mini: "1", light: "1" }))}"></iframe></li>`
      : `<li><a class="set" href="https://www.mixcloud.com${esc(x.k)}" target="_blank" rel="noopener"><i>${PLAY}</i>${head}</a></li>`;
  }).join("");
  $("#more").hidden = SETS.length <= shown;
}

async function start() {
  const gone = () => { $("#wait").textContent = "This page is not available."; };
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return gone();
  const conf = await read("public", "agency");
  if (!(conf?.slugs || []).includes(slug)) return gone();
  const [site, extra, arch] = await Promise.all([window.ISR_SITE.load("../"), read("agency", slug), read("public", "archive")]);
  // also residents whose page the website hides right now, those without one, and members who left the radio
  const r = site.d.find(x => x.slug === slug) || { slug, name: extra?.name };
  if (!r.name) return gone();
  const all = JSON.parse(arch?.data || "{}"), ok = l => (l || []).filter(x => /^\/[^?#\s]+\/$/.test(x.k || ""));
  SETS = ok(all[slug]); PLAYER = conf.player === true;
  if (!SETS.length && slug === TEST) { SETS = ok(Object.values(all).flat()).sort((a, b) => String(b.d).localeCompare(String(a.d))).slice(0, 12); $("#sample").hidden = false; }
  const main = fbPhoto(r.photoUrl) || (window.ISR_SITE.localUrl(r.photo) ? "../" + r.photo : "");
  // all photos (Dragan 01.01.2027): the page photo first, then the others of the resident page and the ones added for the press kit
  const photos = [main, ...(r.gallery || []), ...(extra?.photos || []).filter(fbPhoto)].filter((u, i, l) => u && l.indexOf(u) === i);
  const media = (extra?.media || []).map(x => { const url = x.split(" ")[0], site = SITE[(url.match(/^https:\/\/([^/]+)\//) || [])[1]]; return { url, site, title: x.slice(url.length + 1) || (site === "YouTube" ? "Video" : "Mix") }; }).filter(x => x.site);
  const videos = media.filter(x => x.site === "YouTube"), mixes = media.filter(x => x.site !== "YouTube");
  const links = window.ISR_LINKS.LIST.filter(p => /^https:\/\/[^\s"'<>]+$/.test((r.links || {})[p.key] || "")).map(p => ({ key: p.key, label: p.label, url: r.links[p.key] }));
  DJ = { name: r.name, bio: r.bio || "", photos, links, mixes, videos, sets: SETS.slice(0, 3).map(x => ({ title: x.t || "Show", date: day(x.d), url: "https://www.mixcloud.com" + x.k })), rider: extra?.rider || {},
    url: `${location.origin}${location.pathname}?dj=${slug}` };
  const rider = Object.keys(DJ.rider).some(k => k !== "decks");
  document.title = `${r.name} · Stardust Agency`;
  $("#name").textContent = r.name; $("#direct").textContent = `Your request goes straight to ${r.name}.`;
  if (photos[0]) { $("#photo").src = photos[0]; $("#photo").alt = `Portrait of ${r.name}`; } else $("#photo").remove();
  if (r.active === false && slug !== TEST) $("#role").textContent = "DJ at Stardust Agency"; // no longer a resident
  $("#mixes").innerHTML = mixes.map(x => `<li><a class="set" href="${esc(x.url)}" target="_blank" rel="noopener"><i>${PLAY}</i><span><b>${esc(x.title)}</b><time>plays on ${x.site}</time></span></a></li>`).join(""); $("#mixBox").hidden = !mixes.length;
  // YouTube is asked only after a tap on a video
  $("#videos").innerHTML = videos.map(x => `<li><button type="button" data-v="${esc(x.url.split("v=")[1])}"><i>${PLAY}</i><b>${esc(x.title)}</b><span>plays from YouTube</span></button></li>`).join(""); $("#videoBox").hidden = !videos.length;
  if (!SETS.length) $("#toSets").href = mixes.length ? "#mixBox" : "#videoBox";
  drawSets(); if (!SETS.length) { $("#sets").hidden = true; $("#toSets").hidden = !media.length; }
  $("#bio").innerHTML = DJ.bio.split(/\n{2,}/).filter(p => p.trim()).map(p => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join(""); $("#bioBox").hidden = !DJ.bio.trim();
  $("#links").innerHTML = links.map(l => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${window.ISR_LINKS.icon(l.key)}${esc(l.label)}</a></li>`).join(""); $("#linkBox").hidden = !links.length;
  $("#pics").innerHTML = photos.slice(1).map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="${esc(r.name)}, photo ${i + 2}" loading="lazy"></a>`).join(""); $("#pics").hidden = photos.length < 2;
  $("#kitHead").textContent = rider ? "Press kit and tech rider" : "Press kit";
  $("#kitText").textContent = `All photos, biography${rider ? ", links and technical requirements" : " and links"} in one PDF, ready to forward.`;
  const d = new Date(); d.setDate(d.getDate() + 1); $("#f-date").min = local(d);
  $("#wait").remove(); $("#page").hidden = false;
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
$("#more").addEventListener("click", () => { shown += STEP; drawSets(); });

$("#videos").addEventListener("click", e => { const b = e.target.closest("[data-v]"); if (!b) return;
  const f = document.createElement("iframe"); f.src = `https://www.youtube-nocookie.com/embed/${b.dataset.v}?autoplay=1&playsinline=1`; f.title = b.querySelector("b").textContent;
  f.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture"; f.allowFullscreen = true; f.referrerPolicy = "strict-origin-when-cross-origin"; b.replaceWith(f); f.focus(); });

// Instagram and Facebook open links in their own browser, which can't save files
const INAPP = /Instagram|FBAN|FBAV|FB_IAB/.test(navigator.userAgent);
document.querySelectorAll("[data-kit]").forEach(b => b.addEventListener("click", async () => {
  const msg = b.parentElement.querySelector(".kitmsg"), all = document.querySelectorAll("[data-kit]");
  all.forEach(x => { x.disabled = true; }); msg.textContent = "Making the PDF…";
  try {
    const { makeKit } = await import("./kit.js?v=1"), blob = await makeKit(DJ), a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `${DJ.name.replace(/[\\/:*?"<>|]+/g, " ").trim()} - Press kit.pdf`; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
    msg.textContent = INAPP ? "No file? Open this page in Safari or Chrome to save the PDF." : "Your PDF is ready.";
  } catch (e) { console.error(e); msg.textContent = "That didn't work. Please try again."; }
  all.forEach(x => { x.disabled = false; });
}));

$("#form").addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#msg"), btn = $("#send"), v = k => $("#f-" + k).value.trim(), thanks = () => { $("#form").innerHTML = `<p class="w" role="status" tabindex="-1" id="done"><b>Thank you! Your request is on its way to ${esc(DJ.name)}.</b><br>The answer comes by email.</p>`; $("#done").focus(); };
  if (v("web")) return thanks(); // filled in by a bot
  msg.className = ""; btn.disabled = true; msg.textContent = "Sending…";
  try {
    await auth.authStateReady(); if (!auth.currentUser) await authM.signInAnonymously(auth);
    await fsM.addDoc(fsM.collection(db, "agencyRequests"), { by: auth.currentUser.uid, slug, from: v("from"), email: v("email"), date: v("date"), place: v("place"), type: v("type"), offer: v("offer"), message: v("message"), status: "new", t: fsM.serverTimestamp() });
    thanks();
  } catch (err) { console.error(err); msg.className = "err"; msg.textContent = "That didn't work. Please check your email address and try again."; btn.disabled = false; }
});
start().catch(e => { console.error(e); $("#wait").textContent = "This page can't be loaded right now. Please try again later."; });
