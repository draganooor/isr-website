// Admin tab "Gäste": guest DJ mixes from /guest. Listen, accept (sends the acceptance email with the booking links)
// or decline. The acceptance mail carries a personal booking link (guest/book.html); the calendar sync fills in the air date.
import { db, st, fsM, stM, $, esc, mb, setMsg, niceError } from "../portal/fb.js";
import { GUEST_MAIL, guestMail, declineMail, supporterMail, residentMail, bookedMail, reminderMail } from "../portal/guest-mail.js?v=6";
import { queueMail } from "../portal/mail-queue.js?v=13";
import { untranslated } from "../portal/mail-text.js?v=3";

const SITE = new URL("../", location.href).href;
const fmtDate = s => s ? new Date(s + "T12:00:00").toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "";
const fmtTs = t => t?.toDate ? t.toDate().toLocaleString("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const url = path => stM.getDownloadURL(stM.ref(st, path));
const pad = n => String(n).padStart(2, "0");
// Instagram followers behind the handle (scripts/guest_followers.py, hourly): under 10,000 with one decimal (2,4K), above in whole thousands (37K)
const kfmt = n => n < 10000 ? (Math.floor(n / 100) / 10).toFixed(1).replace(".", ",") + "K" : Math.round(n / 1000) + "K";
const followers = x => typeof x.igFollowers === "number" ? ` <b title="${x.igFollowers.toLocaleString("de-DE")} Follower auf Instagram">${kfmt(x.igFollowers)}</b>` : "";
const insta = h => h ? `<a href="https://www.instagram.com/${esc(h.replace(/^@/, ""))}/" target="_blank" rel="noopener">${esc(h)}</a>` : "";
let G = {}, MAILCFG = {}, LAST = null;
// processed guests are shown folded; remember which ones are open so a live refresh doesn't snap them shut
const OPEN = new Set();
let NEWEST_FIRST = localStorage.getItem("gNewSort") === "newest";
const badge = (txt, cls) => `<span class="gbadge ${cls}">${txt}</span>`;

const FIELDS = ["subject", "text", "guestLink", "guestLabel", "donateLink", "donateLabel", "declineSubject", "declineText", "supporterSubject", "supporterText", "supporterLabel", "supporterLowLink", "supporterHighLink", "residentSubject", "residentText", "residentLabel", "residentLink", "bookedSubject", "bookedText", "reminderSubject", "reminderText"];
function fillMailForm() {
  for (const k of FIELDS) { const el = $("#gm_" + k); if (el && document.activeElement !== el) el.value = MAILCFG[k] ?? GUEST_MAIL[k] ?? ""; }
}

// Guests and supporters book their hour in the portal (guest/book.html) with a personal key: one guestBook/{key}
// document per guest and kind, made here when the mail goes out (sending the mail again reuses the key).
// Mails to guests go out from info@ (residents keep the default sender residents@)
const GUEST_FROM = { from: "Ibiza Stardust Radio <info@ibizastardustradio.com>", replyTo: "info@ibizastardustradio.com" };
const BOOK_PAGE = "https://guest.ibizastardustradio.com/book/";
const MC_PAGE = SITE + "resident/";
const newKey = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))).replace(/\+/g, "-").replace(/\//g, "_");
// Does this DJ have an area in Mission Control where the status of this mix shows (password chosen right after sending it,
// guest/app.js)? Not when an earlier mix was accepted: then the area shows the booking calendar instead of the status.
async function hasArea(x) {
  if (!x.uid) return false;
  const d = await fsM.getDoc(fsM.doc(db, "access", x.uid)), a = d.exists() ? d.data() : null;
  if (!a || a.role !== "guest" || a.disabled || a.bookKey) return false;
  const yes = g => ["approved", "booked", "done", "expired", "resident"].includes(g.status);
  if (a.gid && a.gid !== x.id) { const g = await fsM.getDoc(fsM.doc(db, "guests", a.gid)); if (g.exists() && yes(g.data())) return false; }
  return !(await fsM.getDocs(fsM.query(fsM.collection(db, "guests"), fsM.where("uid", "==", x.uid)))).docs.some(g => g.id !== x.id && yes(g.data()));
}
// Rejections (Dragan 23.12.2026): only in the DJ's own area, so they come back to the website; whoever has no area gets the
// mail. Set to true to mail every rejection again. Acceptances always go out by mail.
const DECLINE_MAIL_ALWAYS = false;
async function bookLink(x, kind) {
  const field = kind === "guest" ? "bookKey" : "supporterKey";
  let key = x[field];
  if (!key || (kind !== "guest" && x.supporterKind !== kind)) {
    key = newKey();
    await fsM.setDoc(fsM.doc(db, "guestBook", key), { gid: x.id, name: x.name, title: x.title || "", email: x.email, kind, status: "open", ...(await hasArea(x) ? { login: true } : {}), t: fsM.serverTimestamp() });
    await fsM.updateDoc(fsM.doc(db, "guests", x.id), { [field]: key, ...(kind !== "guest" ? { supporterKind: kind } : {}) });
    x[field] = key; if (kind !== "guest") x.supporterKind = kind;
  }
  // since 15.12.2026 the button opens the guest's own Mission Control (resident/guest.js): password, then booking and push.
  // The old booking page (BOOK_PAGE + "?k=" + key) keeps working for links already sent.
  return MC_PAGE + "?guest=" + key;
}
async function sendAccept(x) {
  const link = await bookLink(x, "guest");
  await queueMail(db, fsM, "accept", { cfg: { ...MAILCFG, guestLink: link }, name: x.name, title: x.title, site: SITE }, { ...GUEST_FROM, to: x.email, kind: "guest-accept" });
}
async function sendSupporter(x, tier) {
  const link = await bookLink(x, tier === "high" ? "supporter-high" : "supporter-low");
  await queueMail(db, fsM, "supporter", { cfg: { ...MAILCFG, supporterLowLink: link, supporterHighLink: link }, name: x.name, title: x.title, site: SITE, tier }, { ...GUEST_FROM, to: x.email, kind: "guest-supporter" });
}
async function sendDecline(x) {
  await queueMail(db, fsM, "decline", { cfg: MAILCFG, name: x.name, title: x.title, site: SITE }, { ...GUEST_FROM, to: x.email, kind: "guest-decline" });
}
// The mail with the booking link goes out 3 times (Dragan 31.12.2026): day 0 from here, day 7 and 14 by itself
// (scripts/guest_reminders.py), then the guest leaves the list; the link ends 7 days after the last mail. mailN/mailAt count them.
const MAILS = 3, WEEK = 7 * 864e5;
const mailed = n => ({ mailN: n, mailAt: fsM.serverTimestamp() });
const plusWeek = x => x.mailAt?.toDate ? fmtTs({ toDate: () => new Date(x.mailAt.toDate().getTime() + WEEK) }).replace(/,.*/, "") : "";
const mailNote = x => x.mailN ? ` <b>Mail ${x.mailN} von ${MAILS}</b> geschickt ${esc(fmtTs(x.mailAt))}, nächste automatisch am ${esc(plusWeek(x))}, wenn bis dahin nichts gebucht ist.` : "";
async function dropFiles(x) {
  for (const p of [x.path, x.photoPath].filter(Boolean))
    await stM.deleteObject(stM.ref(st, p)).catch(err => { if (err.code !== "storage/object-not-found") throw err; });
}

// Fast-Track: who invited the friend (refCodes/{code}.name) and the deadline (sent + 3 days, Ibiza time)
const REFNAME = {};
function fastNote(x) {
  const code = x.ref || "";
  if (code && !(code in REFNAME)) {
    REFNAME[code] = "";
    fsM.getDoc(fsM.doc(db, "refCodes", code)).then(d => { REFNAME[code] = d.exists() ? d.data().name || "" : ""; render(); }).catch(() => {});
  }
  const due = x.t?.toDate ? new Date(x.t.toDate().getTime() + 3 * 864e5) : null;
  const late = due && due < new Date();
  return `<p class="small" style="margin:8px 0 0;padding:8px 12px;border-radius:10px;background:${late ? "#f6dcdc" : "#fbeee7"}">⚡ <b>Fast-Track</b>${REFNAME[code] ? ` · eingeladen von <b>${esc(REFNAME[code])}</b>` : ""}
    · Entscheidung über eine Residency bis <b>${due ? esc(due.toLocaleString("de-DE", { timeZone: "Europe/Madrid", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) : "?"}</b>${late ? " · <b>Frist abgelaufen</b>" : ""}<br>
    „Residency: Zusage“ schickt sofort die Resident-Einladung (Mission-Control-Link, Knopf „Become a Resident“). Der Einlader bekommt 25 € Guthaben, sobald der Freund 3× bezahlt hat.</p>`;
}

function item(x, actions, extra = "", fold = "") {
  const body = `<div style="display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap">
    ${x.photoPath ? `<a data-gphoto="${esc(x.id)}" target="_blank" rel="noopener"><img class="photo" style="width:96px" alt="" data-gimg="${esc(x.id)}"></a>` : ""}
    <div style="flex:1 1 260px"><h3>${esc(x.name)} · ${esc(x.title)}${x.audioState === "bad" ? ' <span class="pill late">Datei kaputt</span>' : ""}</h3>
    <div class="mute small">${insta(x.instagram)}${followers(x)} · ${esc(x.email)}${x.size ? " · " + mb(x.size) : ""} · eingereicht ${esc(fmtTs(x.t))}${x.imported ? ` · <b>aus dem alten Formular</b> (Zeile ${esc(String(x.importRow || ""))})` : ""}</div>
    ${x.imported && !x.photoPath && x.photoLink ? `<div class="small"><a href="${esc(x.photoLink)}" target="_blank" rel="noopener">Foto in Drive</a></div>` : ""}
    ${x.genre || x.country || x.experience ? `<div class="mute small">${[[x.firstName, x.lastName].filter(Boolean).join(" "), x.genre, x.country, x.experience && "DJ seit " + x.experience.replace("under 1 year", "unter 1 Jahr").replace("1 - 5 years", "1–5 Jahren").replace("more than 5 years", "über 5 Jahren")].filter(Boolean).map(esc).join(" · ")}</div>` : ""}${extra}</div></div>
    ${x.caption ? `<details><summary class="small">Caption</summary><div class="pre">${esc(x.caption)}</div></details>` : ""}
    ${x.bio ? `<details><summary class="small">Bio</summary><div class="pre">${esc(x.bio)}</div></details>` : ""}
    ${x.tracklist ? `<details><summary class="small">Tracklist</summary><div class="pre">${esc(x.tracklist)}</div></details>` : ""}
    <div data-gplayer="${esc(x.id)}"></div>
    <div class="actions">${actions}</div>`;
  return fold ? `<li class="gdone"><details data-gfold="${esc(x.id)}"${OPEN.has(x.id) ? " open" : ""}><summary><b>${esc(x.name)}</b> · ${esc(x.title)} ${fold}</summary>${body}</details></li>` : `<li>${body}</li>`;
}

export function startGuests(unsub) {
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "donations"), fsM.where("status", "==", "unmatched"), fsM.limit(50)), s => {
    const l = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.at?.seconds || 0) - (a.at?.seconds || 0));
    $("#donationsBox").hidden = !l.length;
    $("#donations").innerHTML = l.map(x => `<li><b>${esc(x.name || x.email)}</b> · ${esc(String(x.amount))} ${esc(x.currency || "")} <span class="mute small">· ${esc(x.email)} · ${esc(fmtTs(x.at))}</span>
      <div class="actions">${(x.suggest || []).filter(s => G[s.gid]).map(s => `<button class="btn ghost" data-gdonfor="${esc(x.id)}" data-gdongid="${esc(s.gid)}" data-gdontier="${x.amount >= 20 ? "high" : "low"}">Ist ${esc(s.name)}? Supporter-Link senden</button>`).join("")}<button class="btn ghost" data-gdon="${esc(x.id)}">Erledigt</button></div></li>`).join("");
  }));
  unsub.push(fsM.onSnapshot(fsM.doc(db, "config", "guestMail"), d => { MAILCFG = d.exists() ? d.data() : {}; fillMailForm(); }));
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "guests"), fsM.orderBy("t", "desc"), fsM.limit(300)), s => {
    LAST = s.docs.map(d => ({ id: d.id, ...d.data() }));
    G = Object.fromEntries(LAST.map(x => [x.id, x]));
    render();
  }));
}

async function render() {
  const l = LAST || [];
  {
    const by = st => l.filter(x => x.status === st);
    // Fast-Track mixes (a resident's personal link, Dragan 20.12.2026) always on top: decision about a residency within 3 days
    const nw0 = NEWEST_FIRST ? by("new") : by("new").reverse(),  // default oldest first, so nobody waits longest
      nw = [...nw0.filter(x => x.fastTrack), ...nw0.filter(x => !x.fastTrack)],
      wait = by("approved"), ok = wait.filter(x => !(x.mailN >= MAILS)), out = wait.filter(x => x.mailN >= MAILS), booked = by("booked").sort((a, b) => (a.airDate + a.airTime) < (b.airDate + b.airTime) ? -1 : 1);
    // done (aired) first, then declined, each group newest first
    const old = l.filter(x => ["done", "declined", "expired", "resident"].includes(x.status)).slice(0, 30).sort((a, b) => (a.status === "done" ? 0 : 1) - (b.status === "done" ? 0 : 1));
    $("#gSort").textContent = NEWEST_FIRST ? "Neueste zuerst ↓" : "Älteste zuerst ↑";
    $("#nOk").textContent = ok.length ? `(${ok.length})` : "";
    $("#nBooked").textContent = booked.length ? `(${booked.length})` : "";
    const b = $("#nGuests"); b.hidden = !nw.length; b.textContent = nw.length;
    const listen = x => x.path ? `<button class="btn ghost" data-glisten="${esc(x.id)}">Anhören</button>`
      : x.imported && x.driveLink ? `<span class="mute small">Mix wird gerade hierher kopiert…</span> <a class="btn ghost" href="${esc(x.driveLink)}" target="_blank" rel="noopener">In Drive anhören</a>` : "";
    $("#guestsNew").innerHTML = nw.map(x => item(x, x.fastTrack
      ? `${listen(x)}<button class="btn" data-gfast="${esc(x.id)}">Residency: Zusage</button><button class="btn ghost" data-gaccept="${esc(x.id)}">Nur Gast-Show</button><button class="btn bad" data-gdecline="${esc(x.id)}">Ablehnen</button>`
      : `${listen(x)}<button class="btn" data-gaccept="${esc(x.id)}">Annehmen</button><button class="btn bad" data-gdecline="${esc(x.id)}">Ablehnen</button>`,
      x.fastTrack ? fastNote(x) : "")).join("")
      || '<li class="mute">Keine neuen Gast-Mixe.</li>';
    const hours = `<option value="">Stunde…</option>` + [...Array(24).keys()].map(h => `<option value="${pad(h)}:00">${pad(h)}:00</option>`).join("");
    $("#guestsOk").innerHTML = ok.map(x => item(x,
      `${listen(x)}<button class="btn ghost" data-gresend="${esc(x.id)}">${x.supporter ? "Supporter-Link" : "Zusage-Mail"} jetzt erneut senden</button><button class="btn ghost" data-gsup="low" data-gid="${esc(x.id)}">Hat gespendet: unter 20 €</button><button class="btn ghost" data-gsup="high" data-gid="${esc(x.id)}">Hat gespendet: ab 20 €</button>`,
      `<p class="small">Zusage geschickt ${esc(fmtTs(x.approvedAt))}.${x.supporter ? ` Supporter-Link (${x.supporter === "high" ? "ab" : "unter"} 20 €) geschickt ${esc(fmtTs(x.supporterAt))}.` : ""}${mailNote(x)} Sobald er über seinen Link in der Mail bucht (bei älteren Zusagen: in Koalendar mit <b>${esc(x.email)}</b>), erscheint der Termin hier automatisch.</p>
      <details><summary class="small">Mit anderer E-Mail gebucht? Termin von Hand eintragen</summary>
        <div class="row"><div><input type="date" data-gdate="${esc(x.id)}"></div><div><select data-ghour="${esc(x.id)}">${hours}</select></div></div>
        <div class="actions"><button class="btn ghost" data-gsetdate="${esc(x.id)}">Termin speichern</button></div></details>`,
      badge("Angenommen", "ok") + (x.mailN ? " " + badge(`Mail ${x.mailN} von ${MAILS}`, "") : "") + (x.supporter ? " " + badge("Supporter-Link", "sup") : ""))).join("")
      || '<li class="mute">Niemand wartet auf eine Buchung.</li>';
    if (out.length) $("#guestsOk").insertAdjacentHTML("beforeend", `<li class="mute small">Nach ${MAILS} Mails aus der Liste, können noch buchen bis: ${out.map(x => `${esc(x.name)} (${esc(plusWeek(x))})`).join(", ")}</li>`);
    $("#guestsBooked").innerHTML = booked.map(x => item(x,
      `<button class="btn" data-gdl="${esc(x.id)}">Herunterladen</button>${x.caption ? `<button class="btn ghost" data-gcopy="${esc(x.id)}">Caption kopieren</button>` : ""}${x.driveLink ? `<a class="btn ghost" href="${esc(x.driveLink)}" target="_blank" rel="noopener">In Drive</a>` : ""}<button class="btn ghost" data-gaired="${esc(x.id)}">Programmiert ✓</button>${x.supporterKind ? "" : `<button class="btn ghost" data-gsup="low" data-gid="${esc(x.id)}">Hat gespendet: unter 20 €</button><button class="btn ghost" data-gsup="high" data-gid="${esc(x.id)}">Hat gespendet: ab 20 €</button>`}`,
      `<p class="small">Sendetermin <b>${esc(fmtDate(x.airDate))} · ${esc(x.airTime)} Uhr</b> (Ibiza-Zeit)</p>`,
      badge(`Gebucht · ${esc(fmtDate(x.airDate))} ${esc(x.airTime)}`, "book"))).join("")
      || '<li class="mute">Noch keine gebuchten Gast-Shows.</li>';
    $("#guestsOld").innerHTML = old.map(x => `<li class="gdone"><b>${esc(x.name)}</b> · ${esc(x.title)} ${x.status === "declined" ? badge("Abgelehnt", "no") : x.status === "resident" ? badge("Resident geworden, Extra-Slot", "ok") : x.status === "expired" ? badge("Nicht gebucht, verfallen", "no") : badge("Gesendet " + esc(fmtDate(x.airDate)), "ok")}${x.driveLink ? ` <a class="small" href="${esc(x.driveLink)}" target="_blank" rel="noopener">In Drive</a>` : ""}</li>`).join("")
      || '<li class="mute">Noch nichts.</li>';
    for (const img of document.querySelectorAll("[data-gimg]")) {
      const u = await url(G[img.dataset.gimg].photoPath).catch(() => "");
      if (u) { img.src = u; img.parentElement.href = u; }
    }
  }
}

document.addEventListener("toggle", e => {
  const id = e.target.dataset?.gfold; if (!id) return;
  e.target.open ? OPEN.add(id) : OPEN.delete(id);
}, true);
$("#gSort").addEventListener("click", () => {
  NEWEST_FIRST = !NEWEST_FIRST;
  localStorage.setItem("gNewSort", NEWEST_FIRST ? "newest" : "oldest");
  render();
});

document.addEventListener("click", async e => {
  const t = e.target.closest("button"); if (!t) return;
  if (t.dataset.gdonfor) {  // donation matched by name: one tap sends the supporter link and closes the donation
    const x = G[t.dataset.gdongid], tier = t.dataset.gdontier;
    if (!x || !confirm(`Spende ${x.name} zuordnen? Der Supporter-Link (${tier === "high" ? "ab" : "unter"} 20 €) geht an ${x.email}.`)) return;
    t.disabled = true;
    try {
      await sendSupporter(x, tier);
      await fsM.updateDoc(fsM.doc(db, "guests", x.id), { supporter: tier, supporterAt: fsM.serverTimestamp(), supporterBy: "admin", ...mailed(1) });
      await fsM.updateDoc(fsM.doc(db, "donations", t.dataset.gdonfor), { status: "sent", guest: x.id, tier });
    } catch (err) { t.disabled = false; alert(niceError(err, true)); }
    return;
  }
  if (t.dataset.gskip) {  // jump 1, 2 or 5 minutes back/forward in the guest mix player
    const a = t.parentElement.parentElement.querySelector("audio"); if (!a) return;
    const end = isFinite(a.duration) ? a.duration : Infinity;
    a.currentTime = Math.min(Math.max(0, a.currentTime + Number(t.dataset.gskip)), Math.max(0, end - 0.5));
    return;
  }
  if (t.dataset.gdon) { t.disabled = true; await fsM.updateDoc(fsM.doc(db, "donations", t.dataset.gdon), { status: "done" }).catch(err => alert(niceError(err, true))); return; }
  const d = t.dataset, id = d.gfast || d.glisten || d.gaccept || d.gdecline || d.gresend || d.gsetdate || d.gdl || d.gcopy || d.gaired || (d.gsup && d.gid);
  if (!id) return;
  const x = G[id];
  try {
    if (d.glisten) {
      const box = document.querySelector(`[data-gplayer="${CSS.escape(id)}"]`);
      box.innerHTML = `<audio controls preload="none" style="width:100%;margin-top:12px" src="${esc(await url(x.path))}"></audio>`
        + `<div style="display:flex;gap:10px;margin-top:8px"><button class="btn ghost" data-gskip="-300" style="flex:1;min-height:48px;font-size:17px">« 5 Min.</button><button class="btn ghost" data-gskip="-120" style="flex:1;min-height:48px;font-size:17px">« 2 Min.</button><button class="btn ghost" data-gskip="-60" style="flex:1;min-height:48px;font-size:17px">« 1 Min.</button></div><div style="display:flex;gap:10px;margin-top:8px"><button class="btn ghost" data-gskip="60" style="flex:1;min-height:48px;font-size:17px">1 Min. »</button><button class="btn ghost" data-gskip="120" style="flex:1;min-height:48px;font-size:17px">2 Min. »</button><button class="btn ghost" data-gskip="300" style="flex:1;min-height:48px;font-size:17px">5 Min. »</button></div>`;
      box.querySelector("audio").play().catch(() => {}); t.remove();
    }
    if (d.gaccept) {
      if (!confirm(`${x.name} annehmen? Die Zusage-Mail mit dem Buchungslink geht an ${x.email}.` + (x.imported ? " Er steht schon im Sheet, es kommt keine zweite Zeile dazu." : ""))) return;
      t.disabled = true; await sendAccept(x);
      await fsM.updateDoc(fsM.doc(db, "guests", id), { status: "approved", approvedAt: fsM.serverTimestamp(), ...mailed(1) });
    }
    if (d.gfast) {  // Fast-Track yes: the resident invitation goes out right away (not 3 days later, resident_invites.py)
      if (!confirm(`${x.name} als Resident einladen? Die Resident-Einladung mit dem Mission-Control-Link geht sofort an ${x.email}. Er kann dort auch seine Gast-Show buchen.`)) return;
      t.disabled = true;
      const mc = await bookLink(x, "guest");
      await fsM.updateDoc(fsM.doc(db, "guests", id), { status: "approved", approvedAt: fsM.serverTimestamp(), residentInviteAt: fsM.serverTimestamp(), fastTrackYesAt: fsM.serverTimestamp(), ...mailed(1) });
      await queueMail(db, fsM, "resident", { cfg: MAILCFG, name: x.name, title: x.title, site: SITE, mc }, { ...GUEST_FROM, to: x.email, kind: "guest-resident-invite" });
    }
    if (d.gsup) {
      if (!confirm(`${x.name} hat ${d.gsup === "high" ? "20 € oder mehr" : "unter 20 €"} gespendet? Der passende Supporter-Link geht an ${x.email}.`)) return;
      t.disabled = true; await sendSupporter(x, d.gsup);
      await fsM.updateDoc(fsM.doc(db, "guests", id), { supporter: d.gsup, supporterAt: fsM.serverTimestamp(), supporterBy: "admin", ...mailed(1) });
    }
    if (d.gresend) {  // whoever has donated gets the supporter link again, never the normal guest link
      const n = (x.mailN || 1) + 1;
      if (n >= MAILS && !confirm(`Das ist die letzte Mail an ${x.name}. Danach verschwindet der Eintrag aus der Liste, der Link gilt noch 7 Tage.`)) return;
      t.disabled = true; await (x.supporter ? sendSupporter(x, x.supporter) : sendAccept(x)); t.textContent = "Gesendet ✓";
      await fsM.updateDoc(fsM.doc(db, "guests", id), mailed(n));
    }
    if (d.gdecline) {
      const area = await hasArea(x), byMail = DECLINE_MAIL_ALWAYS || !area;
      if (!confirm(!byMail ? `Mix von ${x.name} ablehnen? Die Absage steht dann nur im eigenen Bereich des DJs in Mission Control, es geht keine Mail raus. Mix und Foto werden gelöscht, ins Sheet kommt nichts.` : x.imported ? `Mix von ${x.name} ablehnen? Die Absage-Mail geht an ${x.email}. Nur die Kopie hier wird gelöscht, Drive und Sheet bleiben, wie sie sind.`
        : `Mix von ${x.name} ablehnen? Die Absage-Mail geht an ${x.email}. Mix und Foto werden gelöscht, ins Sheet kommt nichts.`)) return;
      t.disabled = true; if (byMail) await sendDecline(x); await dropFiles(x);
      await fsM.updateDoc(fsM.doc(db, "guests", id), { status: "declined", path: "", photoPath: "", doneAt: fsM.serverTimestamp() });
    }
    if (d.gsetdate) {
      const date = document.querySelector(`[data-gdate="${CSS.escape(id)}"]`).value, time = document.querySelector(`[data-ghour="${CSS.escape(id)}"]`).value;
      if (!date || !time) return alert("Bitte Datum und Stunde wählen.");
      await fsM.updateDoc(fsM.doc(db, "guests", id), { status: "booked", airDate: date, airTime: time, bookedBy: "admin" });
    }
    if (d.gdl) { t.disabled = true; location.href = await url(x.path); t.disabled = false; }
    if (d.gcopy) { await navigator.clipboard.writeText(x.caption + (x.instagram ? "\n\n" + x.instagram : "")); t.textContent = "Kopiert ✓"; }
    if (d.gaired) {
      if (!confirm("Show ist bei Radio King? Mix und Foto werden dann hier gelöscht" + (x.driveLink ? " (die Kopie in Drive bleibt)." : "."))) return;
      t.disabled = true; await dropFiles(x);
      await fsM.updateDoc(fsM.doc(db, "guests", id), { status: "done", path: "", photoPath: "", doneAt: fsM.serverTimestamp() });
    }
  } catch (err) { alert(err.code ? niceError(err, true) : err.message); t.disabled = false; }
});

$("#guestMailForm").addEventListener("submit", async e => {
  e.preventDefault();
  const next = Object.fromEntries(FIELDS.map(k => [k, $("#gm_" + k).value.trim()]));
  try { await fsM.setDoc(fsM.doc(db, "config", "guestMail"), next); MAILCFG = next;
    // edited texts have no translation yet (portal/mail-lang/): they go out in English in every language
    const n = FIELDS.filter(k => !/Link$/.test(k)).flatMap(k => untranslated(next[k])).length;
    setMsg($("#gmMsg"), "Gespeichert ✓" + (n ? ` ${n} Textstellen sind noch nicht übersetzt und erscheinen in allen Sprachen so wie hier. Sag Claude Bescheid, dann werden sie übersetzt.` : ""), "ok"); }
  catch (err) { setMsg($("#gmMsg"), niceError(err, true), "err"); }
});
const preview = make => () => {
  const cfg = Object.fromEntries(FIELDS.map(k => [k, $("#gm_" + k).value.trim()]));
  // the old Koalendar fields are no longer used: real mails carry a personal portal link, so the preview does too
  const demo = BOOK_PAGE + "?k=preview";
  const m = make({ ...cfg, guestLink: demo, supporterLowLink: demo, supporterHighLink: demo }, { name: "DJ Example", title: "Sunset Grooves", site: SITE });
  const w = open("", "_blank"); if (w) { w.document.write(m.html); w.document.close(); }
};
$("#gmPreview").addEventListener("click", preview(guestMail));
$("#gmDeclinePreview").addEventListener("click", preview(declineMail));
$("#gmResidentPreview").addEventListener("click", preview((c, v) => residentMail(c, { ...v, mc: MC_PAGE + "?guest=preview" })));
$("#gmReminderPreview").addEventListener("click", preview((c, v) => reminderMail(c, { ...v, date: "Monday, 1 March 2027", time: "11:00 – 12:00", slot: "Guest slot", mc: MC_PAGE + "?guest=preview#push" })));
$("#gmBookedPreview").addEventListener("click", preview((c, v) => bookedMail(c, { ...v, date: "Monday, 1 March 2027", time: "11:00 – 12:00", mc: MC_PAGE + "?guest=preview#push" })));
$("#gmSupporterPreview").addEventListener("click", preview((c, v) => supporterMail(c, { ...v, tier: "high" })));
