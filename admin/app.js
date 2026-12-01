// Admin page for Dragan: new shows, promo material, profile approvals, resident invitations.
import { cfg, auth, db, st, appM, authM, fsM, stM, $, esc, mb, fbPhoto, setMsg, niceError } from "../portal/fb.js";
import { welcomeMail } from "../portal/welcome-mail.js";
import { recapMail } from "../portal/recap-mail.js";
import { setWords, chatItems, igItems, setItems, highlights, stats, slugify as slugOf, fmtDay, fmtHM, RECAP_DAYS } from "../portal/sets.js";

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
$("#signup").addEventListener("click", async () => {
  const email = $("#lEmail").value.trim(), pw = $("#lPass").value;
  if (!email || pw.length < 6) return setMsg($("#lMsg"), "Oben E-Mail und ein Passwort (mind. 6 Zeichen) eintragen, dann nochmal tippen.", "err");
  try { const c = await authM.createUserWithEmailAndPassword(auth, email, pw); await authM.sendEmailVerification(c.user); }
  catch (err) { setMsg($("#lMsg"), niceError(err, true), "err"); }
});
$("#reset").addEventListener("click", async () => {
  const email = $("#lEmail").value.trim();
  if (!email) return setMsg($("#lMsg"), "Oben die E-Mail eintragen, dann nochmal tippen.", "err");
  try { await authM.sendPasswordResetEmail(auth, email); setMsg($("#lMsg"), "Link ist unterwegs, bitte Postfach prüfen.", "ok"); }
  catch (err) { setMsg($("#lMsg"), niceError(err, true), "err"); }
});
$("#logout").addEventListener("click", () => authM.signOut(auth));

authM.onAuthStateChanged(auth, async u => {
  if (u && u.isAnonymous) u = null; // the live chat signs visitors in anonymously on the same site; that is not a login here
  unsub.forEach(f => f()); unsub = [];
  $("#logout").classList.toggle("hidden", !u); $("#who").textContent = u ? u.email : "";
  if (!u) return show("login");
  show("loading");
  await u.reload().catch(() => {}); await u.getIdToken(true).catch(() => {});
  if (!u.emailVerified) {
    $("#noadminText").innerHTML = `<p>Wir haben dir eine E-Mail an <b>${esc(u.email)}</b> geschickt. Bitte den Link darin antippen und danach diese Seite neu laden.</p><div class="actions"><button class="btn" onclick="location.reload()">Neu laden</button><button class="btn ghost" id="again">Mail nochmal senden</button></div>`;
    $("#again").onclick = () => authM.sendEmailVerification(u).then(() => alert("Gesendet."));
    return show("noadmin");
  }
  const ok = await fsM.getDoc(fsM.doc(db, "admins", u.email.toLowerCase())).then(d => d.exists()).catch(() => false);
  if (!ok) {
    $("#noadminText").innerHTML = `<p>Dein Konto ist da, aber noch nicht als Admin eingetragen. Einmalig in der Firebase-Konsole:</p>
      <ol><li><b>Firestore Database</b> öffnen, <b>Sammlung starten</b></li><li>Sammlungs-ID: <b>admins</b></li><li>Dokument-ID: <b>${esc(u.email.toLowerCase())}</b></li><li>Feld: <b>name</b>, Wert: dein Name, <b>Speichern</b></li></ol>
      <div class="actions"><button class="btn" onclick="location.reload()">Neu laden</button></div>`;
    return show("noadmin");
  }
  show("portal"); start();
});

document.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => {
  document.querySelectorAll("[data-tab]").forEach(x => x.setAttribute("aria-selected", x === b));
  document.querySelectorAll("[data-panel]").forEach(p => p.classList.toggle("hidden", p.dataset.panel !== b.dataset.tab));
}));
const badge = (id, n) => { $(id).hidden = !n; $(id).textContent = n; };
const docs = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
const recent = c => fsM.query(fsM.collection(db, c), fsM.orderBy("t", "desc"), fsM.limit(150));

function start() {
  // shows
  unsub.push(fsM.onSnapshot(recent("shows"), s => {
    const l = docs(s), nw = l.filter(x => x.status === "new"), done = l.filter(x => x.status !== "new").slice(0, 30);
    badge("#nShows", nw.length);
    $("#showsNew").innerHTML = nw.map(x => `<li><h3>${esc(x.name)} · ${esc(x.title)}</h3>
      <div class="mute small">Sendetermin <b>${esc(fmtDate(x.airDate))}</b> · ${esc(FREQ[x.freq] || "")} · ${esc(x.fileName)} · ${mb(x.size || 0)} · hochgeladen ${esc(fmtTs(x.t))}</div>
      ${x.notes ? `<p>${esc(x.notes)}</p>` : ""}${x.tracklist ? `<details><summary class="small">Tracklist</summary><div class="pre">${esc(x.tracklist)}</div></details>` : ""}
      <div class="actions"><button class="btn" data-dl="${esc(x.path)}">Herunterladen</button>${x.tracklist ? `<button class="btn ghost" data-copy="${esc(x.id)}">Tracklist kopieren</button>` : ""}<button class="btn ghost" data-aired="${esc(x.id)}">Eingespielt ✓</button></div></li>`).join("") || '<li class="mute">Keine neuen Shows.</li>';
    $("#showsDone").innerHTML = done.map(x => `<li><b>${esc(x.name)}</b> · ${esc(x.title)} <span class="mute small">· ${esc(fmtDate(x.airDate))}</span></li>`).join("") || '<li class="mute">Noch nichts.</li>';
    SHOWS = Object.fromEntries(l.map(x => [x.id, x]));
  }));
  // promo
  unsub.push(fsM.onSnapshot(recent("promo"), async s => {
    const l = docs(s), nw = l.filter(x => x.status === "new"), done = l.filter(x => x.status !== "new").slice(0, 30);
    badge("#nPromo", nw.length);
    PROMO = Object.fromEntries(l.map(x => [x.id, x]));
    $("#promoNew").innerHTML = nw.map(x => `<li><h3>${esc(x.name)}${x.showDate ? " · Show am " + esc(fmtDate(x.showDate)) : ""}</h3>
      <div class="mute small">${x.instagram ? esc(x.instagram) + " · " : ""}gesendet ${esc(fmtTs(x.t))}</div>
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
  // profile edits
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "edits"), fsM.where("status", "==", "pending")), async s => {
    const l = docs(s);
    badge("#nEdits", l.length);
    EDITS = Object.fromEntries(l.map(x => [x.id, x]));
    const site = await siteData();
    $("#editList").innerHTML = l.map(x => {
      const cur = site[x.slug] || {}, links = Object.entries(x.links || {}).filter(([, v]) => v);
      const curPh = fbPhoto(cur.photoUrl) || (cur.photo ? "../" + cur.photo : "");
      return `<li><h3>${esc(x.name)}</h3><div class="mute small">eingereicht ${esc(fmtTs(x.t))}</div>
      <div class="cmp"><div><b class="small">Jetzt</b>${curPh ? `<img class="photo" src="${esc(curPh)}" alt="">` : ""}<div class="pre">${esc(cur.bio || "(keine Bio)")}</div></div>
      <div><b class="small">Neu</b>${x.photoUrl ? `<img class="photo" src="${esc(fbPhoto(x.photoUrl))}" alt="">` : ""}<div class="pre">${esc(x.bio || "(keine Bio)")}</div>
      ${links.length ? `<p class="small">${links.map(([k, v]) => `${esc(k)}: <a href="${esc(v)}" target="_blank" rel="noopener">${esc(v)}</a>`).join("<br>")}</p>` : ""}</div></div>
      <div class="actions"><button class="btn" data-approve="${esc(x.id)}">Freigeben</button><button class="btn bad" data-reject="${esc(x.id)}">Ablehnen</button></div></li>`;
    }).join("") || '<li class="mute">Nichts zu prüfen.</li>';
  }));
  // people
  unsub.push(fsM.onSnapshot(fsM.collection(db, "access"), s => {
    const l = docs(s).sort((a, b) => a.name.localeCompare(b.name));
    $("#people").innerHTML = l.map(x => `<li><b>${esc(x.name)}</b> <span class="mute small">${esc(x.email)}</span>${x.disabled ? ' <span class="pill">gesperrt</span>' : ""}
      <div class="actions"><button class="btn ghost" data-resend="${esc(x.id)}">${x.invite ? "Willkommensmail erneut senden" : "Passwort-Link senden"}</button>${x.invite ? `<button class="btn ghost" data-copylink="${esc(inviteLink(x.invite))}">Link kopieren</button>` : ""}<button class="btn ${x.disabled ? "ghost" : "bad"}" data-toggle="${esc(x.id)}">${x.disabled ? "Wieder freischalten" : "Zugang sperren"}</button></div></li>`).join("") || '<li class="mute">Noch niemand eingeladen.</li>';
  }));
  fetch("../residents.json", { cache: "no-store" }).then(r => r.json()).then(d => {
    DJS = d.filter(r => r.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  });
  startGuests();
}
let SHOWS = {}, PROMO = {}, EDITS = {};

// pick a resident while typing (iPhones don't show datalists well); unknown names become new residents
const slugify = s => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const findDj = name => DJS.find(r => r.name.toLowerCase() === name.trim().toLowerCase());
$("#iDj").addEventListener("input", () => {
  const q = $("#iDj").value.trim().toLowerCase();
  const hits = q ? DJS.filter(r => r.name.toLowerCase().includes(q)).slice(0, 8) : [];
  $("#djs").innerHTML = findDj(q) ? "" : hits.map(r => `<button type="button" class="btn ghost" data-pick="${esc(r.name)}">${esc(r.name)}</button>`).join("");
  $("#djHint").textContent = !q ? "" : findDj(q) ? "✓ Resident gefunden." : hits.length ? "Tippe auf den passenden Namen, oder lade unter diesem Namen einen neuen Resident ein." : "Neuer Resident: bekommt eine eigene Seite, sobald du sein Profil freigibst.";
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
const readOverrides = () => fsM.getDoc(OVER).then(d => d.exists() ? JSON.parse(d.data().data || "{}") : {}).catch(() => ({}));

document.addEventListener("click", async e => {
  const t = e.target.closest("button"); if (!t) return;
  const d = t.dataset;
  try {
    if (d.dl) { t.disabled = true; location.href = await url(d.dl); t.disabled = false; }
    if (d.copy) { await navigator.clipboard.writeText(SHOWS[d.copy].tracklist); t.textContent = "Kopiert ✓"; }
    if (d.copytext) { const p = PROMO[d.copytext]; await navigator.clipboard.writeText(p.caption + (p.instagram ? "\n\n" + p.instagram : "")); t.textContent = "Kopiert ✓"; }
    if (d.aired) {
      if (!confirm("Show ist bei Radio King? Die Datei wird dann hier gelöscht.")) return;
      const x = SHOWS[d.aired];
      if (x.path) await stM.deleteObject(stM.ref(st, x.path)).catch(err => { if (err.code !== "storage/object-not-found") throw err; });
      await fsM.updateDoc(fsM.doc(db, "shows", d.aired), { status: "done", path: "", doneAt: fsM.serverTimestamp() });
    }
    if (d.posted) await fsM.updateDoc(fsM.doc(db, "promo", d.posted), { status: "done", doneAt: fsM.serverTimestamp() });
    if (d.delpromo) {
      if (!confirm("Die Dateien dieser Promo löschen?")) return;
      const p = PROMO[d.delpromo];
      await Promise.all((p.files || []).map(f => stM.deleteObject(stM.ref(st, f.path)).catch(() => {})));
      await fsM.deleteDoc(fsM.doc(db, "promo", d.delpromo));
    }
    if (d.approve) {
      const x = EDITS[d.approve]; t.disabled = true;
      await fsM.runTransaction(db, async tr => {
        const cur = await tr.get(OVER), all = cur.exists() ? JSON.parse(cur.data().data || "{}") : {};
        const prev = all[x.slug] || {};
        all[x.slug] = { name: x.name, bio: x.bio, links: x.links || {}, photoUrl: x.photoUrl || prev.photoUrl || "", t: Date.now() };
        if (!all[x.slug].photoUrl) delete all[x.slug].photoUrl;
        tr.set(OVER, { data: JSON.stringify(all), t: fsM.serverTimestamp() });
        tr.update(fsM.doc(db, "edits", d.approve), { status: "approved", doneAt: fsM.serverTimestamp() });
      });
    }
    if (d.reject) { if (confirm("Änderung ablehnen?")) await fsM.updateDoc(fsM.doc(db, "edits", d.reject), { status: "rejected", doneAt: fsM.serverTimestamp() }); }
    if (d.copylink) { await navigator.clipboard.writeText(d.copylink); t.textContent = "Kopiert ✓"; }
    if (d.resend) {
      const a = (await fsM.getDoc(fsM.doc(db, "access", d.resend))).data();
      const inv = a.invite && (await fsM.getDoc(fsM.doc(db, "invites", a.invite)).catch(() => null));
      if (inv && inv.exists()) await sendWelcome(a.email, a.name, a.invite);
      else { if (a.invite) await fsM.updateDoc(fsM.doc(db, "access", d.resend), { invite: fsM.deleteField() }); await authM.sendPasswordResetEmail(auth, a.email); }
      t.textContent = "Gesendet ✓";
    }
    if (d.toggle) { const ref = fsM.doc(db, "access", d.toggle), cur = await fsM.getDoc(ref); await fsM.updateDoc(ref, { disabled: !cur.data().disabled }); }
  } catch (err) { alert(niceError(err, true)); t.disabled = false; }
});

// welcome email: a document in `mail` is picked up and sent by the "Trigger Email" Firebase extension
const SITE = new URL("../", location.href).href;
const inviteLink = token => `${SITE}resident/?invite=${token}`;
async function sendWelcome(email, name, token) {
  const link = inviteLink(token);
  await fsM.addDoc(fsM.collection(db, "mail"), { to: email, message: welcomeMail({ name, link, site: SITE }), kind: "welcome", t: fsM.serverTimestamp() });
  return link;
}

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
    setMsg(msg, err.code === "auth/email-already-in-use" ? "Diese E-Mail hat schon ein Konto. Unten bei „Residents mit Zugang“ kannst du den Passwort-Link erneut senden." : niceError(err, true), "err");
  } finally { await authM.signOut(tAuth).catch(() => {}); await appM.deleteApp(tmp).catch(() => {}); btn.disabled = false; }
});

// ---------- Guests: recap emails after a guest set, upcoming guests' emails, "become a resident" requests ----------
const recapLink = id => `${SITE}recap/?set=${encodeURIComponent(id)}`;
const getJSON = u => fetch(u, { cache: "no-store" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
let GUESTS = {}, RECAPS = {}, REQS = {}, GSETS = [], ARCHIVE = null, GLOADED = false;
function startGuests() {
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "requests"), fsM.orderBy("t", "desc"), fsM.limit(100)), s => {
    const l = docs(s); REQS = Object.fromEntries(l.map(x => [x.id, x]));
    badge("#nGuests", l.filter(x => x.status === "new").length);
    $("#reqList").innerHTML = l.map(x => `<li><h3>${esc(x.name)} ${x.status === "new" ? '<span class="pill new">neu</span>' : '<span class="pill done">erledigt</span>'}</h3>
      <div class="mute small"><a href="mailto:${esc(x.email)}">${esc(x.email)}</a>${x.instagram ? " · " + esc(x.instagram) : ""} · ${esc(fmtTs(x.t))}${x.set ? ` · <a href="${esc(recapLink(x.set))}" target="_blank" rel="noopener">Recap ansehen</a>` : ""}</div>
      ${x.msg ? `<div class="pre">${esc(x.msg)}</div>` : ""}
      <div class="actions"><button class="btn" data-reqinvite="${esc(x.id)}">Als Resident einladen</button>${x.status === "new" ? `<button class="btn ghost" data-reqdone="${esc(x.id)}">Erledigt ✓</button>` : ""}<button class="btn bad" data-reqdel="${esc(x.id)}">Löschen</button></div></li>`).join("") || '<li class="mute">Noch keine Anfragen.</li>';
  }, () => { $("#reqList").innerHTML = '<li class="mute">Anfragen brauchen die neuen Firestore-Regeln (firestore.rules neu einfügen und veröffentlichen).</li>'; }));
  unsub.push(fsM.onSnapshot(fsM.collection(db, "guests"), s => { GUESTS = Object.fromEntries(docs(s).map(x => [x.id, x])); drawGuests(); }, () => {}));
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "recaps"), fsM.orderBy("t", "desc"), fsM.limit(300)), s => { RECAPS = Object.fromEntries(docs(s).map(x => [x.id, x])); drawGuests(); }, () => {}));
  loadGuestSets();
  $("#autoNote").textContent = "Hat ein Guest eine E-Mail, geht sein Recap automatisch raus, sobald der automatische Versand eingerichtet ist (Anleitung: GUEST-RECAP.md). Du kannst ihn jederzeit auch selbst senden oder den Link kopieren.";
}

// guest sets = sets in the live chat database whose DJ is not an active resident
async function loadGuestSets() {
  try {
    const DB = cfg.databaseURL.replace(/\/$/, "");
    const [sets, list, over, mod, archive, sched] = await Promise.all([getJSON(`${DB}/sets.json`), getJSON("../residents.json").catch(() => []), readOverrides(),
      getJSON("../moderation.json").catch(() => ({})), getJSON("../instagram-archive.json").catch(() => []), getJSON("../schedule.json").catch(() => ({ slots: [] }))]);
    setWords(mod.words); ARCHIVE = igItems(archive); SCHED = sched;
    const res = new Set([...list.filter(r => r.active !== false).map(r => r.slug), ...Object.keys(over)]);
    const since = Date.now() - RECAP_DAYS * 86400000;
    GSETS = Object.entries(sets || {}).map(([id, v]) => ({ id, ...v })).filter(x => typeof x.start === "number" && x.start > since && x.start < Date.now() && !res.has(x.slug)).sort((a, b) => b.start - a.start);
    await Promise.all(GSETS.map(async x => {
      const chat = await getJSON(`${DB}/chat/${x.id}.json`).catch(() => null);
      x.items = setItems(x, chatItems(chat), ARCHIVE); x.stats = stats(x.items);
    }));
    GLOADED = true;
  } catch (e) { GSETS = []; $("#guestSets").innerHTML = `<li class="mute">Die Guest-Sets konnten nicht geladen werden (${esc(e.message || e)}).</li>`; return; }
  drawGuests();
}
let SCHED = { slots: [] };
function drawGuests() {
  // upcoming guest slots from the weekly schedule, one row per guest
  const seen = new Set(), next = (SCHED.slots || []).filter(x => /guest/i.test(x.type || "") && new Date(x.end) > Date.now())
    .filter(x => { const k = slugOf(x.name); if (!k || seen.has(k)) return false; seen.add(k); return true; });
  $("#guestNext").innerHTML = next.map(x => { const k = slugOf(x.name), g = GUESTS[k] || {};
    return `<li><h3>${esc(x.name)}</h3><div class="mute small">${esc(fmtDay(+new Date(x.start)))} · ${esc(fmtHM(+new Date(x.start)))}</div>
      <div class="actions" style="align-items:center"><input type="email" placeholder="E-Mail des Guests" value="${esc(g.email || "")}" data-gemail="${esc(k)}" style="flex:1;min-width:200px"><button class="btn ghost" data-saveguest="${esc(k)}" data-gname="${esc(x.name)}">${g.email ? "Ändern" : "Speichern"}</button></div></li>`; }).join("")
    || '<li class="mute">Diese Woche stehen keine Guests im Sendeplan.</li>';
  if (!GLOADED) return;
  $("#guestSets").innerHTML = GSETS.map(x => { const g = GUESTS[x.slug] || {}, r = RECAPS[x.id], st = x.stats || { total: 0, people: 0, ig: 0 };
    const sent = r && r.to ? `<span class="pill done">Recap gesendet${r.auto ? " (automatisch)" : ""}</span>` : "";
    return `<li><h3>${esc(x.name)} ${sent}</h3>
      <div class="mute small">${esc(fmtDay(x.start))} · ${esc(fmtHM(x.start))} · <b>${st.total}</b> Reaktionen von ${st.people} Hörern (${st.ig} auf Instagram)${r && r.to ? ` · an ${esc(r.to)} am ${esc(fmtTs(r.t))}` : ""}</div>
      <div class="actions" style="align-items:center"><input type="email" placeholder="E-Mail des Guests" value="${esc(g.email || (r && r.to) || "")}" data-semail="${esc(x.id)}" style="flex:1;min-width:200px"><button class="btn" data-sendrecap="${esc(x.id)}">${r && r.to ? "Nochmal senden" : "Recap-Mail senden"}</button></div>
      <div class="actions" style="margin-top:8px"><a class="btn ghost" href="${esc(recapLink(x.id))}" target="_blank" rel="noopener">Recap ansehen</a><button class="btn ghost" data-copylink="${esc(recapLink(x.id))}">Link kopieren</button></div></li>`; }).join("")
    || '<li class="mute">In den letzten 30 Tagen gab es keine Guest-Sets mit Chat. Ein Set erscheint hier, sobald während der Show jemand die Website geöffnet hatte.</li>';
}

document.addEventListener("click", async e => {
  const t = e.target.closest("button"); if (!t) return;
  const d = t.dataset;
  try {
    if (d.saveguest) {
      const email = document.querySelector(`[data-gemail="${CSS.escape(d.saveguest)}"]`).value.trim().toLowerCase();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return alert("Bitte die E-Mail prüfen.");
      if (email) await fsM.setDoc(fsM.doc(db, "guests", d.saveguest), { name: d.gname, email, t: fsM.serverTimestamp() });
      else await fsM.deleteDoc(fsM.doc(db, "guests", d.saveguest));
      t.textContent = "Gespeichert ✓";
    }
    if (d.sendrecap) {
      const x = GSETS.find(s => s.id === d.sendrecap), email = document.querySelector(`[data-semail="${CSS.escape(d.sendrecap)}"]`).value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return alert("Bitte oben die E-Mail des Guests eintragen.");
      if (RECAPS[x.id] && !confirm(`Der Recap ging schon an ${RECAPS[x.id].to}. Nochmal senden?`)) return;
      t.disabled = true;
      const message = recapMail({ name: x.name, when: fmtDay(x.start), stats: x.stats, top: highlights(x.items, 3), link: recapLink(x.id), site: SITE, days: RECAP_DAYS });
      await fsM.addDoc(fsM.collection(db, "mail"), { to: email, message, kind: "recap", t: fsM.serverTimestamp() });
      await fsM.setDoc(fsM.doc(db, "recaps", x.id), { to: email, slug: x.slug, name: x.name, total: x.stats.total, auto: false, t: fsM.serverTimestamp() });
      if (!GUESTS[x.slug]) await fsM.setDoc(fsM.doc(db, "guests", x.slug), { name: x.name, email, t: fsM.serverTimestamp() });
      t.textContent = "Gesendet ✓";
    }
    if (d.reqdone) await fsM.updateDoc(fsM.doc(db, "requests", d.reqdone), { status: "done" });
    if (d.reqdel && confirm("Anfrage löschen?")) await fsM.deleteDoc(fsM.doc(db, "requests", d.reqdel));
    if (d.reqinvite) {
      const x = REQS[d.reqinvite];
      document.querySelector('[data-tab="people"]').click();
      $("#iDj").value = x.name; $("#iEmail").value = x.email; $("#iDj").dispatchEvent(new Event("input"));
      if (x.status === "new") await fsM.updateDoc(fsM.doc(db, "requests", d.reqinvite), { status: "done" });
      $("#invForm").scrollIntoView({ behavior: "smooth" });
    }
  } catch (err) { alert(niceError(err, true)); t.disabled = false; }
});
