// Admin page for Dragan: new shows, promo material, resident invitations. Profile changes need no approval (Dragan 08.12.2026).
import { cfg, auth, db, st, appM, authM, fsM, stM, $, esc, mb, fbPhoto, setMsg, niceError } from "../portal/fb.js";
import { queueMail } from "../portal/mail-queue.js?v=12";
import { startGuests } from "./guests.js?v=29";
import { startTracks, endTracks } from "./tracks.js?v=19";
import { startWheel } from "./wheel.js?v=81";
import { startPush } from "./push.js?v=2";
import { startStats } from "./stats.js?v=2";
import { startListeners } from "./listeners.js?v=1";
import { startTranslateKey } from "./translate.js?v=1";
import { startPhotos } from "./photos.js?v=2";
import { startActivity, stopActivity } from "../portal/activity.js?v=2";
import { startLog } from "./activity.js?v=4";
import { startSignups } from "./signups.js?v=4";
import { startContacts } from "./contacts.js?v=1";
import { startResidents, setLogins, setFirstLogins, drawResidents } from "./residents.js?v=6";
import { resetResident } from "./test-reset.js?v=1";
import { DEFAULT, pad, slotId, hourLabel, ibizaNow, tierHours, tierMax, tierNotice, tierAhead, KOALENDAR } from "../portal/slots.js";

const show = id => ["loading", "login", "noadmin", "portal"].forEach(x => $("#" + x).classList.toggle("hidden", x !== id));
const FREQ = { weekly: "wöchentlich", biweekly: "alle 2 Wochen", monthly: "monatlich", once: "einmalig" };
const fmtDate = s => s ? new Date(s + "T12:00:00").toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "";
const fmtTs = t => t?.toDate ? t.toDate().toLocaleString("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const url = path => stM.getDownloadURL(stM.ref(st, path));
let unsub = [], DJS = [];

// login
$("#loginForm").addEventListener("submit", async e => {
  e.preventDefault(); setMsg($("#lMsg"), "");
  try { await authM.signInWithEmailAndPassword(auth, $("#lEmail").value.trim(), $("#lPass").value); }
  catch (err) { setMsg($("#lMsg"), niceError(err, true), "err"); }
});
$("#logout").addEventListener("click", () => authM.signOut(auth));

authM.onAuthStateChanged(auth, async u => {
  if (u && u.isAnonymous) u = null; // the live chat signs visitors in anonymously on the same site; that is not a login here
  unsub.forEach(f => f()); unsub = []; stopActivity();
  $("#logout").classList.toggle("hidden", !u); $("#who").textContent = u ? u.email : "";
  if (!u) { try { localStorage.removeItem("isrPreview"); } catch {} return show("login"); } // logged out: homepage empty again
  show("loading");
  await u.reload().catch(() => {}); await u.getIdToken(true).catch(() => {});
  if (!u.emailVerified) {
    $("#noadminText").innerHTML = `<p>Wir haben dir eine E-Mail an <b>${esc(u.email)}</b> geschickt. Bitte den Link darin antippen und danach diese Seite neu laden.</p><div class="actions"><button class="btn" onclick="location.reload()">Neu laden</button><button class="btn ghost" id="again">Mail nochmal senden</button></div>`;
    $("#again").onclick = () => authM.sendEmailVerification(u).then(() => alert("Gesendet."));
    return show("noadmin");
  }
  const ok = await fsM.getDoc(fsM.doc(db, "admins", u.email.toLowerCase())).then(d => d.exists()).catch(() => false);
  try { ok ? localStorage.setItem("isrPreview", "1") : localStorage.removeItem("isrPreview"); } catch {} // pre-launch: only a logged-in admin sees the homepage (index.html)
  if (!ok) {
    $("#noadminText").innerHTML = `<p>Dieses Konto hat keinen Admin-Zugang.</p>
      <div class="actions"><button class="btn ghost" id="logout2">Abmelden</button></div>`;
    $("#logout2").onclick = () => authM.signOut(auth);
    return show("noadmin");
  }
  startActivity({ uid: u.uid, email: u.email.toLowerCase(), role: "admin" }); // admin actions go into the activity log
  show("portal"); start();
});

document.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => {
  document.querySelectorAll("[data-tab]").forEach(x => x.setAttribute("aria-selected", x === b));
  document.querySelectorAll("[data-panel]").forEach(p => p.classList.toggle("hidden", p.dataset.panel !== b.dataset.tab));
  if (COMM) b.dataset.tab === "community" ? COMM.show() : COMM.hide();
}));
const badge = (id, n) => { $(id).hidden = !n; $(id).textContent = n || ""; };
const docs = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
const recent = c => fsM.query(fsM.collection(db, c), fsM.orderBy("t", "desc"), fsM.limit(150));

// bookable hours editor
const WD = [[1, "Mo"], [2, "Di"], [3, "Mi"], [4, "Do"], [5, "Fr"], [6, "Sa"], [0, "So"]];
$("#blHour").innerHTML = [...Array(24).keys()].map(h => `<option value="${pad(h)}">${hourLabel(h)}</option>`).join("");
let SCFG = DEFAULT, TIERS = {}, PEOPLE = []; // tier name -> resident names (from residents.json, filled by the Patreon sync)
fetch("../residents.json", { cache: "no-store" }).then(r => r.json()).then(l => {
  TIERS = {}; l.filter(r => r.tier).forEach(r => (TIERS[r.tier] ||= []).push(r.name)); drawHours(SCFG);
}).catch(() => {});
function drawHours(cfg) {
  SCFG = cfg;
  const sel = $("#tierSel"), cur = sel.value || "";
  const names = profileNames();
  sel.innerHTML = `<option value="">Standard (ohne Profil)</option>` + names.map(t => `<option value="${esc(t)}">${esc(t)}${cfg.tiers?.[t] ? "" : " · noch Standard"}</option>`).join("");
  sel.value = names.includes(cur) ? cur : "";
  drawGrid(); drawResidents();
}
function drawGrid() {
  const tier = $("#tierSel").value, hours = tier ? tierHours(SCFG, tier) : (SCFG.hours || DEFAULT.hours);
  const who = [...new Set([...PEOPLE.filter(p => p.profileBy === "admin" && p.profile === tier).map(p => p.name), ...(TIERS[tier] || [])])];
  $("#tierWho").textContent = tier ? (who.length ? "Mit diesem Profil: " + who.join(", ") : "Gerade kein Resident mit diesem Profil.") : "";
  $("#weeksAhead").value = tierAhead(SCFG, tier);
  $("#tierNotice").value = tierNotice(SCFG, tier);
  $("#tierMax").value = tierMax(SCFG, tier);
  $("#hoursGrid").innerHTML = WD.map(([d, name]) => `<div class="day"><h3>${name}</h3><div class="slotpick">${[...Array(24).keys()].map(h =>
    `<button type="button" class="slot${(hours?.[d] || []).map(Number).includes(h) ? " on" : ""}" data-wd="${d}" data-h="${h}">${pad(h)}</button>`).join("")}</div></div>`).join("");
}
$("#tierSel").addEventListener("change", drawGrid);
// the one test login of Mission Control (scripts/test_login.py, Dragan 18.12.2026): one login, switched here between the
// resident and the guest view. Its guest booking key can be opened again for the next test.
let TESTACC = null;
function drawTest() {
  const a = TESTACC, box = $("#testLogin"); if (!box) return;
  if (!a) { box.innerHTML = '<p class="mute small">Der Test-Login wird gerade angelegt.</p>'; return; }
  const inv = a.role === "guest" && !!a.testInvited, guest = a.role === "guest" && !inv, pv = a.role === "preview";
  box.innerHTML = `<p><b>${esc(a.name)}</b> · ${esc(a.email)} · zeigt gerade die <b>${inv ? "eingeladener Gast" : guest ? "Gast" : pv ? "Ex-Resident (Probezugang)" : "Resident"}</b>-Ansicht von Mission Control.</p>
    <p class="mute small">Nie auf der Website, nicht in der Resident-Liste, nicht im Community-Chat. Gebuchte Test-Slots landen echt im Kalender: nach dem Test wieder absagen bzw. unten zurücksetzen.</p>
    <div class="actions"><button class="btn${guest || pv || inv ? " ghost" : ""}" data-testrole="resident">Als Resident testen</button><button class="btn${guest ? "" : " ghost"}" data-testrole="guest">Als Gast testen</button><button class="btn${pv ? "" : " ghost"}" data-testrole="preview">Als Ex-Resident (Probezugang) testen</button><button class="btn${inv ? "" : " ghost"}" data-testrole="guest" data-testinvite>Als Gast mit Resident-Einladung testen</button>
    <button class="btn ghost" data-testreset="resident">Resident-Test zurücksetzen</button><button class="btn ghost" data-testreset="guest">Gast-Buchung zurücksetzen</button><a class="btn ghost" href="../resident/" target="_blank" rel="noopener">Mission Control öffnen</a></div><p class="msg" id="testMsg"></p>`;
}
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-testrole],[data-testreset]"); if (!b || !TESTACC) return;
  try {
    if (b.dataset.testrole) {
      // guest with a resident invitation (Dragan 20.12.2026): the invitation card, the residencies and "Take a look inside"
      const inv = "testinvite" in b.dataset, gid = TESTACC.gid || "isr-test";
      if (b.dataset.testrole === "guest") await fsM.setDoc(fsM.doc(db, "guests", gid), { residentInviteAt: inv ? fsM.serverTimestamp() : fsM.deleteField() }, { merge: true });
      await fsM.updateDoc(fsM.doc(db, "access", TESTACC.id), { role: b.dataset.testrole, testInvited: inv });
      return setMsg($("#testMsg"), "Umgestellt. Mission Control mit dem Test-Login neu laden.", "ok");
    }
    if (b.dataset.testreset === "resident") {
      if (!confirm("Resident-Test zurücksetzen?\n\nGelöscht werden beim Test-Login: gebuchte Slots, hochgeladene Shows, Promo-Fotos, Tracks, offene Uploads und die eigene Seite. Sprachwahl und Hinweise kommen wieder.\n\nBleibt: Bezahltes (Guthaben, Gutscheine, bezahlte Pushes), Chat-Nachrichten und Zeilen, die schon in den Google-Sheets stehen.")) return;
      b.disabled = true; setMsg($("#testMsg"), "Wird zurückgesetzt…");
      try {
        const n = await resetResident(TESTACC);
        return setMsg($("#testMsg"), `Resident-Test zurückgesetzt (${n.slots} Slots, ${n.uploads} Uploads gelöscht). Mission Control mit dem Test-Login neu laden.`, "ok");
      } finally { b.disabled = false; }
    }
    const ref = fsM.doc(db, "guestBook", TESTACC.bookKey), k = await fsM.getDoc(ref);
    if (k.exists() && k.data().slot) await fsM.deleteDoc(fsM.doc(db, "slots", k.data().slot)).catch(() => {});
    await fsM.updateDoc(ref, { status: "open", slot: fsM.deleteField(), bookedAt: fsM.deleteField() });
    setMsg($("#testMsg"), "Gast-Buchung zurückgesetzt, der Test-Login kann wieder einen Gast-Slot buchen.", "ok");
  } catch (err) { setMsg($("#testMsg"), niceError(err, true), "err"); }
});
// preview logins of former residents (scripts/preview_invites.py, Dragan 19.12.2026): who was invited, who looked around,
// who came back as a resident (access.previewBackAt, set by scripts/patreon_logins.py)
function drawPreviews(all) {
  const box = $("#previews"); if (!box) return;
  const inv = all.filter(a => a.previewInvitedAt && !a.test), opened = inv.filter(a => a.previewStart), back = inv.filter(a => a.previewBackAt);
  const last = a => (a.previewSeen || a.previewStart)?.seconds || 0;
  const rows = [...back.map(a => ({ a, k: 2 })), ...opened.filter(a => !a.previewBackAt).sort((x, y) => last(y) - last(x)).map(a => ({ a, k: 1 }))];
  box.innerHTML = `<p><b>${inv.length}</b> eingeladen · <b>${opened.length}</b> haben sich umgesehen · <b>${back.length}</b> wieder Resident</p>
    <ul class="list">${rows.map(({ a, k }) => `<li><b>${esc(a.name || "")}</b> <span class="mute small">${esc(a.email || "")}</span> ${k === 2 ? '<span class="pill done">wieder Resident ✓</span>' : `<span class="pill">zuletzt ${esc(fmtTs(a.previewSeen || a.previewStart))}</span>`}</li>`).join("") || '<li class="mute small">Noch niemand hat den Probezugang geöffnet.</li>'}</ul>`;
}
// what ISR can do with one login of a resident; shown per resident in the list (admin/residents.js)
function manageLogin(x) {
  const cur = x.profileBy === "admin" ? x.profile || "" : "";
  return `<p class="small"><b>Login:</b> ${esc(x.email)}${x.lang ? ` <span class="pill" title="Sprache für Mission Control, Mails und Instagram">${esc(langName(x.lang))}</span>` : ""}</p>
    <label class="small">Buchungsprofil <select data-profile="${esc(x.id)}"><option value="">Automatisch (Patreon-Tier)</option>${profileNames().map(n => `<option value="${esc(n)}"${n === cur ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
    <div class="actions"><button class="btn ghost" data-resend="${esc(x.id)}">${x.invite ? "Willkommensmail erneut senden" : "Passwort-Link senden"}</button>${x.invite ? `<button class="btn ghost" data-copylink="${esc(inviteLink(x.invite))}">Link kopieren</button>` : ""}<button class="btn ${x.disabled ? "ghost" : "bad"}" data-toggle="${esc(x.id)}">${x.disabled ? "Wieder freischalten" : "Zugang sperren"}</button></div>`;
}
// the language a DJ picked in Mission Control (access/{uid}.lang), in German
const langName = c => { try { return new Intl.DisplayNames(["de"], { type: "language" }).of(c) || c; } catch (e) { return c; } };
const profileNames = () => [...new Set([...Object.keys(TIERS), ...Object.keys(SCFG.tiers || {})])].sort();
$("#addProfile").addEventListener("click", async () => {
  const name = $("#newProfile").value.trim();
  if (!name) return;
  const cur = SCFG.tiers?.[name] || { hours: SCFG.hours || DEFAULT.hours, max: 0, notice: 0, ahead: SCFG.weeksAhead || 8 };
  try { await fsM.setDoc(fsM.doc(db, "config", "slots"), { ...SCFG, tiers: { ...(SCFG.tiers || {}), [name]: cur } }); $("#newProfile").value = ""; $("#tierSel").value = name; drawGrid(); setMsg($("#hMsg"), `Profil „${name}“ angelegt. Jetzt Zeiten antippen und speichern.`, "ok"); }
  catch (err) { setMsg($("#hMsg"), niceError(err, true), "err"); }
});
$("#koaBtn").addEventListener("click", async () => {
  setMsg($("#koaMsg"), "Wird übernommen…");
  try { await fsM.setDoc(fsM.doc(db, "config", "slots"), { ...SCFG, tiers: { ...(SCFG.tiers || {}), ...KOALENDAR } }); setMsg($("#koaMsg"), `${Object.keys(KOALENDAR).length} Profile angelegt ✓`, "ok"); }
  catch (err) { setMsg($("#koaMsg"), niceError(err, true), "err"); }
});
$("#hoursGrid").addEventListener("click", e => { const b = e.target.closest("[data-h]"); if (b) b.classList.toggle("on"); });
$("#hoursForm").addEventListener("submit", async e => {
  e.preventDefault();
  const hours = Object.fromEntries(WD.map(([d]) => [d, [...document.querySelectorAll(`[data-wd="${d}"].on`)].map(b => +b.dataset.h)]));
  const tier = $("#tierSel").value, weeksAhead = Math.max(1, Math.min(26, +$("#weeksAhead").value || 8));
  const max = Math.max(0, Math.min(31, +$("#tierMax").value || 0)), notice = Math.max(0, Math.min(60, +$("#tierNotice").value || 0));
  const next = { hours: SCFG.hours || DEFAULT.hours, max: SCFG.max || 0, notice: SCFG.notice || 0, weeksAhead: SCFG.weeksAhead || 8, tiers: { ...(SCFG.tiers || {}) } };
  if (tier) next.tiers[tier] = { hours, max, notice, ahead: weeksAhead }; else Object.assign(next, { hours, max, notice, weeksAhead });
  try { await fsM.setDoc(fsM.doc(db, "config", "slots"), next); setMsg($("#hMsg"), "Gespeichert ✓", "ok"); }
  catch (err) { setMsg($("#hMsg"), niceError(err, true), "err"); }
});
$("#blockForm").addEventListener("submit", async e => {
  e.preventDefault();
  const date = $("#blDate").value, hour = $("#blHour").value, id = slotId(date, hour);
  try {
    await fsM.runTransaction(db, async tx => {
      const ref = fsM.doc(db, "slots", id), cur = await tx.get(ref);
      if (cur.exists()) throw new Error(cur.data().blocked ? "Dieser Slot ist schon gesperrt." : `Dieser Slot ist schon von ${cur.data().name} gebucht.`);
      tx.set(ref, { blocked: true, date, hour, name: "Gesperrt", t: fsM.serverTimestamp() });
    });
    setMsg($("#blMsg"), "Gesperrt ✓", "ok");
  } catch (err) { setMsg($("#blMsg"), err.code ? niceError(err, true) : err.message, "err"); }
});

// community chat: same view as the residents, plus moderation; ISR's fixed texts in German (resident/lang-3.js, column 0)
let COMM = null;
async function startComm() {
  const [{ startCommunity }, { S3 }] = await Promise.all([import("../portal/community.js?v=44"), import("../resident/lang-3.js?v=95")]);
  const t = (s, v) => { let o = (S3[s] || [])[0] || s; if (v) o = o.replace(/\{(\w+)\}/g, (m, k) => k in v ? v[k] : m); return o; };
  const tab = document.querySelector('[data-tab="community"]');
  COMM = startCommunity({ root: $("#community"), tab, me: auth.currentUser, acc: null, admin: true, t, tn: (n, a, b) => t(n === 1 ? a : b, { n }), LOC: "de-DE", LANG: "de" });
  const c = COMM; unsub.push(() => { c.stop(); if (COMM === c) COMM = null; });
  if (tab.getAttribute("aria-selected") === "true") COMM.show();
}

function start() {
  startSignups(unsub, setFirstLogins); // how many have signed in to Mission Control so far, live (admin/signups.js)
  startGuests(unsub); // guest DJ mixes (admin/guests.js)
  startTracks(unsub); // residents' tracks for the daily rotation (admin/tracks.js)
  startWheel(unsub); // prize wheel wins (admin/wheel.js)
  startPush(unsub); // push messages booked in Mission Control (admin/push.js)
  startStats(unsub); // website statistics from Plausible (admin/stats.js)
  startListeners(unsub); // Radio King listeners now and per show (admin/listeners.js)
  startContacts(); // ISR's own contact database instead of MailerLite (admin/contacts.js)
  startResidents(unsub, manageLogin); // all residents: tier, price, start, login and what ISR can do with it (admin/residents.js)
  startTranslateKey(unsub); // Claude API key for the community chat translations (admin/translate.js)
  startPhotos(unsub); // residents' photos from "Your page" (admin/photos.js)
  startLog(unsub); // activity log of Mission Control (admin/activity.js)
  startComm(); // community chat of the residents (portal/community.js)
  // slots
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "slots"), fsM.where("date", ">=", ibizaNow().date), fsM.orderBy("date"), fsM.limit(300)), s => {
    const l = docs(s).sort((a, b) => a.id < b.id ? -1 : 1);
    $("#slotList").innerHTML = l.map(x => `<li><b>${esc(fmtDate(x.date))}</b> · ${esc(hourLabel(x.hour))} · ${x.blocked ? '<span class="pill">gesperrt</span>' + (x.reservedFor ? ` für ${esc(x.reservedFor)}` : "") : esc(x.name)}
      <button class="linkbtn" data-freeslot="${esc(x.id)}">${x.blocked ? "Entsperren" : "Stornieren"}</button></li>`).join("") || '<li class="mute">Noch keine Buchungen.</li>';
  }));
  unsub.push(fsM.onSnapshot(fsM.doc(db, "config", "slots"), d => drawHours(d.exists() ? { ...DEFAULT, ...d.data() } : DEFAULT)));
  // Google Drive archive (scripts/archive_drive.py does the copying)
  unsub.push(fsM.onSnapshot(fsM.doc(db, "config", "drive"), d => {
    const c = d.exists() ? d.data() : {};
    if (c.clientId && !$("#driveCid").value) $("#driveCid").value = c.clientId;
    const on = c.status === "connected";
    $("#driveState").textContent = c.error ? c.error : on ? (c.sheetUrl ? "Verbunden ✓ Neue Mixe werden alle 5 Minuten übertragen." : "Verbunden ✓ Die ersten Mixe kommen in den nächsten Minuten an.") : c.pending ? "Wird verbunden… das dauert bis zu 5 Minuten." : "Noch nicht verbunden.";
    const link = (href, label, cls = "btn ghost") => `<a class="${cls}" href="${href}" target="_blank" rel="noopener">${label}</a>`;
    $("#driveLinks").innerHTML = on ? link(esc(c.sheetUrl) || "https://docs.google.com/spreadsheets/d/1D7x5wbcreTAvV5OQy3Aos4t2BdkjGn4UIW4kqOwKVS8/edit", "Resident-Sheet", "btn")
      + link("https://docs.google.com/spreadsheets/d/1SER3NP1XxMiv-U-8jNdrI9graD_1BOewIuEy2Y64Fw4/edit", "Gast-Sheet", "btn")
      + link(esc(c.folderUrl) || "https://drive.google.com/drive/folders/0B-IaqS7I8imjfjNqVGlGM1lrcnhhTjVBQjFGOEl6WHBQSmRCM0U3QW9jeHRyOS1nSG5mMm8", "RE MP3 File")
      + link("https://drive.google.com/drive/folders/0B-IaqS7I8imjflg2VGtpWnFMNVQzeThhTWpUbkxndWxkdXdZSlZvLVp3RTY2MVk3X2ptMzA", "GS MP3") : "";
    $("#driveSetup").open = !on && !c.pending;
  }));
  // show archive add-on (scripts/mixcloud_archive.py uploads unlisted to Mixcloud)
  unsub.push(fsM.onSnapshot(fsM.doc(db, "config", "mixcloud"), d => {
    const c = d.exists() ? d.data() : {}, on = c.status === "connected";
    $("#mcState").textContent = c.error ? c.error : on ? `Verbunden mit Mixcloud${c.user ? " (" + c.user + ")" : ""} ✓` : "Noch nicht verbunden.";
    $("#mcOpts").classList.toggle("hidden", !on);
    if (on && document.activeElement !== $("#mcFrom")) $("#mcFrom").value = c.from || "";
    if (on && document.activeElement !== $("#mcLaunch")) $("#mcLaunch").value = c.launch || "";
    if (on && document.activeElement !== $("#mcInvite")) $("#mcInvite").value = c.hostInvite || "";
    $("#mcFree").textContent = mcFreeText(c.launch);
    $("#mcSetup").open = !on;
  }));
  // shows
  unsub.push(fsM.onSnapshot(recent("shows"), s => {
    const l = docs(s), nw = l.filter(x => x.status === "new"), done = l.filter(x => x.status !== "new" && !x.imported).slice(0, 30);  // imported: old form shows (scripts/form_import.py), handled in the sheet as before
    badge("#nShows", nw.length);
    $("#showsNew").innerHTML = nw.map(x => `<li><h3>${esc(x.name)} · ${esc(x.title)}${x.late ? ' <span class="pill late">nach Deadline</span>' : ""}${x.audioState === "bad" ? ' <span class="pill late">Datei kaputt</span>' : ""}</h3>
      <div class="mute small">Sendetermin <b>${esc(fmtDate(x.airDate))}${x.airTime ? " · " + esc(x.airTime) + " Uhr" : ""}</b>${x.freq ? " · " + esc(FREQ[x.freq] || "") : ""} · ${esc(x.fileName)}${x.converted ? " (umgewandelt aus " + esc(x.origName || "") + ")" : ""} · ${mb(x.size || 0)} · hochgeladen ${esc(fmtTs(x.t))}</div>
      ${x.caption ? `<div class="pre">${esc(x.caption)}</div>` : ""}${x.notes ? `<p>${esc(x.notes)}</p>` : ""}${x.tracklist ? `<details><summary class="small">Tracklist</summary><div class="pre">${esc(x.tracklist)}</div></details>` : ""}
      <div class="actions"><button class="btn" data-dl="${esc(x.path)}">Herunterladen</button>${x.caption || x.tracklist ? `<button class="btn ghost" data-copy="${esc(x.id)}">${x.caption ? "Caption kopieren" : "Tracklist kopieren"}</button>` : ""}${x.driveLink ? `<a class="btn ghost" href="${esc(x.driveLink)}" target="_blank" rel="noopener">In Drive</a>` : ""}<button class="btn ghost" data-aired="${esc(x.id)}">Programmiert ✓</button><button class="btn bad" data-delshow="${esc(x.id)}">Löschen</button></div></li>`).join("") || '<li class="mute">Keine neuen Shows.</li>';
    $("#showsDone").innerHTML = done.map(x => `<li><b>${esc(x.name)}</b> · ${esc(x.title)} <span class="mute small">· ${esc(fmtDate(x.airDate))}</span>${x.driveLink ? ` <a class="small" href="${esc(x.driveLink)}" target="_blank" rel="noopener">In Drive</a>` : ""}</li>`).join("") || '<li class="mute">Noch nichts.</li>';
    SHOWS = Object.fromEntries(l.map(x => [x.id, x]));
  }));
  // promo
  unsub.push(fsM.onSnapshot(recent("promo"), async s => {
    const l = docs(s), nw = l.filter(x => x.status === "new"), done = l.filter(x => x.status !== "new" && !x.imported).slice(0, 30);  // imported: old form shows (scripts/form_import.py), handled in the sheet as before
    badge("#nPromo", nw.length);
    PROMO = Object.fromEntries(l.map(x => [x.id, x]));
    $("#promoNew").innerHTML = nw.map(x => `<li><h3>${esc(x.name)}${x.showDate ? " · Show am " + esc(fmtDate(x.showDate)) : ""}</h3>
      <div class="mute small">${x.instagram ? esc(x.instagram) + " · " : ""}gesendet ${esc(fmtTs(x.t))} · Instagram-Post: ${x.postAt ? "<b>" + esc(fmtDate(x.postAt.slice(0, 10)) + ", " + x.postAt.slice(11, 16)) + " Uhr Ibiza-Zeit</b> (Wunsch des DJs)" : "3 Tage vorher (Standard)"}</div>
      <div class="pre">${esc(x.caption)}</div><div class="thumbs" data-files="${esc(x.id)}"></div>
      <div class="actions"><button class="btn ghost" data-copytext="${esc(x.id)}">Text kopieren</button><button class="btn ghost" data-posted="${esc(x.id)}">Gepostet ✓</button></div></li>`).join("") || '<li class="mute">Keine neue Promo.</li>';
    $("#promoDone").innerHTML = done.map(x => `<li><b>${esc(x.name)}</b> <span class="mute small">· ${esc(fmtTs(x.t))} · ${(x.files || []).length} Datei(en)</span> <button class="linkbtn" data-delpromo="${esc(x.id)}">Dateien löschen</button></li>`).join("") || '<li class="mute">Noch nichts.</li>';
    for (const box of document.querySelectorAll("[data-files]")) {
      const p = PROMO[box.dataset.files];
      box.innerHTML = (await Promise.all((p.files || []).map(async f => {
        const u = await url(f.path).catch(() => "");
        if (!u) return "";
        return f.type.startsWith("image/") && !/heic/.test(f.type) ? `<a href="${esc(u)}" target="_blank" rel="noopener" download><img src="${esc(u)}" alt="${esc(f.name)}"></a>` : `<a href="${esc(u)}" target="_blank" rel="noopener" download>${esc(f.name)}</a>`;
      }))).join("");
    }
  }));
  // people
  unsub.push(fsM.onSnapshot(fsM.collection(db, "access"), s => {
    // guest DJs have a login too (resident/guest.js), but they are no residents: not in this list
    const all = docs(s); TESTACC = all.find(a => a.test) || null; drawTest();
    const l = all.filter(a => a.role !== "guest" && a.role !== "preview" && !a.test).sort((a, b) => a.name.localeCompare(b.name));
    PEOPLE = l; drawGrid(); setLogins(l); drawPreviews(all);
  }));
  // self sign-ups waiting for ISR (resident/app.js, scripts/access_requests.py)
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "requests"), fsM.where("status", "==", "pending")), s => {
    const l = docs(s).sort((a, b) => (b.t?.seconds || 0) - (a.t?.seconds || 0));
    // Only what Dragan has to decide counts on the tab and is shown openly (Dragan 24.12.2026); everything else the server
    // sorts out by itself (scripts/access_requests.py) and stays folded.
    const TODO = {
      taken: ["Hat schon einen Login unter einer anderen E-Mail. Ob die neue Adresse wirklich diesem DJ gehört, lässt sich nicht belegen.", "Ablehnen. Der DJ bekommt eine kurze Mail und meldet sich auf Instagram. Freischalten würde ein zweites Konto anlegen."],
      "unknown-page": ["Steht nicht als Resident auf der Website, Name oder E-Mail kommt aber bei Patreon, in einem Login oder in einer Buchung vor.", "Ablehnen, außer du kennst den DJ als zahlenden Resident."],
      "no-patron": ["Für diesen Resident gibt es gerade keine aktive Patreon-Mitgliedschaft.", "Ablehnen. Sobald er wieder zahlt, bekommt er automatisch Zugang."],
      "other-email": ["Zahlt auf Patreon, aber unter einer anderen E-Mail.", "Ablehnen, außer du erkennst die Adresse als seine."],
    };
    const STUCK = ["Die automatische Prüfung klappt seit über einem Tag nicht.", "Sag Claude im Projekt Bescheid."];
    const late = x => x.verified && !x.checkedAt && Date.now() - (x.verifiedAt?.toMillis?.() || Date.now()) > 864e5; // the check itself is stuck
    const todo = l.filter(x => x.verified && x.checkedAt && TODO[x.check] || late(x)), rest = l.filter(x => !todo.includes(x));
    badge("#nReqs", todo.length); $("#reqCard").classList.toggle("hidden", !l.length);
    $("#reqTodo").classList.toggle("hidden", !todo.length); $("#reqRest").classList.toggle("hidden", !rest.length);
    $("#reqTodoHead").textContent = `Du musst etwas tun: ${todo.length}`;
    $("#reqRestHead").textContent = "Neue Anmeldungen";
    $("#reqRestN").textContent = "nichts zu tun";
    const head = x => `<b>${esc(x.name)}</b> <span class="mute small">${esc(x.email)}</span>`;
    $("#reqs").innerHTML = todo.map(x => `<li>${head(x)}
      <div class="small">${esc((TODO[x.check] || STUCK)[0])}</div><div class="small"><b>Empfehlung:</b> ${esc((TODO[x.check] || STUCK)[1])}</div><div class="mute small">${esc(fmtTs(x.t))}</div>
      <div class="actions"><button class="btn" data-reqno="${esc(x.id)}">Ablehnen</button><button class="btn ghost" data-reqok="${esc(x.id)}">Trotzdem freischalten</button></div></li>`).join("");
    $("#reqsRest").innerHTML = rest.map(x => `<li>${head(x)}<div class="mute small">${x.verified ? "Wird gerade automatisch geprüft" : "Wartet darauf, dass der DJ seine E-Mail bestätigt"} · ${esc(fmtTs(x.t))}</div></li>`).join("");
  }, () => {}));
  fetch("../residents.json", { cache: "no-store" }).then(r => r.json()).then(d => {
    DJS = d.filter(r => r.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  });
}
let SHOWS = {}, PROMO = {};

// pick a resident while typing (iPhones don't show datalists well); unknown names become new residents
const slugify = s => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const findDj = name => DJS.find(r => r.name.toLowerCase() === name.trim().toLowerCase());
$("#iDj").addEventListener("input", () => {
  const q = $("#iDj").value.trim().toLowerCase();
  const hits = q ? DJS.filter(r => r.name.toLowerCase().includes(q)).slice(0, 8) : [];
  $("#djs").innerHTML = findDj(q) ? "" : hits.map(r => `<button type="button" class="btn ghost" data-pick="${esc(r.name)}">${esc(r.name)}</button>`).join("");
  $("#djHint").textContent = !q ? "" : findDj(q) ? "✓ Resident gefunden." : hits.length ? "Tippe auf den passenden Namen, oder lade unter diesem Namen einen neuen Resident ein." : "Neuer Resident: bekommt eine eigene Seite, sobald er sie im Resident-Bereich unter „Your page“ ausfüllt.";
});
$("#djs").addEventListener("click", e => { const n = e.target.dataset.pick; if (n) { $("#iDj").value = n; $("#iDj").dispatchEvent(new Event("input")); } });

// the site data (residents.json + approved edits) for comparisons
async function siteData() {
  const [list, over] = await Promise.all([fetch("../residents.json", { cache: "no-store" }).then(r => r.json()).catch(() => []), readOverrides()]);
  const m = Object.fromEntries(list.map(r => [r.slug, r]));
  for (const [k, v] of Object.entries(over)) m[k] = { ...(m[k] || {}), ...v };
  return m;
}
const OVER = fsM.doc(db, "public", "residents");
const readOverrides = async () => {
  const over = await fsM.getDoc(OVER).then(d => d.exists() ? JSON.parse(d.data().data || "{}") : {}).catch(() => ({}));
  // pages the residents published themselves win
  await fsM.getDocs(fsM.collection(db, "pages")).then(s => s.forEach(d => { const p = d.data(); over[d.id] = { ...(over[d.id] || {}), name: p.name, bio: p.bio, links: p.links || {}, ...(p.photoUrl ? { photoUrl: p.photoUrl } : {}) }; })).catch(() => {});
  return over;
};

document.addEventListener("change", async e => {
  const sel = e.target.closest("[data-profile]");
  if (!sel) return;
  try { await fsM.updateDoc(fsM.doc(db, "access", sel.dataset.profile), sel.value ? { profile: sel.value, profileBy: "admin" } : { profile: fsM.deleteField(), profileBy: fsM.deleteField() }); }
  catch (err) { alert(niceError(err, true)); }
});
document.addEventListener("click", async e => {
  const t = e.target.closest("button"); if (!t) return;
  const d = t.dataset;
  try {
    if (d.dl) { t.disabled = true; location.href = await url(d.dl); t.disabled = false; }
    if (d.copy) { await navigator.clipboard.writeText(SHOWS[d.copy].caption || SHOWS[d.copy].tracklist); t.textContent = "Kopiert ✓"; }
    if (d.freeslot) { if (!confirm(t.textContent.trim() === "Entsperren" ? "Sperre aufheben? Der Slot ist dann wieder frei buchbar." : "Diese Buchung stornieren? Der Termin verschwindet auch aus dem Google-Kalender, der DJ bekommt keine Mail.")) return; await fsM.deleteDoc(fsM.doc(db, "slots", d.freeslot)); }
    if (d.copytext) { const p = PROMO[d.copytext]; await navigator.clipboard.writeText(p.caption + (p.instagram ? "\n\n" + p.instagram : "")); t.textContent = "Kopiert ✓"; }
    if (d.aired) {
      if (!confirm("Show ist bei Radio King? Die Datei wird dann hier gelöscht.")) return;
      const x = SHOWS[d.aired];
      for (const p of [x.path, x.coverPath]) if (p) await stM.deleteObject(stM.ref(st, p)).catch(err => { if (err.code !== "storage/object-not-found") throw err; });
      await fsM.updateDoc(fsM.doc(db, "shows", d.aired), { status: "done", path: "", doneAt: fsM.serverTimestamp() });
    }
    if (d.delshow) {
      const x = SHOWS[d.delshow];
      if (!confirm(`„${x.name} · ${x.title}“ ganz löschen? Die Datei und der Eintrag verschwinden, es geht nichts an Radio King.`)) return;
      for (const p of [x.path, x.coverPath]) if (p) await stM.deleteObject(stM.ref(st, p)).catch(err => { if (err.code !== "storage/object-not-found") throw err; });
      await fsM.deleteDoc(fsM.doc(db, "shows", d.delshow));
    }
    if (d.posted) await fsM.updateDoc(fsM.doc(db, "promo", d.posted), { status: "done", doneAt: fsM.serverTimestamp() });
    if (d.delpromo) {
      if (!confirm("Die Dateien dieser Promo löschen?")) return;
      const p = PROMO[d.delpromo];
      await Promise.all((p.files || []).map(f => stM.deleteObject(stM.ref(st, f.path)).catch(() => {})));
      await fsM.deleteDoc(fsM.doc(db, "promo", d.delpromo));
    }
    if (d.reqok) {
      t.disabled = true;
      const ref = fsM.doc(db, "requests", d.reqok), x = (await fsM.getDoc(ref)).data();
      const dj = DJS.find(r => r.slug === x.slug) || { name: x.name, slug: x.slug, isNew: true };
      await fsM.setDoc(fsM.doc(db, "access", d.reqok), { slug: dj.slug, name: dj.name, email: x.email, isNew: !!dj.isNew, disabled: false, via: "request", t: fsM.serverTimestamp() });
      await fsM.updateDoc(ref, { status: "approved", doneAt: fsM.serverTimestamp() });
      await queueMail(db, fsM, "welcome", { name: dj.name, link: SITE + "resident/", site: SITE, self: true }, { to: x.email, kind: "welcome" });
    }
    if (d.reqno && confirm("Anmeldung ablehnen? Der DJ bekommt eine kurze Mail, dass er sich bei uns auf Instagram melden soll.")) {
      const ref = fsM.doc(db, "requests", d.reqno), x = (await fsM.getDoc(ref)).data();
      await fsM.updateDoc(ref, { status: "declined", doneAt: fsM.serverTimestamp() });
      await queueMail(db, fsM, "access-declined", { name: x.name, site: SITE }, { to: x.email, kind: "access-declined" });
    }
    if (d.copylink) { await navigator.clipboard.writeText(d.copylink); t.textContent = "Kopiert ✓"; }
    if (d.resend) {
      const a = (await fsM.getDoc(fsM.doc(db, "access", d.resend))).data();
      const inv = a.invite && (await fsM.getDoc(fsM.doc(db, "invites", a.invite)).catch(() => null));
      if (inv && inv.exists()) await sendWelcome(a.email, a.name, a.invite);
      else { if (a.invite) await fsM.updateDoc(fsM.doc(db, "access", d.resend), { invite: fsM.deleteField() }); await authM.sendPasswordResetEmail(auth, a.email); }
      t.textContent = "Gesendet ✓";
    }
    if (d.toggle) {
      const ref = fsM.doc(db, "access", d.toggle), cur = await fsM.getDoc(ref), off = !cur.data().disabled;
      if (off && !confirm(`Zugang von ${cur.data().name} sperren? Seine Tracks fliegen dann aus der Daily Rotation und werden gelöscht.`)) return;
      await fsM.updateDoc(ref, { disabled: off });
      if (off) await endTracks(d.toggle); // residency over: tracks leave the rotation (admin/tracks.js)
    }
  } catch (err) { alert(niceError(err, true)); t.disabled = false; }
});

// welcome email: a document in `mail` is picked up and sent by the "Trigger Email" Firebase extension
const SITE = new URL("../", location.href).href;
const inviteLink = token => `${SITE}resident/?invite=${token}`;
async function sendWelcome(email, name, token) {
  const link = inviteLink(token);
  await queueMail(db, fsM, "welcome", { name, link, site: SITE }, { to: email, kind: "welcome" });
  return link;
}

$("#invOpen").addEventListener("click", () => {
  const on = $("#invForm").classList.toggle("hidden") === false;
  $("#invOpen").setAttribute("aria-expanded", on); if (on) $("#iDj").focus();
});
// invite: create the resident's login with a second Firebase instance (so Dragan stays logged in),
// link it to the resident page, then send the "set your password" email
$("#invForm").addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#iMsg"), btn = $("#iBtn"), email = $("#iEmail").value.trim().toLowerCase(), name = $("#iDj").value.trim();
  const dj = findDj(name) || { name, slug: slugify(name), isNew: true };
  if (!dj.slug) return setMsg(msg, "Bitte einen Namen eintippen.", "err");
  btn.disabled = true; setMsg(msg, "Lädt ein…");
  const tmp = appM.initializeApp(cfg, "invite-" + Date.now()), tAuth = authM.getAuth(tmp);
  try {
    const pw = crypto.getRandomValues(new Uint32Array(4)).join("-") + "Aa!";
    const c = await authM.createUserWithEmailAndPassword(tAuth, email, pw);
    const token = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, "0")).join("");
    const ok = await fsM.setDoc(fsM.doc(db, "invites", token), { uid: c.user.uid, email, name: dj.name, pw, t: fsM.serverTimestamp() }).then(() => true, () => false);
    if (!ok) { // new Firestore rules not published yet: fall back to Firebase's own password email
      await fsM.setDoc(fsM.doc(db, "access", c.user.uid), { slug: dj.slug, name: dj.name, email, isNew: !!dj.isNew, disabled: false, t: fsM.serverTimestamp() });
      await authM.sendPasswordResetEmail(auth, email, { url: new URL("../resident/", location.href).href });
      setMsg(msg, `${dj.name} ist eingeladen (mit der einfachen Firebase-Mail, weil die neuen Firestore-Regeln noch fehlen).`, "ok");
      $("#invForm").reset(); return;
    }
    await fsM.setDoc(fsM.doc(db, "access", c.user.uid), { slug: dj.slug, name: dj.name, email, isNew: !!dj.isNew, disabled: false, invite: token, t: fsM.serverTimestamp() });
    const link = await sendWelcome(email, dj.name, token);
    msg.innerHTML = `<span class="ok">${esc(dj.name)} ist eingeladen ✓ Die Willkommensmail ist unterwegs.</span><br><span class="small mute">Falls sie nicht ankommt, kannst du den Link auch per WhatsApp schicken:</span> <button type="button" class="linkbtn" data-copylink="${esc(link)}">Einladungslink kopieren</button>`;
    msg.className = "msg";
    $("#invForm").reset(); $("#djs").innerHTML = ""; $("#djHint").textContent = "";
  } catch (err) {
    setMsg(msg, err.code === "auth/email-already-in-use" ? "Diese E-Mail hat schon ein Konto. Such den Resident unten in der Liste, dort kannst du unter „Zugang verwalten“ den Passwort-Link erneut senden." : niceError(err, true), "err");
  } finally { await authM.signOut(tAuth).catch(() => {}); await appM.deleteApp(tmp).catch(() => {}); btn.disabled = false; }
});

// "Mit Google Drive verbinden": Google's sign-in popup gives a one-time code, which the archive job swaps for lasting access.
// The Google script is loaded up front, because Safari only opens the popup straight from the tap.
const gsi = new Promise(ok => { const sc = document.createElement("script"); sc.src = "https://accounts.google.com/gsi/client"; sc.async = true; sc.onload = ok; document.head.append(sc); });
$("#driveBtn").addEventListener("click", () => {
  const cid = $("#driveCid").value.trim(), msg = $("#driveMsg");
  if (!/\.apps\.googleusercontent\.com$/.test(cid)) return setMsg(msg, "Bitte zuerst die Client-ID eintragen (endet auf .apps.googleusercontent.com).", "err");
  if (!window.google?.accounts?.oauth2) { gsi.then(() => setMsg(msg, "Bereit, bitte nochmal tippen.")); return setMsg(msg, "Google wird geladen…"); }
  google.accounts.oauth2.initCodeClient({
    client_id: cid, scope: "https://www.googleapis.com/auth/drive", ux_mode: "popup",
    callback: async r => {
      if (!r.code) return setMsg(msg, "Google hat keine Freigabe gegeben. Bitte nochmal versuchen.", "err");
      try {
        await fsM.setDoc(fsM.doc(db, "config", "driveConnect"), { code: r.code, t: fsM.serverTimestamp() });
        await fsM.setDoc(fsM.doc(db, "config", "drive"), { clientId: cid, pending: true, error: "" }, { merge: true });
        setMsg(msg, "Freigabe erhalten ✓ In spätestens 5 Minuten kommen die ersten Mixe in deinem Drive an.", "ok");
      } catch (err) { setMsg(msg, niceError(err, true), "err"); }
    },
    error_callback: e => setMsg(msg, e?.type === "popup_closed" ? "Fenster geschlossen, nichts passiert." : "Das Google-Fenster ging nicht auf. Bitte Pop-ups erlauben und nochmal tippen.", "err")
  }).requestCode();
  fsM.setDoc(fsM.doc(db, "config", "drive"), { clientId: cid }, { merge: true }).catch(() => {});
});

// free month of the show archive: launch date + 1 month, last day included (same as scripts/mixcloud_archive.py free_until)
function mcFreeText(launch) {
  if (!launch) return "Gratis-Monat: Uploads laufen schon, der Monat beginnt, sobald hier ein Launch-Datum steht.";
  const [y, m, d] = launch.split("-").map(Number), days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const end = new Date(Date.UTC(y, m, Math.min(d, days)) - 864e5), endIso = end.toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  return (today > endIso ? "Gratis-Monat vorbei seit " : "Gratis-Monat läuft bis einschließlich ") + fmtDate(endIso) + ".";
}
$("#mcSave").addEventListener("click", async () => {
  const from = $("#mcFrom").value, launch = $("#mcLaunch").value, hostInvite = $("#mcInvite").value.trim(), msg = $("#mcMsg");
  if (hostInvite && !/^https:\/\/[\w.-]*mixcloud[\w.-]*\//.test(hostInvite)) return setMsg(msg, "Bitte den Einladungslink von Mixcloud einfügen (https://www.mixcloud.com/…).", "err");
  try { await fsM.setDoc(fsM.doc(db, "config", "mixcloud"), { from, launch, hostInvite }, { merge: true }); setMsg(msg, "Gespeichert ✓", "ok"); }
  catch (err) { setMsg(msg, niceError(err, true), "err"); }
});
$("#mcClear").addEventListener("click", async () => {
  $("#mcFrom").value = "";
  try { await fsM.setDoc(fsM.doc(db, "config", "mixcloud"), { from: "" }, { merge: true }); setMsg($("#mcMsg"), "Datum geleert ✓ Alle Shows seit Start der Website zählen.", "ok"); }
  catch (err) { setMsg($("#mcMsg"), niceError(err, true), "err"); }
});
