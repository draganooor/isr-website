// Admin tab "Protokoll" (Dragan 17.12.2026): everything that happens in Mission Control, newest first, in Ibiza time,
// with filters for DJ, kind and who. Two sources, merged:
//  1. activity/{id}: the log written since 18.12.2026 by portal/activity.js (residents, guest DJs, admin actions) and the
//     logins taken from Firebase Auth by scripts/activity_auth.py (also the ones from before the log existed)
//  2. the documents themselves, for everything before the log and for what the server does: bookings (slots), show and
//     promo uploads, tracks, Mixcloud/SoundCloud, push messages and credits, prize wheel, show archive, sign-ups, guest
//     mixes, community chat, pages and sent mails, each with the time stored on it (t, doneAt, approvedAt, …).
// An entry from 2 is left out when the log already has the same document at about the same time.
import { db, fsM, $, esc, niceError } from "../portal/fb.js";
import { slotLabel, CH } from "../portal/activity.js?v=2";

const KIND = {
  open: "Mission Control geöffnet", login: "Anmeldung", signup: "Login erstellt", account: "Zugang (Patreon)", booking: "Buchung", cancel: "Storno",
  show: "Show-Upload / Promo", page: "Page", photo: "Fotos", track: "Tracks", publish: "Mixcloud / SoundCloud", push: "Push", merch: "Mini-Shop",
  wheel: "Glücksrad", archive: "Show-Archiv", chat: "Chat", guest: "Gast-Einreichung", mail: "Mails", admin: "Admin-Aktion",
};
const WHO = { resident: "Resident", guest: "Gast", admin: "Admin", system: "System" };
const PUB = { mixcloud: "Mixcloud-Upload", soundcloud: "SoundCloud-Upload", repost: "SoundCloud-Repost" };
const GKIND = { guest: "Gast", "supporter-low": "Supporter", "supporter-high": "Supporter" };
const fmt = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Madrid", weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const msOf = x => x?.toMillis ? x.toMillis() : x instanceof Date ? +x : typeof x === "string" && x ? Date.parse(x) || 0 : typeof x === "number" ? x : 0;
const cut = (s, n = 120) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const q = s => `„${cut(s, 100)}“`;
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" });
const dayOf = ms => dayFmt.format(ms); // "2026-12-17", Ibiza time
const norm = s => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

let ALL = [], LIMIT = 400, SHOW = 300, loaded = false, loading = false, PRIZE = {};

async function load() {
  if (loading) return; loading = true;
  $("#logInfo").textContent = "Lädt…"; $("#logReload").disabled = true;
  const errs = [];
  const get = async (name, qq) => { try { return (await fsM.getDocs(qq)).docs.map(d => ({ id: d.id, path: d.ref.path, ...d.data() })); } catch (e) { errs.push(name + ": " + niceError(e, true)); return []; } };
  const by = (c, f = "t", n = LIMIT) => fsM.query(fsM.collection(db, c), fsM.orderBy(f, "desc"), fsM.limit(n));
  if (!Object.keys(PRIZE).length) PRIZE = await fetch("../wheel.json", { cache: "no-store" }).then(r => r.json()).then(w => Object.fromEntries(w.prizes.map(p => [p.key, p.de || p.key]))).catch(() => ({}));
  const [log, access, slots, shows, promo, publish, tracks, pushes, pushBuys, spins, subs, reqs, guests, blocked, pages, mail, ...chans] = await Promise.all([
    get("Protokoll", by("activity", "t", LIMIT * 3)), get("Zugänge", fsM.collection(db, "access")), get("Slots", by("slots")), get("Shows", by("shows")),
    get("Promo", by("promo")), get("Mixcloud/SoundCloud", by("publish")), get("Tracks", by("tracks")), get("Push", by("pushes")),
    get("Push-Credits", by("pushBuys")), get("Glücksrad", by("spins", "spunAt")), get("Show-Archiv", by("archiveSubs")),
    get("Anmeldungen", by("requests")), get("Gäste", by("guests")), get("Blockierte Nachrichten", by("communityBlocked")),
    get("Pages", by("pages")), get("Mails", by("mail", "t", Math.min(LIMIT, 250))),
    ...Object.keys(CH).map(ch => get("Chat " + CH[ch], by(fsM.collection(db, "community", ch, "msgs").path))),
  ]);

  // who is who: login (uid) and e-mail → DJ name / page
  const ACC = {}, MAIL = {}, REF = {};
  for (const a of access) { ACC[a.id] = { name: a.name || "", slug: a.slug || "", role: a.role === "guest" ? "guest" : "resident" }; if (a.email) MAIL[String(a.email).toLowerCase()] = ACC[a.id]; }
  for (const g of guests) if (g.email && !MAIL[String(g.email).toLowerCase()]) MAIL[String(g.email).toLowerCase()] = { name: g.name || "", slug: "", role: "guest" };
  const person = x => (x.uid && ACC[x.uid]) || { name: x.name || "", slug: x.slug || "", role: "resident" };
  for (const l of [access, slots, shows, promo, publish, tracks, pushes, pushBuys, spins, subs, reqs, guests, pages, ...chans])
    for (const x of l) REF[x.path] = x.path.startsWith("access/") ? ACC[x.id] : x.path.startsWith("guests/") ? { name: x.name, slug: "", role: "guest" } : person(x);

  const out = [];
  const add = (ms, kind, role, p, text, ref, src = "data") => { if (ms) out.push({ ms, kind, role, name: p?.name || "", slug: p?.slug || "", text, ref: ref || "", src }); };
  const isr = { name: "ISR", slug: "" }, sys = { name: "System", slug: "" };

  for (const x of log) {
    const tgt = x.role === "admin" ? (x.tname || x.tslug ? { name: x.tname || (Object.values(ACC).find(a => a.slug === x.tslug) || {}).name || x.tslug, slug: x.tslug || "" } : REF[x.ref] || null) : null;
    const p = x.role === "admin" ? { name: "ISR" + (tgt?.name ? " → " + tgt.name : ""), slug: tgt?.slug || "" } : { name: x.name || ACC[x.uid]?.name || "", slug: x.slug || ACC[x.uid]?.slug || "" };
    let text = x.text || "";
    if (x.kind === "wheel" && /^spins\//.test(x.ref) && text === "Glücksrad gedreht") { const s = spins.find(y => y.path === x.ref); if (s) text += ": " + (PRIZE[s.prize] || s.prize); }
    add(msOf(x.t), x.kind, x.role || "resident", p, text, x.ref, "log");
  }
  for (const x of slots) {
    const s = slotLabel(x.date, x.hour);
    if (x.blocked) add(msOf(x.t), "admin", "admin", isr, `Slot gesperrt: ${s}`, x.path);
    else if (x.guestKey) add(msOf(x.t), "booking", "guest", { name: x.name }, `${GKIND[x.kind] || "Gast"}-Slot gebucht: ${s}`, x.path);
    else add(msOf(x.t), "booking", x.uid ? "resident" : "admin", x.uid ? person(x) : { name: "ISR → " + (x.name || "") }, `Slot gebucht: ${s}`, x.path);
  }
  for (const x of shows) {
    add(msOf(x.t), "show", "resident", person(x), `Show eingereicht: ${q(x.title)}, Sendung ${slotLabel(x.airDate)}${x.airTime ? " " + x.airTime : ""}${x.late ? " (nach der Frist)" : ""}`, x.path);
    add(msOf(x.doneAt), "admin", "admin", { name: "ISR → " + (person(x).name || ""), slug: person(x).slug }, `Show als programmiert markiert: ${q(x.title)}`, x.path);
  }
  for (const x of promo) {
    add(msOf(x.t), "show", "resident", person(x), `Promo-Foto eingereicht${x.files?.length > 1 ? ` (${x.files.length})` : ""}`, x.path);
    add(msOf(x.doneAt), "admin", "admin", { name: "ISR → " + (person(x).name || ""), slug: person(x).slug }, "Promo als gepostet markiert", x.path);
  }
  for (const x of publish) add(msOf(x.t), "publish", "resident", person(x), `${PUB[x.kind] || "Einreichung"} eingereicht: ${x.kind === "repost" ? cut(x.link) : q(x.title)}${x.status === "done" ? " ✓ erledigt" : ""}`, x.path);
  for (const x of tracks) {
    const p = person(x), tp = { name: "ISR → " + (p.name || ""), slug: p.slug }, title = (x.artist ? cut(x.artist, 60) + " – " : "") + q(x.title);
    add(msOf(x.t), "track", "resident", p, `Track eingereicht: ${title}`, x.path);
    add(msOf(x.approvedAt), "admin", "admin", tp, `Track angenommen: ${title}`, x.path);
    if (x.status === "declined") add(msOf(x.doneAt), "admin", "admin", tp, `Track abgelehnt: ${title}`, x.path);
    add(msOf(x.rotationAt), "admin", "admin", tp, `Track in die Rotation genommen: ${title}`, x.path);
    add(msOf(x.endedAt), x.endedBy === "admin" ? "admin" : "track", x.endedBy === "admin" ? "admin" : "system", x.endedBy === "admin" ? tp : { name: "System → " + (p.name || ""), slug: p.slug }, `Track aus der Rotation genommen: ${title}`, x.path);
  }
  for (const x of pushes) {
    if (x.status === "new" && !x.order && !x.spin && !x.credit) continue;
    add(msOf(x.t), "push", "resident", person(x), `Push-Nachricht gebucht${x.order ? ", mit PayPal bezahlt" : x.spin ? " mit Glücksrad-Gewinn" : x.how === "credit" || x.credit ? " mit Credit" : ""} für die Show ${cut(x.start, 16).replace("T", " ")}: ${q(x.text)}`, x.path);
    add(msOf(x.scheduledAt), "admin", "admin", { name: "ISR → " + (person(x).name || ""), slug: person(x).slug }, "Push-Nachricht als eingeplant markiert", x.path);
  }
  for (const x of pushBuys) add(msOf(x.t), "push", "resident", person(x), `Push-Credits gekauft: ${x.pack === 10 ? "10er-Pack (99 €)" : "1 Credit (11,90 €)"}${x.status === "paid" ? " ✓ bezahlt" : ""}`, x.path);
  for (const x of spins) {
    if (x.test) continue;
    const p = person(x), prize = PRIZE[x.prize] || x.prize || "";
    add(msOf(x.spunAt), "wheel", "resident", p, `Glücksrad gedreht: ${prize}`, x.path);
    if (x.ship) add(msOf(x.shipAt), "wheel", "resident", p, `Gewinn ${prize}: Größe und Lieferadresse angegeben`, x.path);
    if (x.claim) add(msOf(x.claimAt), "wheel", "resident", p, `Shop-Gutschein eingelöst: Bestellung ${cut(x.claim.order, 40)}, ${x.claim.total} €`, x.path);
    add(msOf(x.doneAt), "admin", "admin", { name: "ISR → " + (p.name || ""), slug: p.slug }, `Glücksrad-Gewinn erledigt: ${prize}`, x.path);
  }
  for (const x of subs) add(msOf(x.t), "archive", "resident", person(x), `Show-Archiv-Abo abgeschlossen (PayPal)${x.active === false ? ", nicht mehr aktiv" : ""}`, x.path);
  for (const x of reqs) {
    add(msOf(x.t), "signup", "resident", { name: x.name, slug: x.slug }, `Login selbst erstellt, Anfrage für die Page „${cut(x.name, 60)}“${x.verified ? " (E-Mail bestätigt)" : ""}`, x.path);
    if (x.status === "approved" || x.status === "declined") add(msOf(x.doneAt), "admin", "admin", { name: "ISR → " + (x.name || ""), slug: x.slug }, x.status === "approved" ? "Anmeldung freigegeben" : "Anmeldung abgelehnt", x.path);
  }
  for (const x of access) {
    if (x.role === "guest") add(msOf(x.t), "signup", "guest", ACC[x.id], "Gast-Login erstellt", x.path);
    else if (x.via !== "request") add(msOf(x.t), "account", "system", { name: ACC[x.id].name, slug: ACC[x.id].slug }, "Login angelegt (Einladung bzw. automatisch über Patreon)", x.path);
  }
  for (const x of guests) {
    const p = { name: x.name || "", slug: "" }, tp = { name: "ISR → " + (x.name || ""), slug: "" };
    add(msOf(x.t), "guest", "guest", p, `Gast-Mix eingereicht${x.imported ? " (Google-Formular)" : ""}: ${q(x.title)}${x.genre ? " · " + cut(x.genre, 40) : ""}${x.country ? " · " + cut(x.country, 30) : ""}`, x.path);
    add(msOf(x.approvedAt), "admin", "admin", tp, `Gast-Mix angenommen: ${q(x.title)}`, x.path);
    if (x.status === "declined") add(msOf(x.doneAt), "admin", "admin", tp, `Gast-Mix abgelehnt: ${q(x.title)}`, x.path);
    if (x.status === "done") add(msOf(x.doneAt), "admin", "admin", tp, `Gast-Show als gesendet markiert: ${q(x.title)}`, x.path);
    add(msOf(x.supporterAt), x.supporterBy === "admin" ? "admin" : "guest", x.supporterBy === "admin" ? "admin" : "system", x.supporterBy === "admin" ? tp : p, "Supporter (Spende erkannt, Supporter-Link verschickt)", x.path);
  }
  for (const x of blocked) add(msOf(x.t), "chat", "resident", person(x), `${CH[x.ch] || "#" + x.ch}: Nachricht blockiert (Hausregeln: ${cut(x.why, 60)}): ${q(x.text)}`, x.path);
  for (const x of pages) add(msOf(x.t), "page", "resident", { name: x.name, slug: x.id }, "Page gespeichert (letzte Änderung)", x.path);
  for (const x of mail) {
    const to = String(Array.isArray(x.to) ? x.to[0] : x.to || "").toLowerCase(), p = MAIL[to];
    add(msOf(x.t), "mail", "system", { name: (p?.name ? "→ " + p.name : "→ " + to), slug: p?.slug || "" }, `Mail${x.kind ? " (" + x.kind + ")" : ""}${x.message?.subject ? ": " + q(x.message.subject) : ""}${x.delivery?.state === "ERROR" ? " ⚠ nicht zugestellt" : ""} an ${cut(to, 80)}`, x.path);
  }
  Object.keys(CH).forEach((ch, i) => {
    for (const x of chans[i]) {
      if (typeof x.text !== "string") continue;
      add(msOf(x.t), x.isr ? "admin" : "chat", x.isr ? "admin" : "resident", x.isr ? isr : person(x), `${x.isr ? "ISR schreibt in " : ""}${CH[ch]}: ${q(x.text)}${x.reply ? ` (Antwort an ${cut(x.reply.name, 40)})` : ""}`, x.path);
    }
  });

  // leave out what the log already has: same document and kind of entry within 3 minutes (photos count as page)
  const seen = {}, key = e => e.ref + "|" + (e.kind === "photo" ? "page" : e.kind);
  for (const e of out) if (e.src === "log" && e.ref) (seen[key(e)] ||= []).push(e.ms);
  ALL = out.filter(e => e.src === "log" || !(seen[key(e)] || []).some(m => Math.abs(m - e.ms) < 180e3)).sort((a, b) => b.ms - a.ms);
  loaded = true; loading = false; $("#logReload").disabled = false;
  $("#logDjs").innerHTML = [...new Set(ALL.map(e => e.name.replace(/^(ISR|System) → |^→ /, "")).filter(n => n && n !== "ISR" && !n.includes("@")))].sort((a, b) => a.localeCompare(b, "de")).map(n => `<option value="${esc(n)}">`).join("");
  $("#logInfo").textContent = `${ALL.length} Einträge geladen` + (errs.length ? ` · Nicht lesbar: ${errs.join("; ")}` : "");
  draw();
}

// a day older than what is loaded: load older entries (up to 3000 per source) before showing it
function needOlder(day) {
  if (!day || !ALL.length || loading || LIMIT >= 3000) return false;
  if (dayOf(ALL[ALL.length - 1].ms) < day) return false;
  LIMIT = Math.min(3000, LIMIT * 2); load(); return true;
}

function draw() {
  const dj = norm($("#logDj").value.trim()), kind = $("#logKind").value, who = $("#logWho").value, day = $("#logDay").value;
  if (needOlder(day)) return;
  const l = ALL.filter(e => (!kind || e.kind === kind) && (!who || e.role === who) && (!day || dayOf(e.ms) === day) && (!dj || norm(e.name).includes(dj) || norm(e.slug).includes(dj)));
  $("#logList").innerHTML = l.slice(0, SHOW).map(e => `<li style="padding:8px 0" data-search="${esc(e.slug)}"><div class="small"><b>${esc(fmt.format(e.ms))}</b> · <span class="pill">${esc(KIND[e.kind] || e.kind)}</span> · <b>${esc(e.name || "?")}</b> <span class="mute">(${esc(WHO[e.role] || e.role)})</span></div>
    <div class="small" style="margin-top:2px">${esc(e.text)}</div></li>`).join("") || '<li class="mute">Keine Einträge für diese Auswahl.</li>';
  $("#logMore").classList.toggle("hidden", l.length <= SHOW);
  $("#logMore").textContent = `Mehr anzeigen (${l.length - SHOW} weitere)`;
  $("#logOlder").classList.toggle("hidden", LIMIT >= 3000);
}

export function startLog(unsub) {
  $("#logKind").innerHTML = '<option value="">Alle</option>' + Object.entries(KIND).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
  const tab = document.querySelector('[data-tab="log"]');
  const open = () => { if (!loaded) load(); };
  tab.addEventListener("click", open);
  if (tab.getAttribute("aria-selected") === "true") open();
  ["input", "change"].forEach(ev => ["#logDj", "#logKind", "#logWho", "#logDay"].forEach(s => $(s).addEventListener(ev, () => { SHOW = 300; draw(); })));
  $("#logReload").onclick = () => load();
  $("#logMore").onclick = () => { SHOW += 300; draw(); };
  $("#logOlder").onclick = () => { LIMIT = Math.min(3000, LIMIT * 2); load(); };
  unsub.push(() => { loaded = false; ALL = []; });
}
