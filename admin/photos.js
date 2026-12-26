// Admin tab "Fotos": the photos residents upload under "Your page" (up to 5 each, Dragan 16.12.2026).
// Every photo is checked on upload (portal/photocheck.js) and again by scripts/photo_quality.py (photo-quality.json):
// "ok" = good, "check" = the machine is unsure, "no" = blocked. Here ISR decides, and its choice always wins:
//   Top       = the best photo(s); several "Top" photos take turns on the posters when the page photo is not good enough
//   OK        = good enough for the page (and the posters when there is no better one)
//   Blockieren = can't be used; if it is the page photo, the site shows the old photo and the DJ is asked for another one
//   Automatik = drop ISR's choice, the automatic check counts again
// Posters (scripts/archive_drive.py poster_photo): the page photo if it is "Top" or "OK" (Dragan 26.12.2026), else the "Top" photos,
// else the approved one with the highest score.
import { db, fsM, $, esc, niceError } from "../portal/fb.js";
import { photoId, photoStatus, loadQuality, pagePhotos } from "../portal/photos.js?v=1";

let PAGES = {}, PICKS = {}, QUAL = {}, NAMES = {};
const LABEL = { top: "Top", ok: "OK", check: "Prüfen", no: "Blockiert", new: "Neu (noch nicht geprüft)" };
const COLOR = { top: "#1d7a2f", ok: "#1d7a2f", check: "#a46200", no: "#b00020", new: "#666" };

function draw() {
  const rows = Object.entries(PAGES).map(([slug, p]) => ({ slug, p, photos: pagePhotos(p) })).filter(r => r.photos.length);
  const todo = r => r.photos.some(u => ["check", "new"].includes(photoStatus(u, PICKS[r.slug], QUAL)));
  rows.sort((a, b) => (todo(b) - todo(a)) || String(NAMES[a.slug] || a.slug).localeCompare(String(NAMES[b.slug] || b.slug)));
  const n = rows.filter(todo).length;
  $("#nPhotos").textContent = n || ""; $("#nPhotos").hidden = !n;
  $("#photoList").innerHTML = rows.map(r => {
    const picks = (PICKS[r.slug] || {}).v || {};
    const best = r.photos.filter(u => photoStatus(u, PICKS[r.slug], QUAL) === "ok").sort((a, b) => (QUAL[b]?.score || 0) - (QUAL[a]?.score || 0))[0];
    const tops = r.photos.filter(u => photoStatus(u, PICKS[r.slug], QUAL) === "top");
    const main = r.p.photoUrl || r.photos[0], mainOk = ["top", "ok"].includes(photoStatus(main, PICKS[r.slug], QUAL));
    const poster = mainOk ? [main] : tops.length ? tops : best ? [best] : [];
    return `<li><b>${esc(NAMES[r.slug] || r.p.name || r.slug)}</b>${todo(r) ? ' <span class="pill">zu prüfen</span>' : ""}
      <div class="pgal">${r.photos.map(u => {
        const st = photoStatus(u, PICKS[r.slug], QUAL), q = QUAL[u] || {}, id = photoId(u), man = picks[id];
        return `<figure><a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="" loading="lazy" style="border-color:${u === r.p.photoUrl ? "#1d1d1f" : "transparent"}"></a>
          <figcaption><b style="color:${COLOR[st]}">${LABEL[st]}</b>${man ? " (ISR)" : q.v ? " (Automatik)" : ""}${u === r.p.photoUrl ? " · Seitenfoto" : ""}${poster.includes(u) ? " · Poster" : ""}
          <br><span class="mute">${q.score != null ? `Wert ${q.score}` : ""}${q.w ? ` · ${q.w}×${q.h}` : ""}${(q.why || []).length ? " · " + esc(q.why.join(", ")) : ""}</span><br>
          ${["top", "ok", "no"].map(v => `<button type="button" class="linkbtn" data-pick="${v}" data-slug="${esc(r.slug)}" data-id="${esc(id)}"${man === v ? " disabled" : ""}>${{ top: "Top", ok: "OK", no: "Blockieren" }[v]}</button>`).join(" ")}
          ${man ? `<button type="button" class="linkbtn" data-pick="" data-slug="${esc(r.slug)}" data-id="${esc(id)}">Automatik</button>` : ""}</figcaption></figure>`;
      }).join("")}</div></li>`;
  }).join("") || '<li class="mute">Noch keine Fotos aus „Your page“.</li>';
}

export function startPhotos(unsub) {
  fetch("../residents.json", { cache: "no-store" }).then(r => r.json()).then(l => { NAMES = Object.fromEntries(l.map(r => [r.slug, r.name])); draw(); }).catch(() => {});
  loadQuality().then(q => { QUAL = q; draw(); });
  unsub.push(fsM.onSnapshot(fsM.collection(db, "pages"), s => { PAGES = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); draw(); },
    err => { $("#photoList").innerHTML = `<li class="msg err">${esc(niceError(err, true))}</li>`; }));
  unsub.push(fsM.onSnapshot(fsM.collection(db, "photoPicks"), s => { PICKS = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); draw(); }, () => {}));
  $("#photoList").addEventListener("click", async e => {
    const b = e.target.closest("[data-pick]"); if (!b) return;
    const { slug, id, pick } = b.dataset;
    const v = { ...((PICKS[slug] || {}).v || {}) };
    if (pick) v[id] = pick; else delete v[id];
    b.disabled = true;
    try { await fsM.setDoc(fsM.doc(db, "photoPicks", slug), { v, t: fsM.serverTimestamp() }); }
    catch (err) { alert(niceError(err, true)); b.disabled = false; }
  });
}
