// Tab "Agency" (Dragan 01.01.2027): books the agency page, shows its link, and holds what only this page needs: the tech
// rider, more press photos and links to other mixes and videos -> agency/{slug}. Bio, links and up to 5 photos come from
// "Your page"; every photo, from there and from here, goes into the press kit. The page itself
// is agency/agency.js, the PDF agency/kit.js; scripts/agency.py checks the payment, puts the page online and mails the
// booking requests. Former residents keep this tab while they pay (app.js agencyMode). Before the opening (public/agency.open) only the test login has this tab, without paying.
import { db, st, fsM, stM, $, esc, setMsg, fbPhoto, upload, shrink, typeOf } from "../portal/fb.js";
import { t, tn, LOC, PAYPAL_LOCALE } from "./i18n.js?v=98";
import { A } from "./agency-text.js?v=6";
import { photoStatus, loadQuality, loadPicks, pagePhotos } from "../portal/photos.js";

const LINES = [["players", "Players or turntables", "Pioneer DJ CDJ-3000"], ["mixer", "Mixer", "Pioneer DJ DJM-900NXS2"], ["monitors", "Booth monitors", "2 monitors at ear height"],
  ["media", "USB, laptop or controller", "2 USB sticks, no laptop"], ["mic", "Microphone", "1 wireless microphone"], ["booth", "Booth", "Stable table, about 100 cm high"],
  ["soundcheck", "Sound check", "15 minutes before doors"], ["hospitality", "Food and drinks", "Still water in the booth"], ["travel", "Travel and hotel", "Return travel and 1 hotel night"]];
const MAX_MORE = 20, MAX_MEDIA = 30; // firestore.rules /agency
let ME = null, ACC = null, RUN = 0, OWN = [], DATA = null, paypal = null; // OWN: photos of "Your page", DATA: agency/{slug} as saved
const ref = (...p) => fsM.doc(db, ...p), read = (...p) => fsM.getDoc(ref(...p)).then(d => d.exists() ? d.data() : null);
export const pageUrl = slug => `${location.origin}/agency/?dj=${encodeURIComponent(slug)}`;
export const stopAgency = () => { RUN++; ME = ACC = null; $("#agencyBox").innerHTML = ""; };

export async function startAgency(me, acc) {
  const box = $("#agencyBox"), run = ++RUN; ME = me; ACC = acc;
  let conf, mine, page, sub, qual, picks;
  try { [conf, mine, page, sub, qual, picks] = await Promise.all([read("public", "agency"), read("agency", acc.slug), read("pages", acc.slug), read("agencySubs", acc.slug), loadQuality(), loadPicks(acc.slug)]); }
  catch (e) { console.error(e); if (run === RUN) box.innerHTML = `<div class="card"><p class="mute">${esc(A("Could not load right now. Please try again later."))}</p></div>`; return; }
  if (run !== RUN) return;
  conf ||= {};
  if (!acc.test && !conf.open && !acc.agency) return;
  const unlocked = acc.test || !!sub?.active, online = (conf.slugs || []).includes(acc.slug), rider = mine?.rider || {};
  DATA = { rider, photos: (mine?.photos || []).filter(fbPhoto), media: mine?.media || [] };
  OWN = pagePhotos(page).filter(u => fbPhoto(u) && photoStatus(u, picks, qual) !== "no").sort((a, b) => (b === page.photoUrl) - (a === page.photoUrl));
  box.innerHTML = `<div class="card"><h2>${esc(A("Your agency page"))}</h2>
      <p>${esc(A("One link for clubs and promoters: all your sets, your bio, a press kit with tech rider as a PDF and a booking request form. Requests come straight to your email, and ISR takes no commission."))}</p>
      <p><b>${esc(A("€17.80 a month or €178 a year (2 months free), plus 19% VAT. Your show archive is included."))}</b></p>
      <div id="agBook"></div><p class="msg" id="agPayMsg" role="status"></p></div>` + (unlocked ? `
    <div class="card"><h2>${esc(A("Your link"))}</h2><p id="agState">${esc(A(online ? "Your page is online." : "Your page goes online within about 10 minutes."))}</p>
      <input id="agLink" readonly dir="ltr" aria-label="${esc(A("Your link"))}" value="${esc(pageUrl(acc.slug))}">
      <div class="actions"><button type="button" class="btn" id="agCopy">${esc(A("Copy link"))}</button>${online ? `<a class="btn ghost" href="${esc(pageUrl(acc.slug))}" target="_blank" rel="noopener">${esc(A("Open page"))}</a>` : ""}</div>
      <p class="mute small">${esc(A("Your bio, your links and your page photo come from \"Your Page\"."))}</p></div>
    <div class="card"><h2>${esc(A("Photos"))}</h2><p class="mute small">${esc(A("All photos go on your agency page and into the press kit: the ones from \"Your Page\" and up to {n} more you add here.", { n: MAX_MORE }))}</p>
      <div id="agPhotos" class="gal"></div><progress id="agBar" max="1" hidden></progress>
      <div class="actions"><button type="button" class="btn ghost" id="agAdd">${esc(t("+ Add photos"))}</button></div><input type="file" id="agFile" accept="image/*,.heic,.heif" multiple hidden><p class="msg" id="agPhotoMsg" role="status"></p></div>
    <div class="card"><h2>${esc(A("More mixes and videos"))}</h2><p class="mute small">${esc(A("Paste links to your YouTube videos and to your mixes on Mixcloud and SoundCloud. Your ISR shows are on the page already."))}</p>
      <form id="agMediaForm"><label for="agUrl">${esc(A("Link"))}</label><input id="agUrl" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" dir="ltr" maxlength="400" placeholder="https://" required>
      <label for="agTitle">${esc(A("Title (optional)"))}</label><input id="agTitle" maxlength="120" autocomplete="off">
      <div class="actions"><button class="btn ghost" id="agMediaAdd">${esc(A("Add link"))}</button></div></form><p class="msg" id="agMediaMsg" role="status"></p><ul id="agMedia" style="list-style:none;margin:0;padding:0"></ul></div>
    <form class="card" id="agForm"><h2>${esc(A("Tech rider"))}</h2>
      <p class="mute small">${esc(A("Write it in English if you can: promoters everywhere read it. Empty fields are left out."))}</p>
      <div class="row"><div><label for="ag-decks">${esc(A("Number of players"))}</label><select id="ag-decks">${["2", "3", "4"].map(n => `<option${(rider.decks || "2") === n ? " selected" : ""}>${n}</option>`).join("")}</select></div>
      ${LINES.map(([k, l, ph]) => `<div><label for="ag-${k}">${esc(A(l))}</label><input id="ag-${k}" maxlength="200" autocomplete="off" placeholder="${esc(ph)}" value="${esc(rider[k] || "")}"></div>`).join("")}</div>
      <label for="ag-notes">${esc(A("Anything else"))}</label><textarea id="ag-notes" rows="4" maxlength="1000">${esc(rider.notes || "")}</textarea>
      <div class="actions"><button class="btn" id="agSave">${esc(A("Save"))}</button></div><p class="msg" id="agMsg" role="status"></p></form>` : "");
  book(conf, sub, unlocked, run);
  if (!unlocked) return;
  drawPhotos(); drawMedia();
  if (!mine) save({}).catch(console.error); // the page can go online right away, everything else is optional
  $("#agAdd").addEventListener("click", () => $("#agFile").click());
  $("#agFile").addEventListener("change", addPhotos);
  $("#agPhotos").addEventListener("click", delPhoto);
  $("#agMediaForm").addEventListener("submit", addMedia);
  $("#agMedia").addEventListener("click", async e => { const b = e.target.closest("[data-i]"); if (!b) return; b.disabled = true;
    try { await save({ media: DATA.media.filter((x, i) => i !== +b.dataset.i) }); setMsg($("#agMediaMsg"), A("Link removed."), "ok"); } catch (err) { failed("#agMediaMsg", err); } drawMedia(); });
  $("#agCopy").addEventListener("click", async e => { const b = e.target;
    try { await navigator.clipboard.writeText($("#agLink").value); b.textContent = A("Copied ✓"); setTimeout(() => { b.textContent = A("Copy link"); }, 2000); } catch (err) { $("#agLink").select(); } });
  $("#agForm").addEventListener("submit", async e => {
    e.preventDefault(); const btn = $("#agSave"), msg = $("#agMsg"), r = { decks: $("#ag-decks").value };
    for (const k of [...LINES.map(l => l[0]), "notes"]) { const v = $("#ag-" + k).value.trim(); if (v) r[k] = v; }
    btn.disabled = true; setMsg(msg, A("Saving…"));
    try { await save({ rider: r }); setMsg(msg, A("Saved ✓ Your page and press kit are up to date."), "ok"); } catch (err) { failed("#agMsg", err); }
    btn.disabled = false;
  });
}

const failed = (box, err) => { console.error(err); setMsg($(box), A("That didn't work. Please try again later."), "err"); };
async function save(part) {
  const d = { ...DATA, ...part };
  await fsM.setDoc(ref("agency", ACC.slug), { uid: ME.uid, slug: ACC.slug, name: ACC.name, ...d, t: fsM.serverTimestamp() });
  DATA = d;
}
function drawPhotos() {
  $("#agPhotos").innerHTML = OWN.map((u, i) => `<figure><img src="${esc(u)}" alt=""><figcaption>${esc(A(i ? "From \"Your Page\"" : "Cover"))}</figcaption></figure>`).join("")
    + DATA.photos.map((u, i) => `<figure><img src="${esc(u)}" alt=""><figcaption>${OWN.length || i ? "" : esc(A("Cover")) + "<br>"}<button type="button" data-i="${i}">${esc(t("Remove"))}</button></figcaption></figure>`).join("");
  $("#agAdd").disabled = DATA.photos.length >= MAX_MORE;
}
// same checks as under "Your page", but a press photo may also show the crowd or the booth, without a face
async function addPhotos(e) {
  const files = [...e.target.files], msg = $("#agPhotoMsg"), bad = [], run = RUN; e.target.value = "";
  const free = MAX_MORE - DATA.photos.length; let added = 0;
  if (!files.length) return;
  if (files.length > free) bad.push(A("You can add up to {n} photos here.", { n: MAX_MORE }));
  const [{ toJpeg }, { checkPhoto }] = await Promise.all([import("../portal/photojpeg.js?v=1"), import("../portal/photocheck.js?v=2")]);
  $("#agAdd").disabled = true;
  for (let f of files.slice(0, free)) {
    setMsg(msg, t("Checking \"{name}\"…", { name: f.name }));
    try { if (!/^image\//.test(typeOf(f))) throw 0; f = await toJpeg(f); } catch (err) { bad.push(t('"{name}" is not a photo. Please choose a JPG, PNG or HEIC photo.', { name: f.name })); continue; }
    const c = await checkPhoto(f).catch(() => ({ ok: true }));
    if (c.reason === "small") { bad.push(t("\"{name}\" is too small. Please upload a bigger photo (at least 1000 pixels wide).", { name: f.name })); continue; }
    if (c.reason === "blurry") { bad.push(t("\"{name}\" is blurry. Please upload a sharp photo.", { name: f.name })); continue; }
    try {
      const blob = await shrink(f, 2400), show = p => setMsg(msg, t("Uploading your photo… {p}%", { p: Math.round(p * 100) })); show(0);
      const path = await upload(`photos/${ME.uid}/${Date.now()}.jpg`, blob, $("#agBar"), blob.type || "image/jpeg", show);
      await save({ photos: [...DATA.photos, await stM.getDownloadURL(stM.ref(st, path))] });
      if (run !== RUN) return; // signed out meanwhile
      added++; drawPhotos(); $("#agAdd").disabled = true;
    } catch (err) { if (run !== RUN) return; console.error(err); bad.push(A("That didn't work. Please try again later.")); }
  }
  $("#agBar").hidden = true; drawPhotos();
  setMsg(msg, bad.length ? [...new Set(bad)].join(" ") : tn(added, "Photo added ✓", "{n} photos added ✓"), bad.length ? "err" : "ok");
}
async function delPhoto(e) {
  const b = e.target.closest("[data-i]"); if (!b || !confirm(t("Remove this photo?"))) return;
  const u = DATA.photos[+b.dataset.i]; b.disabled = true;
  try {
    await save({ photos: DATA.photos.filter(x => x !== u) });
    const path = decodeURIComponent((u.split("/o/")[1] || "").split("?")[0]);
    if (path.startsWith(`photos/${ME.uid}/`)) await stM.deleteObject(stM.ref(st, path)).catch(() => {});
    setMsg($("#agPhotoMsg"), t("Photo removed."), "ok");
  } catch (err) { failed("#agPhotoMsg", err); }
  drawPhotos();
}

// a pasted link as it is saved, or "" when it is no video or mix
export function mediaUrl(v) {
  let u; try { u = new URL(/^https?:\/\//i.test(v.trim()) ? v.trim() : "https://" + v.trim()); } catch (e) { return ""; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, ""), path = u.pathname.replace(/\/+$/, "");
  if (["youtube.com", "youtu.be", "youtube-nocookie.com"].includes(host)) {
    const id = host === "youtu.be" ? path.slice(1) : u.searchParams.get("v") || (path.match(/^\/(?:shorts|live|embed)\/([^/]+)$/) || [])[1] || "";
    return /^[\w-]{11}$/.test(id) ? "https://www.youtube.com/watch?v=" + id : "";
  }
  if (!/^\/[^/]+\/[^ "<>]+$/.test(path)) return host === "on.soundcloud.com" && /^\/\w+$/.test(path) ? `https://${host}${path}` : ""; // a profile is no mix, those links are under "Your page"
  if (host === "mixcloud.com") return `https://www.mixcloud.com${path}/`;
  if (host === "soundcloud.com") return `https://soundcloud.com${path}`; // without tracking; private links keep their /s-… part
  return "";
}
// Mixcloud and SoundCloud tell the title; without one (YouTube doesn't) the page shows a neutral one
async function titleOf(url) {
  try {
    const mc = url.startsWith("https://www.mixcloud.com/"), q = mc ? url.replace("https://www.mixcloud.com", "https://api.mixcloud.com") : /soundcloud/.test(url) ? "https://soundcloud.com/oembed?format=json&url=" + encodeURIComponent(url) : "";
    if (!q) return "";
    const r = await fetch(q, { signal: AbortSignal.timeout(6000) }), j = r.ok ? await r.json() : {};
    return String(j.name || j.title || "");
  } catch (e) { return ""; }
}
async function addMedia(e) {
  e.preventDefault(); const msg = $("#agMediaMsg"), btn = $("#agMediaAdd"), url = mediaUrl($("#agUrl").value), run = RUN;
  if (!url) { $("#agUrl").focus(); return setMsg(msg, A("This is not a link to a YouTube video or to a mix on Mixcloud or SoundCloud. Please open the video or mix and copy its link."), "err"); }
  if (DATA.media.some(x => x.split(" ")[0] === url)) return setMsg(msg, A("This link is on your page already."), "err");
  if (DATA.media.length >= MAX_MEDIA) return setMsg(msg, A("You can add up to {n} links.", { n: MAX_MEDIA }), "err");
  btn.disabled = true; setMsg(msg, A("Saving…"));
  try {
    const title = ($("#agTitle").value.trim() || await titleOf(url)).replace(/\s+/g, " ").trim().slice(0, 120);
    if (run !== RUN) return;
    await save({ media: [...DATA.media, (url + " " + title).trim()] });
    $("#agUrl").value = $("#agTitle").value = ""; setMsg(msg, A("Link added ✓"), "ok"); drawMedia();
  } catch (err) { failed("#agMediaMsg", err); }
  btn.disabled = false;
}
function drawMedia() {
  $("#agMedia").innerHTML = DATA.media.map((x, i) => { const [url] = x.split(" "), title = x.slice(url.length + 1), site = /youtube/.test(url) ? "YouTube" : /mixcloud/.test(url) ? "Mixcloud" : "SoundCloud";
    return `<li style="display:flex;gap:12px;align-items:center;justify-content:space-between;padding:10px 0;border-top:1px solid #0001"><a href="${esc(url)}" target="_blank" rel="noopener" style="min-width:0;overflow-wrap:anywhere">${esc(title || url.replace("https://", ""))} <span class="mute small">${site}</span></a>
      <button type="button" class="btn ghost" data-i="${i}" aria-label="${esc(t("Remove") + " " + (title || url))}">${esc(t("Remove"))}</button></li>`; }).join("");
}

// same PayPal subscription as the show archive (resident/app.js startArchive), custom_id "agency:" + slug
async function book(conf, sub, unlocked, run) {
  const box = $("#agBook"), msg = $("#agPayMsg");
  if (ACC.test && !conf.open) { box.innerHTML = `<p class="mute small">${esc(A("Test login: unlocked without payment. Residents don't see this tab yet."))}</p>`; return; }
  if (sub?.active) { box.innerHTML = `<p><b>${esc(A("Your agency page is booked ✓"))}</b> ${esc(A("You can manage or cancel the subscription in your PayPal account."))}</p>`; return; }
  const wait = `<p><b>${esc(A("Thanks! We are checking your subscription with PayPal. Your page switches on within a few minutes."))}</b></p>`;
  if (sub?.sub && sub.checkedSub !== sub.sub) { box.innerHTML = wait; return; }
  if (!conf.clientId || !conf.planId || !conf.planYearId) { box.innerHTML = `<p class="mute small">${esc(A("Could not load right now. Please try again later."))}</p>`; return; }
  const eur = x => new Intl.NumberFormat(LOC, { style: "currency", currency: "EUR" }).format(x);
  box.innerHTML = `<p class="mute small">${esc(A("If you pay for the show archive every month, that subscription ends by itself after you book."))}</p>
    <label for="agPlan">${esc(A("Payment"))}</label><select id="agPlan" style="max-width:360px"><option value="m">${esc(A("Monthly"))}</option><option value="y">${esc(A("Yearly (2 months free)"))}</option></select>
    <table class="small" id="agSum" style="max-width:360px;width:100%;margin-top:12px"></table><div id="agPP" style="max-width:360px;margin-top:12px"></div>`;
  const year = () => $("#agPlan").value === "y", sum = () => { const net = +(year() ? conf.priceYear : conf.price), vat = Math.round(net * +conf.tax) / 100;
    $("#agSum").innerHTML = [[A("Price"), net], [A("VAT {pct}%", { pct: conf.tax }), vat], [A("Total"), net + vat]].map(([a, b], i) => `<tr${i > 1 ? ' style="font-weight:700"' : ""}><td>${esc(a)}</td><td style="text-align:end">${esc(eur(b))}</td></tr>`).join(""); };
  $("#agPlan").addEventListener("change", sum); sum();
  try {
    // own namespace: the show archive and push tabs load PayPal's script with other settings
    paypal ||= new Promise((ok, bad) => { const s = document.createElement("script"); s.dataset.namespace = "paypalAgency"; s.onload = () => ok(window.paypalAgency); s.onerror = bad;
      s.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(conf.clientId)}&vault=true&intent=subscription&currency=EUR${PAYPAL_LOCALE ? "&locale=" + PAYPAL_LOCALE : ""}`; document.head.append(s); });
    const pp = await paypal; if (run !== RUN) return;
    await pp.Buttons({ style: { shape: "pill", label: "subscribe" },
      createSubscription: (d, actions) => actions.subscription.create({ plan_id: year() ? conf.planYearId : conf.planId, custom_id: "agency:" + ACC.slug }),
      onApprove: async d => { try { await fsM.setDoc(ref("agencySubs", ACC.slug), { uid: ME.uid, slug: ACC.slug, sub: d.subscriptionID, t: fsM.serverTimestamp() }, { merge: true }); box.innerHTML = wait; }
        catch (e) { console.error(e); setMsg(msg, A("Payment done, but we couldn't save it. Please write to residents@ibizastardustradio.com with this id: {id}", { id: d.subscriptionID }), "err"); } },
      onError: () => setMsg(msg, A("PayPal could not start. Please try again later."), "err") }).render("#agPP");
  } catch (e) { paypal = null; console.error(e); setMsg(msg, A("PayPal could not start. Please try again later."), "err"); }
}
