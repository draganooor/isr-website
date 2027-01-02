// Resident area: log in, book slots, upload shows with caption and promo photo, edit the resident page (published straight away).
import { auth, db, st, authM, fsM, stM, $, esc, mb, safeName, fbPhoto, setMsg as setMsg0, upload, shrink, residents, niceError as niceError0, typeOf } from "../portal/fb.js";
import { toJpeg, pickPhoto } from "../portal/photojpeg.js?v=1";
import { t, tn, LANG, LANGS, LOC, PAYPAL_LOCALE, translatePage, languageMenu, useLang, langOptions, LANG_IN_URL } from "./i18n.js?v=97";
import { shareButton, openShare } from "./share.js?v=1";
import { markNew, markSoon, clearNew } from "./new-tabs.js?v=2";
import { mp3Scan, present, damaged, DAMAGED } from "../portal/mp3scan.js?v=1";
import "../portal/ios-note.js?v=1"; // iPhone app: "not available here" notes instead of what Apple does not let us sell there
import { ruleHit as pageRuleHit } from "../portal/rules.js?v=1";
import { MAX_PHOTOS, photoId, photoStatus, loadQuality, loadPicks, pagePhotos } from "../portal/photos.js?v=1";
import { startActivity, stopActivity, logActivity, logOpened, seedActivity } from "../portal/activity.js?v=2";
import { DEFAULT, pad, slotId, hourLabel, ibizaNow, addDays, mondayOf, firstBookable, weekday, isPast, hoursFor, tierMax, tierNotice, tierAhead, calendarLinks, planFor, perWeek } from "../portal/slots.js?v=9";

// language from the browser (resident/i18n.js): fixed texts of the page, plus the menu to change it
translatePage();
// the language menu at the top: a logged-in DJ's pick is kept on their login too (access/{uid}.lang, Dragan 19.12.2026)
// Changing it later (Dragan 19.12.2026): asked whether for good (saved on the login) or only for this session (until the tab
// is closed; sessionStorage, then the saved language comes back). The test login saves like everyone else.
const SESSION_LANG = "isr-lang-session";
languageMenu($("#logout"), null, (code, how) => {
  if (!me || !acc) return 0;
  if (how === "session") { try { sessionStorage.setItem(SESSION_LANG, code); } catch (e) {} return 0; }
  try { sessionStorage.removeItem(SESSION_LANG); } catch (e) {}
  return saveLang(me.uid, code);
}, code => me && acc && LANGS[acc.lang] && code !== acc.lang ? askLangChange(code) : "perm");
// the question: permanently / only this session / cancel (resolves to "perm", "session" or null)
function askLangChange(code) {
  return new Promise(done => {
    const box = document.createElement("div");
    box.className = "cpop"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true");
    box.innerHTML = `<div class="card"><h3 style="margin:0 0 10px">${esc(t("Change language"))}</h3>
      <p style="margin:0 0 14px">${esc(t("Do you want to switch to {language} permanently or only for this session?", { language: LANGS[code] || code }))}</p>
      <div class="actions" style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" class="btn" data-how="perm">${esc(t("Permanently"))}</button>
      <button type="button" class="btn ghost" data-how="session">${esc(t("Only this session"))}</button>
      <button type="button" class="btn ghost" data-how="">${esc(LANG === "en" ? "Cancel" : t("Cancel the language change"))}</button></div></div>`;
    box.addEventListener("click", e => {
      const b = e.target.closest("[data-how]");
      if (e.target !== box && !b) return;
      box.remove(); done(b && b.dataset.how ? b.dataset.how : null);
    });
    document.body.appendChild(box);
  });
}
const setMsg = (el, s, k) => setMsg0(el, t(s), k);
const niceError = e => { const s = niceError0(e), w = "Something went wrong:"; return s.startsWith(w) ? t(w) + s.slice(w.length) : t(s); };
const show = id => ["loading", "welcome", "login", "signup", "nolink", "langChoice", "djChoice", "portal", "previewEnd"].forEach(x => $("#" + x).classList.toggle("hidden", x !== id));
let me = null, acc = null, unsub = [], COMM = null, GUEST = false, guestMod = null, PREVIEW = false, PEEK = false;
let LOGIN_HOW = ""; // activity log: how the login that is starting now came about (password, new password, …)
const FREQ = { weekly: "weekly", biweekly: "every two weeks", monthly: "monthly", once: "one-off" };
// "form": sent with ISR's old Google Form before Mission Control, brought in by scripts/form_import.py (19.12.2026)
const STATUS = { new: ["Received", "new"], done: ["In the schedule", "done"], form: ["Received", "new"] };
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = s => s ? new Date(s + "T12:00:00").toLocaleDateString(LOC, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "";

// login
$("#loginForm").addEventListener("submit", async e => {
  e.preventDefault(); setMsg($("#lMsg"), "");
  LOGIN_HOW = "Angemeldet (E-Mail und Passwort)";
  try { await authM.signInWithEmailAndPassword(auth, $("#lEmail").value.trim(), $("#lPass").value); window.plausible?.("Resident login"); }
  catch (err) { LOGIN_HOW = ""; setMsg($("#lMsg"), niceError(err), "err"); }
});
// password links come from ISR's own address: pwreq/{id} is picked up by the calendar sync (scripts/password_links.py)
const askPasswordLink = email => fsM.addDoc(fsM.collection(db, "pwreq"), { email: email.trim().toLowerCase(), t: fsM.serverTimestamp() });
$("#reset").addEventListener("click", async () => {
  const email = $("#lEmail").value.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setMsg($("#lMsg"), "Type your email above first, then tap the link again.", "err"); $("#lEmail").focus(); return; }
  try { await askPasswordLink(email); setMsg($("#lMsg"), "If this email has a login, a link to set your password arrives within a few minutes (check spam too). No email after 10 minutes? Tap \"Create your login\" below.", "ok"); }
  catch (err) { setMsg($("#lMsg"), niceError(err), "err"); }
});
$("#toSignup").addEventListener("click", () => openSignup());
$("#uBack").addEventListener("click", () => me ? authM.signOut(auth) : show("login"));

// self sign-up: the DJ creates a login with any email, picks their resident page and confirms the email.
// requests/{uid} then waits for the calendar sync (scripts/access_requests.py): it links the page by itself when the
// email is the one of that resident's Patreon membership, otherwise ISR confirms it with one tap on the admin page.
let DJS = null, pick = null;
async function openSignup() {
  $("#uCreds").classList.toggle("hidden", !!me);
  $("#uBack").textContent = t(me ? "Log out" : "Back to log in");
  $("#uBtn").textContent = t(me ? "Send my request" : "Create my login");
  if (!me && $("#lEmail").value) $("#uEmail").value = $("#lEmail").value.trim();
  show("signup"); $("#uDj").focus();
  if (!DJS) DJS = await fetch("../residents.json", { cache: "no-store" }).then(r => r.json()).then(l => l.filter(r => r.active !== false).sort((a, b) => a.name.localeCompare(b.name))).catch(() => []);
}
const norm = s => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const slugify = s => norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
$("#uDj").addEventListener("input", () => {
  const q = norm($("#uDj").value);
  pick = (DJS || []).find(r => norm(r.name) === q) || null;
  const hits = q && !pick ? (DJS || []).filter(r => norm(r.name).includes(q)).slice(0, 8) : [];
  $("#uDjs").innerHTML = hits.map(r => `<button type="button" class="btn ghost" data-pick="${esc(r.slug)}">${esc(r.name)}</button>`).join("");
  $("#uHint").textContent = t(!q ? "" : pick ? "✓ That's your page." : hits.length ? "Tap your name." : "We can't find this name on our website. Send it anyway and ISR will check it.");
});
$("#uDjs").addEventListener("click", e => {
  const r = (DJS || []).find(x => x.slug === e.target.dataset.pick);
  if (r) { $("#uDj").value = r.name; $("#uDj").dispatchEvent(new Event("input")); }
});
$("#signupForm").addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#uMsg"), btn = $("#uBtn"), name = $("#uDj").value.trim();
  if (!name) return setMsg(msg, "Please type your DJ name.", "err");
  let u = me;
  if (!u) {
    const email = $("#uEmail").value.trim().toLowerCase(), p = $("#uPass").value;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setMsg(msg, "Please type your email.", "err");
    if (p.length < 8) return setMsg(msg, "Please use at least 8 characters for the password.", "err");
    if (p !== $("#uPass2").value) return setMsg(msg, "The two passwords don't match.", "err");
    btn.disabled = true; setMsg(msg, "Creating your login…");
    activating = true; // stay on this screen until the request is saved
    try { u = (await authM.createUserWithEmailAndPassword(auth, email, p)).user; }
    catch (err) {
      activating = false; btn.disabled = false;
      if (err.code === "auth/email-already-in-use") { await askPasswordLink(email).catch(() => {}); return setMsg(msg, "This email already has a login. We're sending you a link to set your password, it arrives within a few minutes (check spam too).", "ok"); }
      return setMsg(msg, niceError(err), "err");
    }
  }
  btn.disabled = true; setMsg(msg, "Sending…");
  try {
    const ref = fsM.doc(db, "requests", u.uid), page = { name: pick ? pick.name : name, slug: pick ? pick.slug : slugify(name), known: !!pick };
    if (hasReq) await fsM.updateDoc(ref, { ...page, check: fsM.deleteField(), checkedAt: fsM.deleteField(), notifiedAt: fsM.deleteField() });
    else await fsM.setDoc(ref, { uid: u.uid, email: u.email, ...page, status: "pending", verified: false, t: fsM.serverTimestamp() });
    activating = false; btn.disabled = false; $("#signupForm").reset(); $("#uDjs").innerHTML = ""; $("#uHint").textContent = ""; setMsg(msg, "");
    onAuth(u);
  } catch (err) { activating = false; btn.disabled = false; setMsg(msg, niceError(err), "err"); }
});

// the confirmation link from our email (?verify=…): leave the token for the calendar sync, which marks the request
// as confirmed within a minute (scripts/access_requests.py)
const VERIFY = new URLSearchParams(location.search).get("verify");
let confirmed = false;
if (VERIFY) {
  history.replaceState(null, "", location.pathname);
  confirmed = true;
  fsM.setDoc(fsM.doc(db, "verify", VERIFY), { t: fsM.serverTimestamp() }).catch(() => {});
  setMsg($("#lMsg"), "Thanks, your email is confirmed ✓ Log in to see how far your request is.", "ok");
}

// logged in, no resident page yet: show where the request stands, and open the portal as soon as the page is linked
let hasReq = false;
function waiting(u) {
  show("nolink"); setMsg($("#nlMsg"), "");
  unsub.push(fsM.onSnapshot(fsM.doc(db, "access", u.uid), d => { if (d.exists() && (!d.data().disabled || agencyOnly(d.data())) && !acc) onAuth(u); }, () => {}));
  unsub.push(fsM.onSnapshot(fsM.doc(db, "requests", u.uid), d => {
    const r = d.exists() ? d.data() : null;
    hasReq = !!r;
    if (!r) return openSignup();
    $("#nlBody").innerHTML = r.status === "declined"
      ? `<p>${t("We couldn't link this login to a resident page. If you're a resident, please message us on {ig} and we'll sort it out.", { ig: '<a href="https://www.instagram.com/ibizastardustradio" target="_blank" rel="noopener">Instagram</a>' })}</p>`
      : !r.verified && confirmed
      ? `<p>${t("Thanks for confirming your email! One moment, we're checking it…")}</p>`
      : !r.verified
      ? `<p>${t("One last step: we're sending a link to {email} from residents@ibizastardustradio.com. Tap it to confirm your email, this page then moves on by itself.", { email: `<b>${esc(u.email)}</b>` })}</p>
         <p class="mute small">${t("It can take a minute. Nothing there? Check your spam folder.")}</p>
         <div class="actions"><button class="btn ghost" id="nlAgain"${r.resend ? " disabled" : ""}>${t(r.resend ? "New link on its way…" : "Send the link again")}</button></div>`
      : `<p>${t("Thanks, {name}! We're linking your login to your resident page.", { name: esc(r.name) })}</p>
         <p class="mute">${t("If this is the email of your Patreon membership, it happens by itself within a few minutes and this page opens on its own. Otherwise ISR confirms it by hand, usually within a day, and you get an email.")}</p>`;
    if (r.status !== "declined") $("#nlBody").insertAdjacentHTML("beforeend", `<button type="button" class="linkbtn" id="nlFix">${t("Wrong DJ name? Change it")}</button>`);
  }, () => openSignup()));
}
$("#nolink").addEventListener("click", async e => {
  const id = e.target.id;
  if (id === "nlFix") return openSignup();
  if (id === "nlAgain") {
    try { await fsM.updateDoc(fsM.doc(db, "requests", me.uid), { resend: true }); }
    catch (err) { setMsg($("#nlMsg"), niceError(err), "err"); }
  }
});
$("#logout").addEventListener("click", () => authM.signOut(auth));

// welcome link (?invite=…): the admin created the login with a temporary password stored in invites/{token};
// the resident picks their own password here, then the invite is deleted
const INVITE = new URLSearchParams(location.search).get("invite");
let invite = null, activating = !!INVITE;
if (INVITE) {
  fsM.getDoc(fsM.doc(db, "invites", INVITE)).then(d => {
    if (!d.exists()) throw 0;
    invite = d.data();
    $("#wHello").textContent = t("Welcome, {name}", { name: invite.name }); $("#wEmail").textContent = invite.email;
    show("welcome"); $("#wPass").focus();
    // count that the link was opened (Dragan 25.12.2026): nothing but the time, in our own database, no pixel in the mail.
    // Mail providers' link checkers load pages without a person: only a visible page after 4 seconds, with a real tap,
    // key or scroll, counts.
    if (!invite.openedAt) {
      let done = false;
      const mark = () => {
        if (done || document.visibilityState !== "visible") return; done = true;
        fsM.updateDoc(fsM.doc(db, "invites", INVITE), { openedAt: fsM.serverTimestamp() }).catch(() => {});
      };
      setTimeout(() => ["pointerdown", "keydown", "scroll", "touchstart"].forEach(ev => addEventListener(ev, mark, { once: true, passive: true })), 4000);
    }
  }).catch(() => {
    activating = false; history.replaceState(null, "", location.pathname);
    $("#lEmail").value = ""; setMsg($("#lMsg"), "This welcome link was already used or has expired. Log in below, or type your email and tap the link to get a new password.", "err");
    auth.authStateReady().then(() => onAuth(auth.currentUser));
  });
}
$("#welcomeForm").addEventListener("submit", async e => {
  e.preventDefault();
  const p = $("#wPass").value, msg = $("#wMsg"), btn = $("#wBtn");
  if (p.length < 8) return setMsg(msg, "Please use at least 8 characters.", "err");
  if (p !== $("#wPass2").value) return setMsg(msg, "The two passwords don't match.", "err");
  btn.disabled = true; setMsg(msg, "Saving…");
  if (guestInvite) try {
    const c = await authM.createUserWithEmailAndPassword(auth, String(guestInvite.email).trim().toLowerCase(), p);
    LOGIN_HOW = "Gast-Login erstellt (Passwort gewählt)";
    activating = false; return onAuth(c.user);
  } catch (err) {
    btn.disabled = false;
    if (err.code !== "auth/email-already-in-use") return setMsg(msg, niceError(err), "err");
    // this email has a login already: log in with it (or get a password link), the guest link stays in this tab
    activating = false; $("#lEmail").value = guestInvite.email; show("login"); $("#lPass").focus();
    return setMsg($("#lMsg"), "This email already has a login. Log in with your password, or tap the link below to set a new one.", "ok");
  }
  if (RESET) try {
    await authM.confirmPasswordReset(auth, RESET, p);
    const c = await authM.signInWithEmailAndPassword(auth, resetEmail, p);
    LOGIN_HOW = "Neues Passwort gesetzt und angemeldet";
    history.replaceState(null, "", location.pathname);
    activating = false; return onAuth(c.user);
  } catch (err) { btn.disabled = false; return setMsg(msg, niceError(err), "err"); }
  try {
    const c = await authM.signInWithEmailAndPassword(auth, invite.email, invite.pw);
    await authM.updatePassword(c.user, p);
    LOGIN_HOW = "Passwort über den Willkommens-Link gesetzt und angemeldet";
    await fsM.deleteDoc(fsM.doc(db, "invites", INVITE)).catch(() => {});
    await fsM.updateDoc(fsM.doc(db, "access", c.user.uid), { invite: fsM.deleteField() }).catch(() => {});
    history.replaceState(null, "", location.pathname);
    activating = false; onAuth(c.user);
  } catch (err) { setMsg(msg, niceError(err), "err"); btn.disabled = false; }
});

// password link from our email (?reset=…, scripts/password_links.py): a Firebase reset code, the DJ picks the password here
const RESET = new URLSearchParams(location.search).get("reset");
let resetEmail = null;
if (RESET) {
  activating = true;
  authM.verifyPasswordResetCode(auth, RESET).then(email => {
    resetEmail = email;
    $("#wHello").textContent = t("Set your password"); $("#wEmail").textContent = email;
    show("welcome"); $("#wPass").focus();
  }).catch(() => {
    activating = false; history.replaceState(null, "", location.pathname);
    setMsg($("#lMsg"), "This link was already used or has expired. Type your email below and tap the link to get a new one.", "err");
    auth.authStateReady().then(() => onAuth(auth.currentUser));
  });
}

// Guest DJs (Dragan 15.12.2026): the button in the acceptance / supporter mail opens /resident/?guest=<key> (guestBook key).
// New here: they choose a password for the email the key was sent to; that makes their login, and onAuth then links it as a
// guest login (access/{uid}.role "guest", firestore.rules checks the key and the email). Already a login: log in, same thing.
const GUESTKEY = (new URLSearchParams(location.search).get("guest") || "").replace(/[^\w-]/g, "");
let guestInvite = null;
if (GUESTKEY && !INVITE && !RESET) {
  activating = true;
  Promise.all([auth.authStateReady(), fsM.getDoc(fsM.doc(db, "guestBook", GUESTKEY))]).then(([, d]) => {
    history.replaceState(null, "", location.pathname + location.hash);
    if (!d.exists()) throw 0;
    guestInvite = d.data();
    const u = auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser : null;
    if (u && u.email.toLowerCase() === String(guestInvite.email).toLowerCase()) { activating = false; return onAuth(u); }
    if (u) authM.signOut(auth).catch(() => {});
    // the DJ chose a password right after sending the mix (guest/app.js): log in, no second password
    if (guestInvite.login) {
      activating = false; $("#lEmail").value = guestInvite.email; show("login"); $("#lPass").focus();
      return setMsg($("#lMsg"), "This email already has a login. Log in with your password, or tap the link below to set a new one.", "ok");
    }
    $("#wHello").textContent = t("Welcome, {name}", { name: guestInvite.name }); $("#wEmail").textContent = guestInvite.email;
    show("welcome"); $("#wPass").focus();
  }).catch(() => {
    activating = false; guestInvite = null;
    setMsg($("#lMsg"), "This link was already used or has expired. Type your email below and tap the link to get a new one.", "err");
    onAuth(auth.currentUser);
  });
}

authM.onAuthStateChanged(auth, u => { if (!activating) onAuth(u); });
let d0 = false;
// ISR app (../app-bridge.js): this phone gets Mission Control's own push messages (payment declined, prize wheel spin,
// photo not approved; scripts/resident_push.py) and, the first time, the community chat notifications (Dragan 21.12.2026).
// Switched off on this device under "Settings" (portal/community-push.js): it stays off
async function appPush(uid) {
  try {
    if (await window.ISRApp.permission() !== "granted") return;
    const tok = await window.ISRApp.token();
    const KEY = "isr-app-comm-auto-" + uid;
    if (localStorage.getItem(KEY) && !localStorage.getItem("isr-comm-push-" + uid)) return;
    await fsM.setDoc(fsM.doc(db, "residentPush", uid), { tokens: fsM.arrayUnion(tok), lang: LANG, t: fsM.serverTimestamp() }, { merge: true });
    if (localStorage.getItem(KEY)) return;
    const m = await import("../portal/community-push.js?v=6");
    await m.enableInApp({ me: { uid }, t, LANG });
    localStorage.setItem(KEY, "1");
  } catch (e) { console.warn("app push", e); }
}
// The area right after the submission (Dragan 23.12.2026): a DJ who sent a mix on /guest and chose a password there has a login
// but no access document yet; their own submission makes it a guest login (firestore.rules), before ISR has decided.
// resident/guest.js shows the status until a mix is accepted. isrMix: the mix just sent, for a login that existed before.
async function claimMix(u) {
  let mix = ""; try { mix = localStorage.getItem("isrMix") || ""; } catch (e) {}
  if (mix) {
    let ok = true;
    try { await fsM.updateDoc(fsM.doc(db, "guests", mix), { uid: u.uid }); } catch (e) { ok = e.code === "permission-denied" || e.code === "not-found"; }
    if (ok) try { localStorage.removeItem("isrMix"); } catch (e) {}
  }
  if (acc) return;
  try {
    const l = (await fsM.getDocs(fsM.query(fsM.collection(db, "guests"), fsM.where("uid", "==", u.uid)))).docs.map(d => ({ id: d.id, ...d.data() }));
    const yes = x => ["approved", "booked", "done"].includes(x.status) ? 1 : 0;
    const g = l.sort((a, b) => yes(b) - yes(a) || (b.t?.seconds || 0) - (a.t?.seconds || 0))[0];
    if (!g) return;
    const ref = fsM.doc(db, "access", u.uid);
    await fsM.setDoc(ref, { role: "guest", gid: g.id, name: g.name, email: u.email.toLowerCase(), slug: "guest-" + g.id, kind: "guest", via: "submission", t: fsM.serverTimestamp() });
    acc = (await fsM.getDoc(ref)).data(); LOGIN_HOW = "Eigener Bereich nach der Mix-Einreichung";
  } catch (e) { console.error(e); }
}
async function onAuth(u) {
  if (u && u.isAnonymous) u = null; // the live chat signs visitors in anonymously on the same site; that is not a login here
  unsub.forEach(f => f()); unsub = []; me = u; acc = null; stopActivity(); archLoaded = false; pushMod?.stopPush(); refMod?.stopReferral(); giftMod?.stopGift(); merchMod?.stopMerch(); agencyMod?.stopAgency(); clearNew(); guestMode(false); previewMode(false); agencyMode(false); d0 = false;
  if (u) try { localStorage.removeItem("isrPreview"); } catch {} // pre-launch: a resident login replaces the admin login in this browser, so the homepage is empty again
  import("../portal/chat.js?v=71").then(m => m.stopChat()).catch(() => {});
  $("#logout").classList.toggle("hidden", !u); $("#who").textContent = u ? u.email : "";
  if (!u) return show("login");
  show("loading");
  try {
    const d = await fsM.getDoc(fsM.doc(db, "access", u.uid));
    d0 = d.exists();
    // a former resident's preview login stays locked (disabled) and still opens, reading only (previewMode below)
    // and so does one whose agency subscription still runs, with the agency tabs only (agencyMode below)
    acc = d.exists() && (!d.data().disabled || d.data().role === "preview" || agencyOnly(d.data())) ? d.data() : null;
  } catch (e) { acc = null; }
  // guest link (?guest=…): make this login a guest login, or move it to the newer key (e.g. Supporter after a donation)
  if (guestInvite && u.email.toLowerCase() === String(guestInvite.email).toLowerCase()) try {
    const ref = fsM.doc(db, "access", u.uid);
    if (!acc && !d0) { await fsM.setDoc(ref, { role: "guest", gid: guestInvite.gid, name: guestInvite.name, email: u.email.toLowerCase(), slug: "guest-" + guestInvite.gid, bookKey: GUESTKEY, kind: guestInvite.kind, t: fsM.serverTimestamp() }); window.plausible?.("Guest login"); }
    else if (acc && acc.role === "guest" && acc.bookKey !== GUESTKEY) await fsM.updateDoc(ref, { bookKey: GUESTKEY, kind: guestInvite.kind, ...(acc.gid !== guestInvite.gid ? { gid: guestInvite.gid, name: guestInvite.name } : {}) });
    const d = await fsM.getDoc(ref); acc = d.exists() && !d.data().disabled ? d.data() : null;
  } catch (e) { console.error(e); }
  if (!acc && guestInvite) { show("login"); return setMsg($("#lMsg"), "Something went wrong with your guest login. Please reply to our email and we'll sort it out.", "err"); }
  if (acc ? acc.role === "guest" : !d0) await claimMix(u);
  if (!acc) return waiting(u);
  const ALUMNI = agencyOnly(acc);
  if (acc.role === "preview" && !ALUMNI && previewEnded()) return previewOver(u);
  saveLangs(u.uid);
  // activity log for ISR's admin page (portal/activity.js): who did what in Mission Control
  if (acc.role !== "preview" && !ALUMNI) startActivity({ uid: u.uid, slug: acc.slug || "", name: acc.name || "", role: acc.role === "guest" ? "guest" : "resident" });
  if (LOGIN_HOW) { logActivity("login", LOGIN_HOW + (acc.role === "guest" ? " (Gast)" : "")); try { localStorage.setItem("isr-act-open-" + u.uid, String(Date.now())); } catch (e) {} }
  else logOpened();
  LOGIN_HOW = "";
  // Preferred language (Dragan 19.12.2026): every DJ picks it once before Mission Control opens; it is used everywhere
  // (Mission Control, community chat, our emails and Instagram messages), the browser language is only the suggestion
  if (!LANGS[acc.lang]) return chooseLang(u.uid);
  // DJ name (Dragan 20.12.2026): always exactly the DJ name, never the Patreon name. scripts/patreon_logins.py takes it from
  // the DJ's bookings and submissions; when there is none yet, the DJ enters it once here before Mission Control opens
  if (acc.nameMissing && acc.role !== "guest") return chooseDjName(u.uid);
  if (acc.lang !== LANG) {
    if (LANG_IN_URL) await saveLang(u.uid, LANG).catch(() => {}); // ?lang=xx in the address is the DJ's own pick right now
    else if ((() => { try { return sessionStorage.getItem(SESSION_LANG) === LANG; } catch (e) { return false; } })()) {} // only for this session
    else return useLang(acc.lang); // another browser or device: show their language
  }
  if (ALUMNI) return startAgencyMode(u);
  if (acc.role === "guest" && !(peeking() && await invitedGuest())) return startGuestMode();
  if (acc.role === "guest") startPeek(u);
  else if (acc.role === "preview") startPreview(u);
  $("#hello").textContent = t("Hi {name}", { name: acc.name }); watchFans();
  checkDeadline();
  show("portal"); watchLists(); loadPage(); startSlots();
  if (window.ISRApp?.native && acc.role !== "guest" && acc.role !== "preview") appPush(u.uid);
  deleteBox(u);
  // direct link to a tab, e.g. /resident/#archive (booking link for the show archive)
  // /resident/#community-general opens a channel of the community (link in its push notifications)
  const deep = location.hash.slice(1).replace(/^community-.*/, "community"); if (deep) document.querySelector(`[data-tab="${CSS.escape(deep)}"]`)?.click();
  import("../portal/chat.js?v=71").then(m => m.watchChat(acc.slug)).catch(() => {});
  // community chat of the paying residents (Dragan 15.12.2026); messages load only when the tab is opened
  import("../portal/community.js?v=44").then(m => {
    const c = m.startCommunity({ root: $("#community"), residents: $("#residents"), tab: document.querySelector('[data-tab="community"]'), me, acc, admin: false, t, tn, LOC, LANG, readOnly: PREVIEW,
      toChat: () => document.querySelector('[data-tab="community"]').click(),
      onBell: () => { const b = document.querySelector('[data-tab="settings"]'); b.click(); b.scrollIntoView({ behavior: "smooth", block: "start" }); } });
    const ch = location.hash.match(/^#community-(\w+)/); if (ch) c.go(ch[1]);
    COMM = c; unsub.push(() => { c.stop(); if (COMM === c) COMM = null; });
    if (document.querySelector('[data-tab="community"]').getAttribute("aria-selected") === "true") c.show();
    if (document.querySelector('[data-tab="residents"]').getAttribute("aria-selected") === "true") c.showResidents();
    // one-time note about the languages, right after the language choice; the "New in Mission Control" window only on a later visit
    // "Android or iPhone?" (Dragan 27.12.2026, portal/phone.js): asked once, also right after the language note is closed
    m.languageNote({ me, acc: PREVIEW ? { ...acc, test: true } : acc, t, LANG }).then(async shown => {
      if (PREVIEW) return;
      const asked = await import("../portal/phone.js?v=4").then(p => me === u && p.askPhone({ me: u, acc, t, LANG })).catch(e => { console.warn("phone", e); return false; });
      if (shown === false && !asked && me === u) await import("../portal/whatsnew.js?v=3").then(w => w.whatsNew({ me, acc, t, LANG, LOC, toTab: x => { const b = document.querySelector(`[data-tab="${x}"]`); b.click(); b.scrollIntoView({ behavior: "smooth", block: "start" }); } }));
    }).catch(() => {});
  }).catch(err => console.error(err));
  import("./tracks.js?v=85").then(m => unsub.push(m.watchTracks(me, acc))).catch(err => console.error(err));
  if (PREVIEW) return; // no prize wheel and no push banner in the preview
  // Fast-Track link for DJ friends and the €25 credit (resident/referral.js, Dragan 20.12.2026)
  // live for all residents since Dragan's OK (21.12.2026); hidden in the sneak peeks for guests and former residents (CSS .preview/.guest)
  markNew("invite");
  // the ISR Shop: "Soon" while residents can only look around, "New" once it is open (scripts/merch_orders.py PREVIEW and OPEN)
  fsM.getDoc(fsM.doc(db, "public", "merchShop")).then(s => { if (me !== u || !s.exists()) return; if (s.data().open) markNew("merch"); else if (s.data().preview) markSoon("merch"); }).catch(() => {});
  if (document.querySelector('[data-tab="merch"]').getAttribute("aria-selected") === "true") openMerch(); // the tab was already open before this login
  import("./referral.js?v=40").then(m => { refMod = m; m.startReferral(me, acc, unsub);
    if (document.querySelector('[data-tab="invite"]').getAttribute("aria-selected") === "true") m.openReferral(); }).catch(err => console.error(err));
  // shop voucher as a gift from family and friends (resident/gift.js, Dragan 27.12.2026)
  // its tab appears when the mini shop is open for this login, so that is also when the ISR Shop has something new to show
  import("./gift.js?v=14").then(m => { if (me !== u) return; giftMod = m; return m.startGift(me, acc, unsub, () => { markNew("gift"); evenTabs(); }); }).catch(err => console.error(err));
  import("./wheel.js?v=103").then(m => unsub.push(m.watchWheel(me, w => { WINS = w; tierInfo(); if (MONTH && $("#bCal").childElementCount) drawCal(); }, undefined, false, !!acc.test))).catch(err => console.error(err));
  // agency page (resident/agency.js, Dragan 01.01.2027): the test login only, until scripts/agency.py opens it for everyone
  (acc.test ? Promise.resolve(true) : fsM.getDoc(fsM.doc(db, "public", "agency")).then(s => !!s.data()?.open)).then(async on => {
    if (!on || me !== u) return;
    const { A } = await import("./agency-text.js?v=5"); if (me !== u) return;
    const b = $('.tabs [data-tab="agency"]'); b.textContent = A("Agency"); b.classList.remove("hidden"); markNew("agency"); evenTabs();
  }).catch(err => console.error(err));
  watchPushNudge();
  // notifications: all on by default, managed under "Settings" (Dragan 22.12.2026)
  import("../portal/community-push.js?v=6").then(m => { if (me === u) unsub.push(m.startNotifications({ me: u, t, LANG, box: $("#notifyBox"),
    tab: document.querySelector('[data-tab="settings"]'), chatTab: document.querySelector('[data-tab="community"]'), onState: on => $("#community .cbell")?.classList.toggle("on", on) })); }).catch(err => console.error(err));
}

// "Delete my account" under Settings (Dragan 26.12.2026, Google Play asks for it because the app has the login): the
// resident asks, deleteRequests/{uid} is written, scripts/account_delete.py mails ISR, ISR deletes everything (login,
// email, page, chat, photos; broadcast shows stay in the archive) and confirms by email. Public page: /delete-account/.
async function deleteBox(u) {
  const box = $("#deleteBox"); if (!box) return;
  const ref = fsM.doc(db, "deleteRequests", u.uid);
  const done = () => { box.innerHTML = `<h3>${esc(t("Delete my account"))}</h3><p class="msg ok">${esc(t("Request received. We'll delete your account within 30 days and confirm it by email."))}</p>`; };
  try { if ((await fsM.getDoc(ref)).exists()) return done(); } catch (e) {}
  box.innerHTML = `<h3>${esc(t("Delete my account"))}</h3><p class="mute small">${esc(t("You can ask us to delete your Mission Control account. We then delete your login, your email address, your resident page, your chat messages and your photos. Shows that were already broadcast stay in our broadcast archive. A Patreon membership is not cancelled by this."))}</p>
    <button class="btn ghost" id="delBtn">${esc(t("Request deletion"))}</button><p class="msg" id="delMsg"></p>`;
  $("#delBtn").onclick = async () => {
    if (!confirm(t("Do you really want us to delete your account? This can't be undone."))) return;
    $("#delBtn").disabled = true;
    try {
      await fsM.setDoc(ref, { uid: u.uid, email: (u.email || "").toLowerCase(), name: String(acc?.name || "").slice(0, 120), t: fsM.serverTimestamp() });
      done();
    } catch (e) { $("#delBtn").disabled = false; $("#delMsg").textContent = String(e.message || e); }
  };
}

// Preview of Mission Control for former residents (Dragan 19.12.2026). scripts/preview_invites.py makes their login
// (role "preview", locked like every former resident's login) and mails them; the test login can be switched to it on
// the admin page. Everything is shown like for a resident, but only the community chat and the booking calendar are
// live, and only to read (firestore.rules preview()). 14 days from the first visit. Joining again on Patreon turns the
// login into a full resident login by itself (scripts/patreon_logins.py), and this page reloads.
// Left the radio, but the agency subscription still runs (Dragan 01.01.2027: members of Stardust Agency stay members):
// the login is locked like every former resident's and opens "Your Page" and "Agency" only (firestore.rules agencyAlumni).
// scripts/agency.py sets access.agency; paying on Patreon again opens everything, the end of the subscription closes it.
function agencyOnly(a) { return !!a && a.disabled === true && a.disabledBy === "patreon" && a.agency === true && a.role !== "guest"; }
function agencyMode(on) { $("#portal").classList.toggle("alumni", on); if (on) { $("#previewNote").classList.remove("hidden"); $("#previewTiers").classList.add("hidden"); } }
async function startAgencyMode(u) {
  const { A } = await import("./agency-text.js?v=5"); if (me !== u) return;
  agencyMode(true);
  $("#hello").textContent = t("Hi {name}", { name: acc.name });
  $("#previewNote").innerHTML = `<h2>${esc(A("You are still part of Stardust Agency"))}</h2>
    <p>${esc(A("Your residency on Ibiza Stardust Radio has ended. Your agency page with your ISR shows stays online as long as your agency subscription runs. Booking slots, the chats and everything else are for residents."))}</p>
    <div class="actions"><button type="button" class="btn ghost" data-pvtiers>${esc(t("Become a resident again"))}</button></div>`;
  previewTiers($("#previewTiers"));
  const b = $('.tabs [data-tab="agency"]'); b.textContent = A("Agency"); b.classList.remove("hidden");
  show("portal"); loadPage(); b.click(); evenTabs();
  unsub.push(fsM.onSnapshot(fsM.doc(db, "access", u.uid), d => { if (!agencyOnly(d.data())) onAuth(u); }, () => {}));
}
const PREVIEW_DAYS = 14;
const previewStartMs = () => acc?.previewStart?.toMillis ? acc.previewStart.toMillis() : 0;
const previewEnded = () => !acc.test && previewStartMs() > 0 && Date.now() > previewStartMs() + PREVIEW_DAYS * 864e5;
const OPEN_PANELS = ["book", "community", "residents", "chat", "merch"]; // reading these is the preview; the rest is shown, but locked
function previewMode(on) {
  PREVIEW = on; if (!on) PEEK = false;
  $("#portal").classList.toggle("preview", on);
  $("#previewNote").classList.toggle("hidden", !on);
  $("#previewTiers").classList.add("hidden");  // residencies only after a tap on "Become a resident again" (Dragan 19.12.2026)
  document.querySelectorAll("[data-panel] > .pvlock").forEach(x => x.remove());
  if (on) document.querySelectorAll("[data-panel]").forEach(p => {
    if (OPEN_PANELS.includes(p.dataset.panel) || ["gbook", "locked"].includes(p.dataset.panel)) return;
    p.insertAdjacentHTML("afterbegin", `<p class="pvlock">🔒 ${esc(t("Only for Residents"))} · ${esc(t(PEEK ? "This is how it works. Become a resident to use it." : "This is how it works. Rejoin as a resident to use it."))}</p>`);
  });
}
function startPreview(u) {
  previewMode(true);
  // the first visit starts the 14 days; every visit is shown on the admin page (Probezugänge)
  if (!acc.test) {
    const upd = { previewSeen: fsM.serverTimestamp(), ...(previewStartMs() ? {} : { previewStart: fsM.serverTimestamp() }) };
    fsM.updateDoc(fsM.doc(db, "access", u.uid), upd).catch(() => {});
  }
  const until = new Date((previewStartMs() || Date.now()) + PREVIEW_DAYS * 864e5);
  $("#previewNote").innerHTML = `<h2>${esc(t("Welcome back, {name}!", { name: acc.name || "" }))}</h2>
    <p>${esc(t("This is your preview of Mission Control, open until {date}. Look around and see how everything works: you can read the community chats and the booking calendar. Everything else is shown, but only residents can use it.", { date: until.toLocaleDateString(LOC, { day: "numeric", month: "long", year: "numeric" }) }))}</p>
    <p>${esc(t("Rejoin as a resident on Patreon and this login becomes your full Mission Control within a few minutes, nothing else to do."))}</p>
    <div class="actions"><button type="button" class="btn" data-pvtiers>${esc(t("Become a resident again"))}</button></div>`;
  previewTiers($("#previewTiers"));
  // back on Patreon: the server unlocks the login and makes it a resident login; open the full Mission Control
  unsub.push(fsM.onSnapshot(fsM.doc(db, "access", u.uid), d => {
    const a = d.exists() ? d.data() : null;
    if (a && a.role !== "preview" && !a.disabled && PREVIEW) onAuth(u);
  }, () => {}));
}
// Sneak peek for invited guests (Dragan 20.12.2026): a guest with a resident invitation (guests/{gid}.residentInviteAt)
// can switch from the guest area to the resident Mission Control and look around, exactly like a former resident's
// preview (community chat and booking calendar to read, the rest locked), as long as the invitation stands. Back with
// "Back to my guest area". Joining on Patreon with this login's email makes it a resident login (patreon_logins.py).
const PEEK_KEY = "isr-peek";
const peeking = () => { try { return sessionStorage.getItem(PEEK_KEY) === "1"; } catch (e) { return false; } };
async function invitedGuest() {
  if (!acc?.gid) return false;
  try { const d = await fsM.getDoc(fsM.doc(db, "guests", acc.gid)); return !!(d.exists() && d.data().residentInviteAt); } catch (e) { return false; }
}
function startPeek(u) {
  PEEK = true; previewMode(true);
  logActivity("peek", "Resident-Vorschau angesehen (Gast)");
  $("#previewNote").innerHTML = `<h2>${esc(t("You're invited to become a Resident DJ"))}</h2>
    <p>${esc(t("This is the Mission Control of our Resident DJs. Look around and see how everything works: you can read the community chats and the booking calendar. Everything else is shown, but only residents can use it."))}</p>
    <div class="actions"><button type="button" class="btn" data-pvtiers>${esc(t("Become a Resident"))}</button>
    <button type="button" class="btn ghost" data-unpeek>${esc(t("Back to my guest area"))}</button></div>`;
  previewTiers($("#previewTiers"));
  // joined on Patreon: the server makes this a resident login; open the full Mission Control
  unsub.push(fsM.onSnapshot(fsM.doc(db, "access", u.uid), d => {
    const a = d.exists() ? d.data() : null;
    if (a && a.role !== "guest" && !a.disabled && PEEK) { try { sessionStorage.removeItem(PEEK_KEY); } catch (e) {} onAuth(u); }
  }, () => {}));
}
document.addEventListener("click", e => {
  const on = e.target.closest("[data-peek]"), off = e.target.closest("[data-unpeek]");
  if (!(on || off) || !me) return;
  try { on ? sessionStorage.setItem(PEEK_KEY, "1") : sessionStorage.removeItem(PEEK_KEY); } catch (e) {}
  scrollTo(0, 0); onAuth(me);
});
function previewOver(u) {
  $("#peBody").innerHTML = `<p>${esc(t("Your preview of Mission Control has ended. We'd love to have you back on Ibiza Stardust Radio!"))}</p>
    <p>${esc(t("Rejoin as a resident on Patreon and this login becomes your full Mission Control within a few minutes, nothing else to do."))}</p>
    <div class="actions"><button type="button" class="btn" data-pvtiers>${esc(t("Become a resident again"))}</button></div>
    <div id="peTiers" class="hidden"></div>`;
  previewTiers($("#peTiers"));
  show("previewEnd");
  unsub.push(fsM.onSnapshot(fsM.doc(db, "access", u.uid), d => {
    const a = d.exists() ? d.data() : null;
    if (a && a.role !== "preview" && !a.disabled) onAuth(u);
  }, () => {}));
}
// The residencies right in Mission Control (Dragan 19.12.2026): our own cards and texts instead of Patreon's page. Price,
// checkout link and "fully booked" come from tiers.json (daily Patreon sync, same as /join/); name and lines are ours,
// by Patreon tier id. A tier we don't know yet shows its Patreon title and price only.
const TIER_TEXT = {
  6939365: ["Basic", "1 slot per month, 01:00–11:00", "Mixcloud only, no SoundCloud or resident party"],
  25119235: ["Noon", "1 slot per month, Mon–Thu, 12:00–15:00"],
  25119134: ["Weekday", "1 slot per month, Mon–Thu"],
  25119167: ["Weekend", "1 slot per month, Fri–Sun"],
  25119177: ["Weekday Plus", "2 slots per month, Mon–Thu"],
  25119190: ["Weekend Plus", "2 slots per month, Fri–Sun"],
  23610160: ["Emerging Talent", "1 slot per week, Mon–Thu", "1 push message per month to all app users (over 10,000), worth €11.90",
    "2 individual jingles, worth €49.90", "Your show archive, worth €9.90 a month"],
  23610185: ["Rising Star", "1 slot per week, Fri–Sun", "1 push message per month to all app users (over 10,000), worth €11.90",
    "2 individual jingles, worth €49.90", "Your show archive, worth €9.90 a month"],
};
const TIER_ALL = ["Book and upload your shows yourself (WAV too)", "Instagram collab poster before every show and a spot on the line-up poster",
  "Your resident page on our website", "Community chat with residents worldwide, everyone in their own language", "Upload to Mixcloud and SoundCloud",
  "Prize wheel", "Our annual resident party in Ibiza"];
function previewTiers(box) {
  const price = (c, cur) => { try { return new Intl.NumberFormat(LOC, { style: "currency", currency: cur || "EUR", minimumFractionDigits: c % 100 ? 2 : 0 }).format(c / 100); } catch (e) { return (c / 100).toFixed(2) + " " + (cur || ""); } };
  const head = `<h2>${esc(t("Choose your residency"))}</h2><p class="mute">${esc(t("All residencies run through Patreon and can be cancelled monthly. Once you join, this login becomes your full Mission Control within a few minutes."))}</p>`;
  box.innerHTML = head + `<p class="mute small">${esc(t("Loading…"))}</p>`;
  fetch("../tiers.json?" + Date.now()).then(r => r.ok ? r.json() : Promise.reject()).then(d => {
    const ts = (d.tiers || []).filter(x => x.url);
    if (!ts.length) throw 0;
    box.innerHTML = head + `<div class="pvtiers">${ts.map(x => { const [name, ...ls] = TIER_TEXT[x.id] || [x.title]; return `<div class="pvtier${x.soldOut ? " out" : ""}">
      <h3>${esc(name)}</h3><div class="pvprice">${esc(t("{price} / month", { price: price(x.cents, d.currency) }))}</div>
      ${ls.length ? `<ul>${ls.map(l => `<li>${esc(t(l))}</li>`).join("")}</ul>` : ""}
      ${x.soldOut ? `<span class="btn ghost" aria-disabled="true">${esc(t("Fully booked"))}</span>` : `<a class="btn" href="${esc(x.url)}" target="_blank" rel="noopener">${esc(t("Join on Patreon"))}</a>`}</div>`; }).join("")}</div>
      <h3 class="pvall">${esc(t("Every residency includes"))}</h3><ul class="pvallist">${TIER_ALL.map(l => `<li>${esc(t(l))}</li>`).join("")}</ul>
      <p class="mute small">${esc(t("All times are Ibiza time."))}</p>`;
  }).catch(() => { box.innerHTML = head + `<div class="actions"><a class="btn" href="https://www.patreon.com/ibizastardustradio" target="_blank" rel="noopener">${esc(t("Join on Patreon"))}</a></div>`; });
}
document.addEventListener("click", e => {
  if (!e.target.closest("[data-pvtiers]")) return;
  $("#pvToast")?.classList.remove("on");
  const box = $("#previewEnd").offsetParent ? $("#peTiers") : $("#previewTiers");
  if (!box.childElementCount) previewTiers(box); // invited guests open the residencies from their guest area too
  box.classList.remove("hidden");
  box.scrollIntoView({ behavior: "smooth", block: "start" });
});

// preview: what would change something only says "Only for Residents" (the server refuses it anyway). Panels other than
// OPEN_PANELS are covered (CSS #portal.preview), so this also catches PayPal's buttons, which sit in their own frames.
function previewBlocked(e) {
  if (!PREVIEW) return;
  const el = e.target;
  const locked = el.closest?.("[data-panel]") && !OPEN_PANELS.includes(el.closest("[data-panel]").dataset.panel);
  if (!locked && !el.closest?.("[data-book],[data-unbook],#wheelCard,#pushNudge,#portal form")) return;
  if (!locked && el.closest?.("[data-panel=community]")) return; // the chat handles its own reading-only mode
  e.preventDefault(); e.stopImmediatePropagation();
  previewToast();
}
document.addEventListener("click", previewBlocked, true);
document.addEventListener("submit", previewBlocked, true);
function previewToast() {
  let el = $("#pvToast");
  if (!el) { el = document.createElement("div"); el.id = "pvToast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
  el.innerHTML = `🔒 ${esc(t("Only for Residents"))}. <button type="button" class="linkbtn" data-pvtiers>${esc(t(PEEK ? "Become a Resident" : "Become a resident again"))}</button>`;
  el.classList.add("on"); clearTimeout(previewToast.h); previewToast.h = setTimeout(() => el.classList.remove("on"), 4000);
}

// The DJ's preferred language, kept on their login: access/{uid}.lang (firestore.rules allow only this field)
async function saveLang(uid, code) {
  if (!LANGS[code]) return;
  await fsM.updateDoc(fsM.doc(db, "access", uid), { lang: code });
  if (acc) acc.lang = code;
}
// the screen before Mission Control: one language select, suggested from the browser, then Continue
function chooseLang(uid) {
  $("#langSel").innerHTML = langOptions(LANG);
  show("langChoice");
  $("#langForm").onsubmit = async e => {
    e.preventDefault();
    const code = $("#langSel").value, b = $("#langForm button"); b.disabled = true;
    try { await saveLang(uid, code); useLang(code); }
    catch (err) { b.disabled = false; setMsg($("#langMsg"), niceError(err), "err"); }
  };
}

function chooseDjName(uid) {
  show("djChoice");
  $("#djForm").onsubmit = async e => {
    e.preventDefault();
    const name = $("#djSel").value.trim().replace(/\s+/g, " "), b = $("#djForm button");
    if (name.length < 2) return setMsg($("#djMsg"), "Please enter your DJ name.", "err");
    b.disabled = true;
    try { await fsM.updateDoc(fsM.doc(db, "access", uid), { name, nameMissing: fsM.deleteField() }); location.reload(); }
    catch (err) { b.disabled = false; setMsg($("#djMsg"), niceError(err), "err"); }
  };
}

// Remember the languages of this resident's browser (first 5), so the daily Patreon sync can report a language
// Mission Control doesn't speak yet (Dragan 13.12.2026: add every resident's language, translated by hand).
function saveLangs(uid) {
  const l = [...new Set((navigator.languages?.length ? navigator.languages : [navigator.language || ""]).map(x => String(x).slice(0, 2).toLowerCase()).filter(x => /^[a-z]{2}$/.test(x)))].slice(0, 5);
  if (l.length && l.join() !== (acc.langs || []).join()) fsM.updateDoc(fsM.doc(db, "access", uid), { langs: l }).catch(() => {});
}

// listeners who follow this resident on the website (counted by the "Followers" GitHub Action)
function watchFans() {
  unsub.push(fsM.onSnapshot(fsM.doc(db, "public", "followers"), d => {
    const n = d.exists() ? +((d.data().counts || {})[acc.slug] || 0) : 0, el = $("#fans");
    el.classList.toggle("hidden", !n);
    el.textContent = "🔔 " + tn(n, "{n} listener follows you on the website. They get a push message when your show is announced on Monday and when you go live.", "{n} listeners follow you on the website. They get a push message when your show is announced on Monday and when you go live.");
  }, () => {}));
}

// a tap on a community notification while Mission Control is already open only changes the address after the #
addEventListener("hashchange", () => {
  const ch = location.hash.match(/^#community-(\w+)/); if (!ch || !COMM || GUEST) return;
  document.querySelector('[data-tab="community"]')?.click(); COMM.go(ch[1]);
});

// tabs
document.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => {
  document.querySelectorAll("[data-tab]").forEach(x => x.setAttribute("aria-selected", x === b));
  // guests: their own booking panel, the push tab, and for everything else what residents can do there
  const panel = !GUEST ? b.dataset.tab : b.dataset.tab === "book" ? "gbook" : b.dataset.tab === "push" ? "push" : "locked";
  if (panel === "locked" && guestMod) $("#lockedCard").innerHTML = guestMod.lockedPanel(b.dataset.tab);
  document.querySelectorAll("[data-panel]").forEach(p => p.classList.toggle("hidden", p.dataset.panel !== panel));
  if (COMM) b.dataset.tab === "community" ? COMM.show() : COMM.hide();
  if (COMM && b.dataset.tab === "residents") COMM.showResidents();
}));

// Guest version of Mission Control (resident/guest.js, Dragan 15.12.2026): same page, everything but booking and push
// carries an "Only for Residents" stamp. Nothing of the resident area starts for a guest login.
function guestMode(on) {
  GUEST = on;
  $("#portal").classList.toggle("guest", on);
  $("#guestNote").classList.toggle("hidden", !on);
  if (!on) guestMod?.applicant(false);
  // ISR Shop and Shop voucher: guests see them once each is open (resident/guest.js shopTabs); residents always have the shop
  $('.tabs [data-tab="merch"]').classList.toggle("hidden", on); $('.tabs [data-tab="gift"]').classList.add("hidden"); $('.tabs [data-tab="agency"]').classList.add("hidden");
  if (!on) $("#residentInvite").classList.add("hidden"); // only invited guests see it (resident/guest.js)
  document.querySelectorAll("[data-tab]").forEach(b => {
    const lock = on && !["book", "push"].includes(b.dataset.tab); // no link to the old shop for guests any more (Dragan 29.12.2026)
    b.classList.toggle("locked", lock);
    if (lock) b.dataset.stamp = guestMod ? guestMod.STAMP() : t("Only for Residents"); else delete b.dataset.stamp;
  });
  if (on) { $("#fans").classList.add("hidden"); $("#wheelCard").classList.add("hidden"); requestAnimationFrame(fitStamps); document.fonts?.ready.then(fitStamps); }
  requestAnimationFrame(() => evenTabs());
}
// "Only for Residents" as large as possible but always on one line (Dragan 16.12.2026): the widest label in this language
// has to fit inside the narrowest locked tab; at most 12 px so it stays smaller than the tab name
function fitStamps() {
  const locked = [...document.querySelectorAll("#portal.guest .tabs button.locked")].filter(b => b.offsetParent);
  if (!locked.length) return;
  const ctx = (fitStamps.c ||= document.createElement("canvas").getContext("2d"));
  const inner = Math.min(...locked.map(b => { const cs = getComputedStyle(b); return b.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); }));
  ctx.font = "600 10px Inter, sans-serif";
  const box = inner - 10; // padding and border of the label plus a little air
  const text = Math.max(...locked.map(b => ctx.measureText(b.dataset.stamp || "").width)) * 0.98; // letter-spacing -0.2 px
  const fs = Math.max(4.5, Math.min(12, 10 * box / text));
  $("#portal").style.setProperty("--lkfs", fs.toFixed(2) + "px");
}
addEventListener("resize", () => { if (GUEST) fitStamps(); });
// Symmetric tab rows (Dragan 15.12.2026): every row of tab buttons fills the width, with equal buttons. As many columns
// as the widest button allows (2 on a phone), each button gets the same share; the arrow row and the guest top row stretch.
function evenTabs() {
  const tabs = $(".tabs");
  if (!tabs || !tabs.offsetWidth) return;
  const top = b => b.closest(".steps") && !GUEST || GUEST && ["book", "push"].includes(b.dataset.tab);
  tabs.classList.remove("even");
  $("#portal").style.setProperty("--lkfs", "4.5px"); // the label must not widen the tabs while they are measured
  const all = [...tabs.querySelectorAll("button[data-tab]")];
  all.forEach(b => b.classList.toggle("cell", !top(b)));
  const grid = all.filter(b => b.offsetParent && !top(b));
  if (!grid.length) return;
  const gap = parseFloat(getComputedStyle(tabs).columnGap) || 8, W = tabs.clientWidth;
  const widest = Math.max(...grid.map(b => b.offsetWidth));
  const cols = Math.max(1, Math.min(grid.length, Math.floor((W + gap) / (widest + gap))));
  tabs.style.setProperty("--cols", cols);
  tabs.classList.add("even");
  if (GUEST) fitStamps();
}
{
  let raf = 0;
  const again = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(evenTabs); };
  const tabs = $(".tabs");
  if (tabs) {
    new ResizeObserver(again).observe(tabs);
    new MutationObserver(ms => { if (ms.some(m => m.target !== tabs)) again(); }).observe(tabs, { subtree: true, childList: true, characterData: true });
    document.fonts?.ready.then(again);
  }
}
async function startGuestMode() {
  try { guestMod = await import("./guest.js?v=80"); } catch (e) { console.error(e); }
  $("#hello").textContent = t("Hi {name}", { name: acc.name });
  guestMode(true); show("portal");
  const deep = location.hash.slice(1);
  document.querySelector(`[data-tab="${deep === "push" ? "push" : "book"}"]`).click();
  let booked = [];
  guestMod?.startGuest({ me, acc, unsub, onShows: l => { booked = l; pushMod?.setBooked(l); }, reload: () => onAuth(me),
    askPush: id => { const [date, hour] = id.split("_"), x = { id, date, hour: +hour }; return pushable(x) ? askPush(x) : null; } });
  // the push tab works like for residents, with the guest's booked show
  import("./push.js?v=73").then(m => { pushMod = m; m.startPush(me, acc, unsub, booked); m.setBooked(booked); }).catch(err => console.error(err));
}

// pre-launch: until the new website is public, residents can only prepare their page; the other tabs are greyed out.
// At launch: set PRELAUNCH to false (or delete this block and the #preNote line in index.html).
const PRELAUNCH = false;
if (PRELAUNCH) {
  document.querySelectorAll("[data-tab]").forEach(b => { if (b.dataset.tab !== "page") { b.disabled = true; b.title = t("Opens when our new website goes live"); } });
  document.querySelector('[data-tab="page"]').click();
  $("#preNote").classList.remove("hidden");
}

// shows
// Reads the first MP3 frame: returns { kbps, vbr } or null when the file is not an MP3.
async function mp3Info(f) {
  const head = new Uint8Array(await f.slice(0, 10).arrayBuffer());
  let start = 0;
  if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) // "ID3" tag in front of the audio
    start = 10 + ((head[6] & 127) << 21 | (head[7] & 127) << 14 | (head[8] & 127) << 7 | (head[9] & 127)) + (head[5] & 16 ? 10 : 0);
  const b = new Uint8Array(await f.slice(start, start + 262144).arrayBuffer());
  const V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  const RATE = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
  const frame = i => {
    if (i + 4 > b.length || b[i] !== 0xFF || (b[i + 1] & 0xE0) !== 0xE0) return null;
    const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, bi = b[i + 2] >> 4, si = (b[i + 2] >> 2) & 3, pad = (b[i + 2] >> 1) & 1;
    if (ver === 1 || layer !== 1 || bi === 0 || bi === 15 || si === 3) return null; // layer bits 01 = Layer III
    const kbps = (ver === 3 ? V1 : V2)[bi], rate = RATE[ver][si];
    return { ver, kbps, mono: (b[i + 3] >> 6) === 3, len: Math.floor((ver === 3 ? 144 : 72) * kbps * 1000 / rate) + pad };
  };
  for (let i = 0; i < b.length - 4; i++) {
    const h = frame(i);
    if (!h || !frame(i + h.len)) continue; // the next frame must follow, otherwise it was a false match
    const side = h.ver === 3 ? (h.mono ? 17 : 32) : (h.mono ? 9 : 17);
    const tag = String.fromCharCode(...b.slice(i + 4 + side, i + 8 + side));
    const vbr = tag === "Xing" || String.fromCharCode(...b.slice(i + 36, i + 40)) === "VBRI";
    return { kbps: h.kbps, vbr };
  }
  return null;
}
const countTags = t => ({ at: (t.match(/(^|\s)@[\w.]+/g) || []).length, hash: (t.match(/(^|\s)#[^\s#]+/g) || []).length });
function updateCount() {
  const c = countTags($("#sCap").value), el = $("#sCount");
  const n = $("#sCap").value.length;
  el.innerHTML = `${t("Characters")}: <b class="${n > 2200 ? "warn" : ""}">${n} / 2200</b> · ${t("Artists tagged")}: <b class="${c.at > 20 ? "warn" : ""}">${c.at} / 20</b> · ${t("Hashtags")}: <b class="${c.hash > 5 ? "warn" : ""}">${c.hash} / 5</b>`;
  return c;
}
$("#sCap").addEventListener("input", updateCount); updateCount();
// Deadline: Sunday midnight (Ibiza time) before the week (Mon–Sun) in which the show airs.
const ibizaDay = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" }); // YYYY-MM-DD
function deadlineFor(air) {
  const d = new Date(air + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); // Monday of the air week
  const monday = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() - 1);
  return { monday, sunday: d.toLocaleDateString(LOC, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }) };
}
const isLate = air => !!air && ibizaDay() >= deadlineFor(air).monday;
function checkDeadline() {
  const air = $("#sDate").value, box = $("#sLate");
  if (!isLate(air)) return box.classList.add("hidden");
  box.innerHTML = `<b>${t("The deadline for this show has passed.")}</b> ${t("Shows are due by Sunday midnight (Ibiza time) in the week before they air, so for this date the deadline was {date}. You can still submit it and we'll try to get it scheduled, but we can't promise. If it doesn't fit in, we'll play your last submission instead.", { date: esc(deadlineFor(air).sunday) })}`;
  box.classList.remove("hidden");
}
// the air date is always one of the DJ's own booked slots (Dragan 29.12.2026: a show was sent for another DJ's slot).
// Own slots = booked here, Koalendar, fixed slots and guest slots from the station calendar (MINE, showMine).
let SLOTS_IN = false, CAL_IN = false; // both lists have arrived
function pickSlot(id) {
  const x = MINE.find(m => m.id === id);
  $("#sSlot").value = x ? id : "";
  $("#sDate").value = x ? x.date : ""; $("#sTime").value = x ? `${pad(x.hour)}:00` : "";
  checkDeadline(); drawPostInfo();
}
function drawSlotPick() {
  const sel = $("#sSlot"), cur = sel.value, ready = SLOTS_IN && CAL_IN;
  sel.innerHTML = MINE.length ? `<option value="">${esc(t("Choose your slot…"))}</option>` + MINE.map(x => `<option value="${esc(x.id)}">${esc(shortDay(x.date))} · ${esc(hourLabel(x.hour))}</option>`).join("")
    : `<option value="">${esc(t(ready ? "No slots booked yet." : "Loading…"))}</option>`;
  sel.disabled = !MINE.length;
  $("#sNoSlot").classList.toggle("hidden", !ready || !!MINE.length);
  pickSlot(cur);
}
$("#sSlot").addEventListener("change", () => pickSlot($("#sSlot").value));
$("#sGoBook").addEventListener("click", () => document.querySelector('[data-tab="book"]').click());
const ibizaClock = () => { const el = $("#sIbiza"); if (el) el.textContent = t("Right now it's {time} in Ibiza.", { time: new Date().toLocaleTimeString(LOC, { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" }) }); };
ibizaClock(); setInterval(ibizaClock, 30000);
// Instagram promo time (Dragan, 13.12.2026): residents choose day and time of their Instagram post themselves (Ibiza time).
// Nothing chosen = standard: 3 days before the show, at the show time. The time goes with the show (postAt, "YYYY-MM-DDTHH:MM"
// Ibiza time) into the sheet "2. Resident Promotion" (scripts/archive_drive.py), where the poster run takes it for Buffer.
const IBZ = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
function ibizaToDate(day, hm) { // Ibiza wall time → Date
  if (!/^\d{4}-\d\d-\d\d$/.test(day || "") || !/^\d\d:\d\d/.test(hm || "")) return null;
  const want = Date.parse(`${day}T${hm.slice(0, 5)}:00Z`);
  let t = want;
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(IBZ.formatToParts(new Date(t)).map(x => [x.type, x.value]));
    t += want - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  }
  return new Date(t);
}
const POST_LEAD = 2 * 3600e3, POST_BEFORE_SHOW = 3600e3; // earliest 2 h from now (poster needs preparing), latest 1 h before the show
const fmtAt = (d, tz) => d.toLocaleString(LOC, { ...(tz ? { timeZone: tz } : {}), weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
// bold Ibiza time, plus the visitor's own time in small grey when it differs
const atHTML = d => { const ibz = fmtAt(d, "Europe/Madrid"), own = fmtAt(d); return `<b>${t("{when} Ibiza time", { when: esc(ibz) })}</b>${own !== ibz ? ` <span class="mute small">${t("(= {when} your time)", { when: esc(own) })}</span>` : ""}`; };
function postPlan() {
  if ($("#sWhen").value !== "pick") return {};
  const d = $("#sPostDate").value, h = $("#sPostTime").value, at = ibizaToDate(d, h), show = ibizaToDate($("#sDate").value, $("#sTime").value);
  if (!at) return { err: "Please choose the day and time for your Instagram post, or go with the standard (3 days before your show)." };
  if (at.getTime() < Date.now() + POST_LEAD) return { err: "Please choose a post time at least 2 hours from now, so we can prepare your poster.", at };
  if (show && at.getTime() > show.getTime() - POST_BEFORE_SHOW) return { err: "Your promo has to go out at least 1 hour before your show starts.", at };
  return { postAt: `${d}T${h.slice(0, 5)}`, at };
}
function drawPostInfo() {
  const pick = $("#sWhen").value === "pick", el = $("#sPostInfo"), air = $("#sDate").value;
  $("#sPostBox").classList.toggle("hidden", !pick);
  $("#sPostDate").min = ibizaDay(); if (air) $("#sPostDate").max = air; else $("#sPostDate").removeAttribute("max");
  if (pick) {
    const p = postPlan();
    el.innerHTML = p.at ? (p.err ? `<span class="warn">${esc(t(p.err))}</span>` : t("Your promo goes out on {when}.", { when: atHTML(p.at) })) : esc(t("Choose a day and time between now and 1 hour before your show."));
    return;
  }
  const show = ibizaToDate(air, $("#sTime").value);
  if (!show) return el.innerHTML = "";
  const std = new Date(show.getTime() - 3 * 864e5);
  el.innerHTML = std.getTime() > Date.now() + POST_LEAD ? t("Standard: your promo goes out on {when}.", { when: atHTML(std) }) : esc(t("Standard: 3 days before is already past, so your promo goes out as soon as possible."));
}
["#sWhen", "#sPostDate", "#sPostTime"].forEach(id => { $(id).addEventListener("change", drawPostInfo); $(id).addEventListener("input", drawPostInfo); });
drawPostInfo();
// Mixcloud / SoundCloud ticks (Dragan 25.12.2026): genre and description only appear, and are only needed, with a tick.
// The Basic residency has no SoundCloud (TIER_TEXT), so it only sees Mixcloud.
const noSound = () => /\(basic\)/i.test(acc?.tier || "");
// ISR's Mixcloud host invitation (one link for everyone, saved on the admin page): Mixcloud only shows hosts who accepted it
let HOSTINVITE = "";
function setHostInvite(url) {
  HOSTINVITE = /^https:\/\/[\w.-]*mixcloud[\w.-]*\//.test(url || "") ? url : "";
  document.querySelectorAll("[data-hostinvite]").forEach(a => { a.href = HOSTINVITE; a.classList.toggle("hidden", !HOSTINVITE); });
  drawPubBox(); drawShows(); drawPubs(); drawOldPubs();
}
const inviteLink = x => x.kind === "mixcloud" && x.host && !x.hostSeen && HOSTINVITE
  ? `<div><a class="linkbtn" href="${esc(HOSTINVITE)}" target="_blank" rel="noopener">${t("Accept the host invitation")}</a></div>` : "";
function drawPubBox() {
  $("#sSndBox").classList.toggle("hidden", noSound());
  if (noSound()) $("#sSnd").checked = false;
  $("#sPubBox").classList.toggle("hidden", !$("#sMix").checked && !$("#sSnd").checked);
  $("#sHostBox").classList.toggle("hidden", !$("#sMix").checked || !HOSTINVITE);
}
["#sMix", "#sSnd"].forEach(id => $(id).addEventListener("change", drawPubBox));
document.querySelector('[data-tab="shows"]').addEventListener("click", drawPubBox);
const cleanGenre = v => v.split(",").map(x => x.trim()).filter(Boolean).slice(0, 5).join(", ");
// {} without a tick, { err } when something is missing, else the fields for the show (read by archive_drive.from_shows)
function pubPlan() {
  drawPubBox();
  const mixcloud = $("#sMix").checked, soundcloud = $("#sSnd").checked;
  if (!mixcloud && !soundcloud) return {};
  const genre = cleanGenre($("#sGenre").value), description = $("#sDesc").value.trim();
  if (!genre) return { err: "Please add the genre." };
  if (!description) return { err: "Please write a description." };
  const host = mixcloud && HOSTINVITE ? mcUser($("#sHost").value) : "";
  if (host && !/^[\w.-]{1,60}$/.test(host)) return { err: "Please enter only your Mixcloud username, as in mixcloud.com/your-name." };
  return { pub: { mixcloud, soundcloud, genre, description, ...(host ? { host } : {}) }, pubOpen: true };
}
// "" = ready MP3 192 kbps, "convert" = will be turned into one, otherwise an error text
async function checkAudio(f) {
  if (f.size > 1.6e9) return "This file is bigger than 1.5 GB. Please upload your show of about 60 minutes.";
  const info = /\.mp3$/i.test(f.name) ? await mp3Info(f).catch(() => null) : null;
  if (info && !info.vbr && info.kbps === 192) return f.size > 3e8 ? "This show is too long. Please upload about 60 minutes." : "";
  if (info || /\.(wav|aiff?|flac|m4a|aac|ogg|alac)$/i.test(f.name) || /^audio\//.test(f.type)) return "convert";
  return "Please choose an audio file (MP3, WAV, AIFF, FLAC or M4A).";
}
// what is in the storage must be as big as the file that was sent
async function arrived(path, file) {
  const m = await stM.getMetadata(stM.ref(st, path)).catch(() => null);
  if (m && m.size !== file.size) { stM.deleteObject(stM.ref(st, path)).catch(() => {}); throw Object.assign(new Error("size"), { say: t("The audio upload didn't work. Please choose the file again.") }); }
}
// The show starts uploading as soon as the file is picked, so it is done by the time the form is filled in.
let job = null;
function cancelJob() {
  if (!job) return;
  const j = job; job = null;
  j.cancelled = true; j.abort.abort(); try { j.task?.cancel(); } catch {}
  if (j.path) stM.deleteObject(stM.ref(st, j.path)).catch(() => {});
}
function startJob(f, convert, heard0) { // heard0: minutes found in an MP3 that looks damaged
  const fmsg = $("#sFileMsg"), bar = $("#sBar");
  const j = { orig: f.name, converted: convert, cancelled: false, abort: new AbortController(), done: false };
  $("#sBtn").disabled = true;
  $("#sCancel").textContent = t("Cancel upload"); $("#sCancel").classList.remove("hidden");
  const show = (text, p, kind = "") => { if (j.cancelled) return; setMsg(fmsg, text, kind); bar.hidden = false; if (p == null) bar.removeAttribute("value"); else bar.value = p; };
  j.promise = (async () => {
    let out = f;
    if (convert) {
      show(t("Uploading… {p}%", { p: 0 }), 0);
      try {
        const { toMp3 } = await import("../portal/convert.js?v=3");
        out = await toMp3(f, { signal: j.abort.signal, onProgress: p => show(t("Uploading… {p}%", { p: Math.round(p * 50) }), p / 2) });
      } catch (err) {
        if (j.cancelled) throw err;
        console.error(err);
        if (heard0 != null) throw Object.assign(new Error("damaged"), { say: t(DAMAGED, { min: Math.floor(heard0) }) });
        throw new Error("Sorry, this file couldn't be read. Please try an MP3 or WAV file, or use Chrome on a computer.");
      }
      if (j.cancelled) throw new Error("cancelled");
      if (out.size > 3e8) throw new Error("This show is too long. Please upload about 60 minutes.");
    }
    const heard = await mp3Scan(out), sound = { min: heard.min, claim: Math.max(heard.claim, out.claim || 0, heard.min / (convert ? await present(f).catch(() => 1) || 1 : 1)) };
    if (j.cancelled) throw new Error("cancelled");
    if (damaged(sound)) throw Object.assign(new Error("damaged"), { say: t(DAMAGED, { min: Math.floor(sound.min) }) });
    const path = `shows/${me.uid}/${Date.now()}-${safeName(out.name)}`;
    const base = convert ? 0.5 : 0, part = convert ? 0.5 : 1;
    show(t("Uploading… {p}%", { p: Math.round(base * 100) }), base);
    j.task = stM.uploadBytesResumable(stM.ref(st, path), out, { contentType: "audio/mpeg" });
    await new Promise((ok, fail) => j.task.on("state_changed",
      s => { const p = base + part * (s.totalBytes ? s.bytesTransferred / s.totalBytes : 0); show(t("Uploading… {p}%", { p: Math.round(p * 100) }), p); }, fail, ok));
    await arrived(path, out);
    j.path = path; j.out = out; j.done = true;
    show("Upload complete ✓", 1, "ok");
    if (job === j) { $("#sBtn").disabled = false; $("#sCancel").textContent = t("Remove this file"); }
    return j;
  })();
  j.promise.catch(err => { if (!j.cancelled) { $("#sCancel").classList.add("hidden"); setMsg(fmsg, err.say || err.message?.startsWith("Sorry") || err.message?.startsWith("This show") ? err.say || err.message : niceError(err), "err"); bar.hidden = true; } });
  return j;
}
$("#sFile").addEventListener("change", async () => {
  cancelJob();
  const f = $("#sFile").files[0], fmsg = $("#sFileMsg");
  setMsg(fmsg, ""); setMsg($("#sMsg"), ""); $("#sBar").hidden = true; $("#sBtn").disabled = true; $("#sCancel").classList.add("hidden");
  if (!f) return;
  const r = await checkAudio(f);
  if (r && r !== "convert") { setMsg(fmsg, r, "err"); $("#sFile").value = ""; return; }
  // an MP3 that looks damaged goes through the converter: it can read more than mp3scan.js, and decides what is really in it
  const mp3 = /\.mp3$/i.test(f.name) ? await mp3Scan(f).catch(() => ({ min: 0 })) : null, bad = !!mp3 && damaged(mp3);
  if (f !== $("#sFile").files[0]) return; // another file was picked meanwhile
  job = startJob(f, bad || r === "convert", bad ? mp3.min : null);
});
$("#sCancel").addEventListener("click", () => {
  cancelJob();
  $("#sFile").value = ""; $("#sBar").hidden = true; $("#sBtn").disabled = true; $("#sCancel").classList.add("hidden");
  setMsg($("#sFileMsg"), "Upload cancelled. Choose the right file above."); setMsg($("#sMsg"), "");
});
addEventListener("beforeunload", e => { if (job && !job.done && !job.cancelled) { e.preventDefault(); e.returnValue = ""; } });
// photos are checked and turned into JPEG as soon as they are picked (portal/photojpeg.js)
const BADPHOTO = "This file can't be used as a photo. Please choose a JPG or PNG.";
$("#pFiles").addEventListener("change", e => pickPhoto(e.target, t, BADPHOTO));
$("#pCover").addEventListener("change", e => pickPhoto(e.target, t, "This picture can't be read here. Please use a JPG or PNG."));
$("#showList").addEventListener("change", e => { if (e.target.matches("[data-fixphoto]")) pickPhoto(e.target, t, BADPHOTO); });
// optional cover of the show (Dragan 26.12.2026): checked and turned into a JPEG as soon as it is picked
let showCover = null; // promise of the JPEG, null = no cover
const BADCOVER = "This picture can't be read here. Please use a JPG or PNG.";
$("#sCover").addEventListener("change", async () => {
  const f = $("#sCover").files[0], m = $("#sCoverMsg");
  showCover = null; setMsg(m, "");
  if (!f) return;
  const p = showCover = toJpeg(f).then(async j => { const b = await shrink(j, 3000); return b === j ? null : b; }).catch(() => null);
  if (!await p) { if (showCover === p) { showCover = null; $("#sCover").value = ""; setMsg(m, BADCOVER, "err"); } }
});
$("#showForm").addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#sMsg"), btn = $("#sBtn");
  if (!job) return setMsg(msg, "Please choose your audio file.", "err");
  if (!$("#sDate").value) { setMsg(msg, MINE.length ? "Choose your slot…" : "No slots booked yet.", "err"); return $("#sSlot").focus(); }
  const c = updateCount(), photo = $("#pFiles").files[0];
  if (c.at > 20) return setMsg(msg, "Please tag at most 20 artists in your caption.", "err");
  if (c.hash > 5) return setMsg(msg, "Please use at most 5 hashtags in your caption.", "err");
  const plan = postPlan();
  if (plan.err) return setMsg(msg, plan.err, "err");
  const pub = pubPlan();
  if (pub.err) return setMsg(msg, pub.err, "err");
  if (photo && (photo.size > 3e8 || !/^image\//.test(typeOf(photo)))) return setMsg(msg, t('"{name}" is not a photo. Please choose a JPG, PNG or HEIC photo.', { name: photo.name }), "err");
  btn.disabled = true;
  const j = job;
  try {
    let pic = null;
    if (photo) try { pic = await toJpeg(photo); } catch (err) { btn.disabled = false; return setMsg(msg, BADPHOTO, "err"); }
    if (!j.done) setMsg(msg, "Almost there… your show is still uploading, keep this page open.");
    try { await j.promise; } catch (err) { return setMsg(msg, "The audio upload didn't work. Please choose the file again.", "err"); }
    if (j !== job) { btn.disabled = false; return; }
    const caption = $("#sCap").value.trim(), cover = await showCover;
    // the promo photo goes to ISR's promo list (with the caption), so the Instagram post can be prepared from there
    if (photo) {
      setMsg(msg, t("Uploading your photo… {p}%", { p: 0 }));
      const ppath = await upload(`promo/${me.uid}/${Date.now()}-${safeName(pic.name)}`, pic, $("#sBar"), pic.type, p => setMsg(msg, t("Uploading your photo… {p}%", { p: Math.round(p * 100) })));
      await fsM.addDoc(fsM.collection(db, "promo"), {
        uid: me.uid, slug: acc.slug, name: acc.name, caption, instagram: "", showDate: $("#sDate").value, ...(plan.postAt ? { postAt: plan.postAt } : {}),
        files: [{ path: ppath, name: pic.name, type: pic.type }], status: "new", t: fsM.serverTimestamp()
      });
    }
    let coverPath = "";
    if (cover) {
      setMsg(msg, t("Uploading your photo… {p}%", { p: 0 }));
      coverPath = await upload(`promo/${me.uid}/${Date.now()}-cover.jpg`, cover, $("#sBar"), "image/jpeg", p => setMsg(msg, t("Uploading your photo… {p}%", { p: Math.round(p * 100) })));
    }
    await fsM.addDoc(fsM.collection(db, "shows"), {
      uid: me.uid, slug: acc.slug, name: acc.name, title: $("#sTitle").value.trim(), caption, ...(coverPath ? { coverPath } : {}), airDate: $("#sDate").value, airTime: $("#sTime").value, ...(isLate($("#sDate").value) ? { late: true } : {}), ...(plan.postAt ? { postAt: plan.postAt } : {}), ...pub,
      path: j.path, fileName: j.out.name, ...(j.converted ? { converted: true, origName: j.orig } : {}),
      size: j.out.size, status: "new", t: fsM.serverTimestamp()
    });
    job = null;
    const slot = pushSlot($("#sDate").value, $("#sTime").value);
    setMsg(msg, "");
    pickSlot("");
    $("#sFile").value = ""; $("#sTitle").value = ""; $("#sCap").value = ""; $("#pFiles").value = ""; $("#sCover").value = ""; showCover = null; updateCount();
    $("#sWhen").value = ""; $("#sPostDate").value = ""; $("#sPostTime").value = ""; drawPostInfo();
    $("#sMix").checked = $("#sSnd").checked = false; $("#sGenre").value = $("#sDesc").value = $("#sHost").value = ""; drawPubBox();
    $("#sBar").hidden = true; setMsg($("#sFileMsg"), ""); $("#sCancel").classList.add("hidden");
    if (slot) await askPush(slot, true);
    setMsg(msg, "Thanks! Your show arrived at ISR.", "ok");
    return; // stays disabled until the next file is uploaded
  } catch (err) { setMsg(msg, niceError(err), "err"); }
  btn.disabled = false;
});

// show archive as a PayPal subscription (€10 a month, Dragan 13.12.2026): PayPal's subscribe button with ISR's plan and the
// resident's slug as custom_id; scripts/paypal_archive.py checks the subscription with PayPal and unlocks all shows
let archLoaded = false;
async function startArchive() {
  if (archLoaded) return; archLoaded = true;
  const box = $("#archBook"), msg = $("#archMsg"), ref = fsM.doc(db, "archiveSubs", acc.slug);
  try {
    const [conf, mine] = await Promise.all([fsM.getDoc(fsM.doc(db, "public", "paypalArchive")).then(d => d.data() || {}),
                                            fsM.getDoc(ref).then(d => d.data() || null).catch(() => null)]);
    // the two highest residencies include the show archive (Dragan 19.12.2026, scripts/paypal_archive.py ARCHIVE_TIERS)
    if (/^(EMERGING TALENT|RISING STAR)\b/i.test(acc.tier || "")) { box.innerHTML = `<p><b>${t("Included in your residency: all your shows appear on your resident page.")}</b></p>`; return; }
    if (mine?.active) { box.innerHTML = `<p><b>${t("Your show archive is booked ✓")}</b> ${t("All your shows appear on your resident page. You can manage or cancel the subscription in your PayPal account.")}</p>`; return; }
    if (mine?.sub && mine.checkedSub !== mine.sub) { box.innerHTML = `<p><b>${t("Thanks!")}</b> ${t("We are checking your subscription with PayPal. Your archive switches on within a few minutes.")}</p>`; return; }
    if (!conf.clientId || !conf.planId) { box.innerHTML = `<p class="mute small">${t("Booking opens in a few minutes. Please try again later.")}</p>`; return; }
    await new Promise((ok, bad) => { const sc = document.createElement("script"); sc.onload = ok; sc.onerror = bad;
      sc.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(conf.clientId)}&vault=true&intent=subscription&currency=EUR${PAYPAL_LOCALE ? "&locale=" + PAYPAL_LOCALE : ""}`;
      document.head.appendChild(sc); });
    box.innerHTML = `<label for="archPlan">${t("Payment")}</label><select id="archPlan" style="max-width:360px"><option value="m">${t("€9.90 a month")}</option>${conf.planYearId ? `<option value="y">${t("€99 a year (2 months free)")}</option>` : ""}</select>
      <table id="archSum" class="small" style="max-width:360px;width:100%;margin-top:12px;border-collapse:collapse"></table>
      <div id="archPP" style="max-width:360px;margin-top:12px"></div>`;
    // net price, VAT and total of the chosen plan, right before paying (Dragan 13.12.2026); PayPal adds the same VAT
    const eur = x => new Intl.NumberFormat(LOC, { style: "currency", currency: "EUR" }).format(x);
    const sum = () => {
      const y = $("#archPlan").value === "y", net = +(y ? conf.priceYear : conf.price) || (y ? 99 : 9.9), pct = +conf.tax || 0;
      const vat = Math.round(net * pct) / 100, row = (a, b, bold, faint) => `<tr${bold ? ' style="font-weight:700;border-top:1px solid currentColor"' : faint ? ' class="mute" style="font-size:.85em"' : ""}><td style="padding:3px 0">${a}</td><td style="text-align:right">${b}</td></tr>`;
      $("#archSum").innerHTML = row(y ? t("Price per year") : t("Price per month"), eur(net)) + (pct ? row(t("VAT {pct}%", { pct }), eur(vat), false, true) : "") + row(t("Total"), eur(net + vat), true);
    };
    $("#archPlan").addEventListener("change", sum); sum();
    window.paypal.Buttons({
      style: { shape: "pill", label: "subscribe" },
      createSubscription: (data, actions) => actions.subscription.create({ plan_id: $("#archPlan").value === "y" ? conf.planYearId : conf.planId, custom_id: acc.slug }),
      onApprove: async data => {
        try {
          await fsM.setDoc(ref, { uid: me.uid, slug: acc.slug, sub: data.subscriptionID, t: fsM.serverTimestamp() }, { merge: true });
          box.innerHTML = `<p><b>${t("Thanks!")}</b> ${t("Your subscription is in. Your archive switches on within a few minutes.")}</p>`;
        } catch (err) { setMsg(msg, t("Payment done, but we couldn't save it. Please write to residents@ibizastardustradio.com with this id: {id}", { id: data.subscriptionID }), "err"); }
      },
      onError: () => setMsg(msg, "PayPal could not start. Please try again later.", "err")
    }).render("#archPP");
  } catch (err) { box.innerHTML = `<p class="mute">${t("Could not load right now. Please try again later.")}</p>`; }
}
document.querySelector('[data-tab="archive"]').addEventListener("click", () => { if (!GUEST) startArchive(); });
// Fast-Track invitations (resident/referral.js): the link is made the first time the tab is opened
let refMod = null, giftMod = null;
let agencyMod = null;
document.querySelector('[data-tab="agency"]').addEventListener("click", () => { if (!GUEST && !PREVIEW && acc) import("./agency.js?v=5")
  .then(m => { agencyMod = m; return m.startAgency(me, acc); }).catch(err => console.error(err)); });
// mini shop with the resident's own DJ name (resident/merch.js, Dragan 26.12.2026)
let merchMod = null;
function openMerch() {
  if (PREVIEW) { $("#miniShop").classList.add("hidden"); $("#oldShop").classList.remove("hidden"); return; } // former residents: the former shop
  if (!merchMod) { $("#miniShop").classList.remove("hidden"); $("#oldShop").classList.add("hidden"); }
  if (!GUEST && acc) { // how many residents look into the shop (Dragan 01.01.2027): one line a day and browser in ISR's activity log
    const k = "isr-act-shop-" + me.uid, day = new Date().toDateString(); let seen = "";
    try { seen = localStorage.getItem(k); localStorage.setItem(k, day); } catch (e) {}
    if (seen !== day) logActivity("open", "ISR Shop geöffnet");
  }
  if (!GUEST && acc) import("./merch.js?v=31").then(m => { merchMod = m; return m.startMerch(me, acc, unsub); })
    .catch(err => { console.error(err); const p = $("#miniShop p[role=status]"); if (p) p.textContent = t("Could not load right now. Please try again later."); });
}
document.querySelector('[data-tab="merch"]').addEventListener("click", openMerch);
document.querySelector('[data-tab="invite"]').addEventListener("click", () => { if (!GUEST && refMod) refMod.openReferral(); });
document.querySelector('[data-tab="gift"]').addEventListener("click", () => giftMod?.openGift());
// push message for one of the coming shows, paid with PayPal or won on the prize wheel (resident/push.js, Dragan 15.12.2026)
let pushMod = null;
document.querySelector('[data-tab="push"]').addEventListener("click", () => { if (!GUEST) import("./push.js?v=73")
  .then(m => { pushMod = m; m.startPush(me, acc, unsub, MINE); }).catch(err => console.error(err)); });

// Push message advertised inside Mission Control (Dragan 18.12.2026, instead of the two Koalendar emails: after the
// booking and about a week before the show): 1) a question right after a booking (askPush), 2) a button at every coming show in
// "Your booked slots", 3) a banner at the top from 7 days before a show without a push message (can be closed per show).
// 4) a question right after a show upload (askPush, Dragan 25.12.2026).
// Every button opens the tab Push Message with that show already chosen.
let PUSHED = new Map(); // "YYYY-MM-DDTHH" → push of this resident (booked or being checked)
const pushKey = id => id.replace("_", "T");
const NUDGE_DAYS = 7, PUSH_LEAD = 2 * 3600e3; // the push tab only offers shows at least 2 hours away (resident/push.js LEAD)
// start of a show (Ibiza time) as a real moment
const showStart = x => {
  const guess = new Date(`${x.date}T${pad(x.hour)}:00:00Z`);
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Madrid", timeZoneName: "longOffset" }).formatToParts(guess);
  const o = ((p.find(y => y.type === "timeZoneName") || {}).value || "GMT+01:00").match(/([+-])(\d\d):(\d\d)/);
  return guess.getTime() - (o ? (o[1] === "-" ? -1 : 1) * (+o[2] * 60 + +o[3]) * 6e4 : 36e5);
};
const pushable = x => showStart(x) - Date.now() > PUSH_LEAD && !PUSHED.has(pushKey(x.id));
const nudgeOff = id => { try { return localStorage.getItem(`isr-pushnudge-${me?.uid}-${id}`) === "1"; } catch (e) { return false; } };
function watchPushNudge() {
  PUSHED = new Map();
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "pushes"), fsM.where("uid", "==", me.uid)), s => {
    PUSHED = new Map(s.docs.map(d => d.data()).filter(x => x.start && (x.status !== "new" || x.order || x.spin || x.credit)).map(x => [x.start.slice(0, 13), x]));
    showMine();
  }, () => {}));
}
function drawPushNudge() {
  const el = $("#pushNudge"); if (!el) return;
  const x = !GUEST && MINE.find(x => pushable(x) && showStart(x) - Date.now() < NUDGE_DAYS * 864e5 && !nudgeOff(x.id));
  el.classList.toggle("hidden", !x);
  if (!x) { el.innerHTML = ""; return; }
  el.innerHTML = `<p style="margin:0 0 6px"><b>📲 ${t("Your show is coming up: {day}, {hour} (Ibiza time)", { day: esc(dayLabel(x.date)), hour: esc(hourLabel(x.hour)) })}</b></p>
    <p class="mute small" style="margin:0">${t("Boost it with a push message: it goes out to everyone with the Ibiza Stardust Radio app, right when your show starts. With one tap, your show plays inside the app.")}</p>
    <div class="actions"><button type="button" class="btn" data-pushfor="${esc(x.id)}">${t("Book your push message")}</button><button type="button" class="linkbtn" data-nudgeoff="${esc(x.id)}">${t("Not now")}</button></div>`;
}
// right after a booking (residents and guests) and after a show upload, before the confirmation (Dragan 25.12.2026): would
// you like a push message for this slot? The slot or show is already saved when this comes up. Only for a slot that can still get a push (not booked yet, 2 hours ahead).
const pushSlot = (date, time) => MINE.find(x => x.date === date && +x.hour === +time.slice(0, 2) && pushable(x));
function askPush(x, uploaded = false) {
  return new Promise(done => {
    const box = document.createElement("div");
    box.className = "cpop"; box.id = "sPushAsk"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-labelledby", "sPushAskHead");
    box.innerHTML = `<div class="card">${uploaded ? `<p class="msg ok" style="margin:0 0 10px">${t("Upload complete ✓")}</p>` : ""}
      <h3 id="sPushAskHead" style="margin:0 0 8px;line-height:1.3">📲 ${t("Would you like to boost this show with a push message?")}</h3>
      <p style="margin:0 0 8px"><b>${esc(dayLabel(x.date))} · ${esc(hourLabel(x.hour))}</b> ${t("(Ibiza time)")}</p>
      <p class="mute small" style="margin:0 0 8px">${t("Everyone with the Ibiza Stardust Radio app gets your message right when your show starts. With one tap, your show plays inside the app.")}</p>
      <p class="small" style="margin:0 0 14px;min-height:1.4em" data-cost></p>
      <div class="actions"><button type="button" class="btn" data-pushfor="${esc(x.id)}">${t("Book your push message")}</button>
      <button type="button" class="btn ghost" data-no>${t("No, thanks")}</button></div></div>`;
    // a tap next to the box does nothing, so nobody skips the question by accident
    const close = () => { removeEventListener("keydown", esckey); box.remove(); done(); };
    const esckey = e => { if (e.key === "Escape") close(); };
    box.addEventListener("click", e => { if (e.target.closest("[data-pushfor],[data-no]")) close(); }); // data-pushfor: opens the push tab (below)
    addEventListener("keydown", esckey);
    document.body.appendChild(box);
    box.querySelector("[data-pushfor]").focus();
    pushCost().then(s => { box.querySelector("[data-cost]").textContent = s; });
  });
}
// "Your credits: 2" when there are some left, otherwise the price of one push (same sources as resident/push.js)
async function pushCost() {
  const get = (...p) => fsM.getDoc(fsM.doc(db, ...p)).then(d => d.data() || {}, () => ({}));
  const [cred, shop] = await Promise.all([GUEST ? {} : get("pushCredits", me.uid), // guests pay each push once
    get("public", "pushShop")]);
  const open = [...PUSHED.values()].filter(x => x.status === "new" && x.credit && !x.problem).length; // booked, not counted by the server yet
  const n = (+cred.paid || 0) + (+cred.free || 0) - open;
  return n > 0 ? t("Your credits: {n}", { n })
    : `${t("Price per push message")}: ${new Intl.NumberFormat(LOC, { style: "currency", currency: "EUR" }).format(+(shop.packs?.[1] || 11.9))}`;
}
const pushCell = x => PUSHED.has(pushKey(x.id)) ? (PUSHED.get(pushKey(x.id)).problem ? "" : `<span class="pill done">${t("Push message booked ✓")}</span>`)
  : pushable(x) ? `<button type="button" class="btn ghost" data-pushfor="${esc(x.id)}">📲 ${t("Add a push message")}</button>` : "";
document.addEventListener("click", e => {
  const off = e.target.closest("[data-nudgeoff]");
  if (off) { try { localStorage.setItem(`isr-pushnudge-${me?.uid}-${off.dataset.nudgeoff}`, "1"); } catch (err) {} drawPushNudge(); return; }
  const b = e.target.closest("[data-pushfor]"); if (!b) return;
  const key = pushKey(b.dataset.pushfor);
  logActivity("push nudge", key);
  window.plausible?.("Push nudge");
  document.querySelector('[data-tab="push"]').click();
  import("./push.js?v=73").then(m => m.preselect(key)).catch(err => console.error(err));
  document.querySelector('[data-tab="push"]').scrollIntoView({ behavior: "smooth", block: "start" });
});

// book your slot
let SLOTCFG = DEFAULT, BUSY = new Set(), MONTH = null, SEL = null, TAKEN = {}, weekUnsub = null, MINE = [], ALLMINE = [], TIER = "";
// booking profile set by ISR for this resident wins over the Patreon tier; the tier on the login (set by the Patreon
// sync, also for new residents without a page) wins over the one in residents.json
const PLAN = () => planFor(SLOTCFG, acc?.profile, acc?.tier || TIER, acc?.profileBy === "admin");
// extra slots won on the prize wheel (resident/wheel.js; Dragan 18.12.2026: a credit that never expires, booked whenever
// the DJ likes; Dragan 19.12.2026: from the month after the win on). Bookings above the tier's limit in any month since the first win use
// them up; whatever is left can go on top of any month. Same count as scripts/booking_rules.mjs (server limit).
let WINS = [];  // per extra slot won: the first month it can be used for, "YYYY-MM" (resident/wheel.js)
// A guest who became a resident before booking their guest slot gets one extra slot in their tier instead (Dragan 31.12.2026,
// scripts/guest_reminders.py: access/{uid}.guestSlotFrom = first month): the same kind of credit
const CREDITS = () => acc?.guestSlotFrom ? [...WINS, acc.guestSlotFrom] : WINS;
function wheelCredit() {
  const pool = [...CREDITS()].sort(), used = {};
  if (pool.length) {
    const plan = PLAN(), w = perWeek(plan), base = tierMax(SLOTCFG, plan), by = {};
    LIMMINE().forEach(x => { const m = x.date.slice(0, 7); if (m >= pool[0]) (by[m] ||= []).push(x.date); });
    for (const m of Object.keys(by).sort()) {
      const ds = by[m]; let over = 0;
      if (w) { const wk = {}; ds.forEach(d => { wk[mondayOf(d)] = (wk[mondayOf(d)] || 0) + 1; }); over = Object.values(wk).reduce((a, n) => a + Math.max(0, n - w), 0); }
      else if (base) over = Math.max(0, ds.length - base);
      // each booking above the limit uses up the earliest extra slot already usable in that month
      for (; over > 0; over--) { const k = pool.findIndex(a => a <= m); if (k < 0) break; pool.splice(k, 1); used[m] = (used[m] || 0) + 1; }
    }
  }
  return { used, left: pool.length, freeFor: m => pool.filter(a => a <= m).length };
}
const extraFor = month => { const c = wheelCredit(); return (c.used[month] || 0) + c.freeFor(month); };
const maxFor = month => { if (perWeek(PLAN())) return 0; const m = tierMax(SLOTCFG, PLAN()); return m ? m + extraFor(month) : 0; };
// weekly profiles: is the Monday–Sunday week of this date already full? (prize-wheel extra slots still allowed)
const weekFull = date => {
  const w = perWeek(PLAN()); if (!w) return false;
  const inWeek = LIMMINE().filter(m => mondayOf(m.date) === mondayOf(date)).length;
  if (inWeek < w) return false;
  const month = date.slice(0, 7), mine = LIMMINE().filter(m => m.date.slice(0, 7) === month);
  const extra = mine.length - new Set(mine.map(m => mondayOf(m.date))).size;
  return extra >= extraFor(month);
};
// a slot must be at least "notice" days away
const tooSoon = (date, h) => { const n = ibizaNow(), d = tierNotice(SLOTCFG, PLAN()); return `${date}_${pad(h)}` <= `${addDays(n.date, d)}_${pad(n.hour)}`; };
const shortDay = d => new Date(d + "T12:00:00Z").toLocaleDateString(LOC, { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const dayLabel = d => new Date(d + "T12:00:00Z").toLocaleDateString(LOC, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
// the resident's own clock time for an Ibiza hour, only as a hint for DJs abroad (Dragan, 09.12.2026: bold times stay Ibiza time)
function localTime(date, hour) {
  const guess = new Date(`${date}T${pad(hour)}:00:00Z`);
  const ibz = +new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", hourCycle: "h23" }).format(guess);
  const real = new Date(guess.getTime() - ((ibz - hour + 24) % 24) * 3600e3);
  if (Intl.DateTimeFormat().resolvedOptions().timeZone === "Europe/Madrid" || real.getHours() === +hour) return "";
  return t("= {when} your time", { when: real.toLocaleString(LOC, { weekday: "short", hour: "2-digit", minute: "2-digit" }) });
}
const ltHTML = (date, hour) => { const lt = localTime(date, +hour); return lt ? `<br><span class="mute small">${esc(lt)}</span>` : ""; };
function startSlots() {
  MONTH = ibizaNow().date.slice(0, 7);
  // the Patreon tier (from the nightly sync) decides which hours this resident can book
  fetch("../residents.json", { cache: "no-store" }).then(r => r.json()).then(l => { TIER = (l.find(r => r.slug === acc.slug) || {}).tier || ""; watchWeek(); }).catch(() => {});
  // hours already taken in the station's Google Calendar (kept up to date by the calendar sync)
  unsub.push(fsM.onSnapshot(fsM.doc(db, "config", "mixcloud"), d => setHostInvite(d.exists() ? d.data().hostInvite : ""), () => {}));
  unsub.push(fsM.onSnapshot(fsM.doc(db, "config", "busy"), d => { BUSY = new Set(d.exists() ? d.data().hours || [] : []); if (MONTH && $("#bCal").childElementCount) drawCal(); }, () => {}));
  unsub.push(fsM.onSnapshot(fsM.doc(db, "config", "slots"), d => { SLOTCFG = d.exists() ? { ...DEFAULT, ...d.data() } : DEFAULT; watchWeek(); }, () => watchWeek()));
  // bookings in the station calendar that were not made here (Koalendar, fixed slots): calbook/{uid}, from the calendar sync
  unsub.push(fsM.onSnapshot(fsM.doc(db, "calbook", me.uid), d => {
    CALMINE = (d.exists() ? d.data().items || [] : []).map(x => ({ id: `${x.date}_${pad(x.hour)}`, date: x.date, hour: +x.hour, cal: true, fixed: !!x.fixed, guest: !!x.guest }));
    CAL_IN = true; showMine();
  }, () => { CAL_IN = true; showMine(); }));
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "slots"), fsM.where("uid", "==", me.uid)), s => {
    SLOTMINE = s.docs.map(d => ({ id: d.id, ...d.data() })); SLOTS_IN = true;
    showMine();
  }));
  unsub.push(() => weekUnsub && weekUnsub());
}
let SLOTMINE = [], CALMINE = [];
// guest or supporter slots booked before the DJ became a resident (calbook guest: true) are listed, but never count towards the limit
const LIMMINE = () => ALLMINE.filter(x => !x.guest);
function showMine() {
    const own = new Set(SLOTMINE.map(x => `${x.date}_${pad(x.hour)}`));
    ALLMINE = [...SLOTMINE, ...CALMINE.filter(x => !own.has(x.id))];
    MINE = ALLMINE.filter(x => !isPast(x.date, x.hour)).sort((a, b) => a.id < b.id ? -1 : 1);
    // shows of this month that already aired count towards the monthly limit, so they are listed too (greyed out);
    // without them "1 slot this month (2 booked)" stood next to "No slots booked yet" (St:rM, 17.12.2026)
    const month = ibizaNow().date.slice(0, 7);
    const AIRED = ALLMINE.filter(x => isPast(x.date, x.hour) && x.date.slice(0, 7) === month).sort((a, b) => a.id < b.id ? -1 : 1);
    pushMod?.setBooked(MINE);
    // residents with a fixed slot (black in the calendar) don't book: no booking calendar, only their dates (Dragan 15.12.2026)
    $("#bCard").hidden = CALMINE.some(x => x.fixed && !isPast(x.date, x.hour));
    tierInfo();
    $("#bMine").innerHTML = MINE.map((x, i) => { const c = calendarLinks(x.date, x.hour);
      return `<li><b>${esc(dayLabel(x.date))}</b> · ${esc(hourLabel(x.hour))} ${t("(Ibiza time)")}${ltHTML(x.date, x.hour)}
      <div class="actions">${i ? "" : shareButton(x.id)}<a class="btn ghost" href="${esc(c.google)}" target="_blank" rel="noopener">${t("Add to Google Calendar")}</a><a class="btn ghost" href="${esc(c.ics)}" download="isr-show-${esc(x.id)}.ics">${t("Apple / Outlook calendar")}</a>${x.cal ? `<span class="mute small">${t(x.guest ? "Your guest slot" : x.fixed ? "Your fixed slot" : "Booked in Koalendar")}</span>` : isLate(x.date) ? `<span class="mute small">${t("Fixed, the cancel deadline has passed")}</span>` : `<button class="linkbtn" data-unbook="${esc(x.id)}">${t("Cancel")}</button>`}${pushCell(x)}</div></li>`; }).join("") + AIRED.map(x => `<li class="mute"><b>${esc(dayLabel(x.date))}</b> · ${esc(hourLabel(x.hour))} ${t("(Ibiza time)")}<br><span class="small">${t("Already aired")}</span></li>`).join("")
      || `<li class="mute">${t("No slots booked yet.")}</li>`;
    if (MONTH && $("#bCal").childElementCount) drawCal();
    drawPushNudge();
    drawSlotPick();
}
$("#bMine").addEventListener("click", e => { const b = e.target.closest("[data-share]"), x = b && MINE.find(y => y.id === b.dataset.share);
  if (x) openShare(b, { slug: acc.slug, day: dayLabel(x.date), hour: hourLabel(x.hour).replace(/ /g, "") }); });
// month calendar like Koalendar: bookable days highlighted, everything else greyed out
const monthEnd = m => addDays(addDays(m + "-01", 31).slice(0, 7) + "-01", -1);
const lastBookable = () => addDays(ibizaNow().date, 7 * tierAhead(SLOTCFG, PLAN()));
const dayHours = date => date > lastBookable() || date < firstBookable() || isPast(date, 23) ? [] : hoursFor(SLOTCFG, date, PLAN()).filter(h => !tooSoon(date, h));
const freeHours = date => dayHours(date).filter(h => !TAKEN[slotId(date, h)] && !BUSY.has(slotId(date, h)));
function watchWeek() {
  if (weekUnsub) weekUnsub();
  const from = MONTH + "-01", to = monthEnd(MONTH);
  $("#bPrev").disabled = MONTH <= ibizaNow().date.slice(0, 7);
  $("#bNext").disabled = to >= lastBookable();
  $("#bMonth").textContent = new Date(from + "T12:00:00Z").toLocaleDateString(LOC, { timeZone: "UTC", month: "long", year: "numeric" });
  tierInfo();
  weekUnsub = fsM.onSnapshot(fsM.query(fsM.collection(db, "slots"), fsM.where("date", ">=", from), fsM.where("date", "<=", to)), s => {
    TAKEN = Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
    if (!SEL || SEL.slice(0, 7) !== MONTH || !(isOpen(SEL) || hasMine(SEL))) SEL = null;
    drawCal();
  }, err => setMsg($("#bMsg"), niceError(err), "err"));
}
// a day is only highlighted while the resident may still book in it: monthly limit (Patreon tier + prize-wheel extra
// slots) and, for the weekly tiers, the week. Before, days stayed highlighted with the limit used up and only the tap said
// no, so it looked as if one more slot was allowed (St:rM, 17.12.2026)
const monthFull = date => { const m = date.slice(0, 7), max = maxFor(m); return !!max && LIMMINE().filter(x => x.date.slice(0, 7) === m).length >= max; };
const isOpen = date => !monthFull(date) && !weekFull(date) && freeHours(date).length > 0;
const hasMine = date => ALLMINE.some(m => m.date === date && !isPast(m.date, m.hour));
// weekday heads Monday to Sunday in the resident's language (1 Jan 2024 was a Monday)
const DOW = LANG === "en" ? ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
  : [1, 2, 3, 4, 5, 6, 7].map(d => { const s = new Date(Date.UTC(2024, 0, d, 12)).toLocaleDateString(LOC, { timeZone: "UTC", weekday: "short" }).replace(/\./g, ""); return s.charAt(0).toUpperCase() + s.slice(1, 3); });
function drawCal() {
  const from = MONTH + "-01", to = monthEnd(MONTH), lead = (weekday(from) + 6) % 7;
  let html = DOW.map(d => `<div class="dow">${esc(d)}</div>`).join("") + "<div></div>".repeat(lead);
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const open = isOpen(date), mine = hasMine(date), n = +date.slice(8);
    html += `<button type="button" class="d${open ? " open" : ""}${mine ? " has" : ""}${date === SEL ? " sel" : ""}" ${open || mine ? `data-day="${date}"` : "disabled"} aria-label="${esc(dayLabel(date))}${open ? "" : esc(t(", not bookable"))}">${n}</button>`;
  }
  $("#bCal").innerHTML = html;
  drawTimes();
}
function drawTimes() {
  if (!SEL) { $("#bTimes").innerHTML = `<p class="mute small">${t([...document.querySelectorAll("#bCal .d.open")].length ? "Pick one of the highlighted days." : monthFull(MONTH + "-01") ? "All your slots for this month are booked." : "No bookable days this month.")}</p>`; return; }
  const hours = [...new Set([...dayHours(SEL), ...ALLMINE.filter(m => m.date === SEL && !isPast(m.date, m.hour)).map(m => +m.hour)])].sort((a, b) => a - b);
  $("#bTimes").innerHTML = `<div class="day"><h3>${esc(dayLabel(SEL))}</h3><div class="slotpick">${hours.map(h => {
    const id = slotId(SEL, h), tk = TAKEN[id];
    if (tk && tk.uid === me.uid) return isLate(SEL) ? `<button type="button" class="slot mine" disabled>${pad(h)}:00 · ${t("yours ✓")}${ltHTML(SEL, h)}</button>` : `<button type="button" class="slot mine" data-unbook="${id}">${pad(h)}:00 · ${t("yours ✓")}${ltHTML(SEL, h)}</button>`;
    if (tk || BUSY.has(id)) return `<button type="button" class="slot" disabled>${pad(h)}:00${ltHTML(SEL, h)}</button>`;
    return `<button type="button" class="slot" data-book="${id}">${pad(h)}:00${ltHTML(SEL, h)}</button>`;
  }).join("")}</div></div>`;
}
$("#bCal").addEventListener("click", e => { const b = e.target.closest("[data-day]"); if (b) { SEL = b.dataset.day; drawCal(); } });
function tierInfo() {
  const month = ibizaNow().date.slice(0, 7), cr = wheelCredit(), max = maxFor(month) && maxFor(month) - cr.freeFor(month), used = LIMMINE().filter(m => m.date.slice(0, 7) === month).length;
  const nb = cr.left ? tn(cr.left, "{n} extra slot left, book it whenever you like", "{n} extra slots left, book them whenever you like") + (acc?.guestSlotFrom ? "" : " 🎡") : "";
  const pw = perWeek(PLAN()), wUsed = LIMMINE().filter(m => mondayOf(m.date) === mondayOf(ibizaNow().date)).length;
  $("#bTier").textContent = (pw ? t("You can book 1 slot per week ({used} booked this week).", { used: wUsed }) + " " : "") + (max ? tn(max, "You can book {n} slot this month ({used} booked).", "You can book {n} slots this month ({used} booked).", { used }) + " " : "") + (nb ? (acc?.guestSlotFrom ? nb[0].toUpperCase() + nb.slice(1) + "." : t("Prize wheel: {list}.", { list: nb })) + " " : "") + t("Slots can be booked from Tuesday of next week on (Mondays are reserved).");
}
$("#bPrev").addEventListener("click", () => { MONTH = addDays(MONTH + "-01", -1).slice(0, 7); SEL = null; watchWeek(); });
$("#bNext").addEventListener("click", () => { MONTH = addDays(monthEnd(MONTH), 1).slice(0, 7); SEL = null; watchWeek(); });
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-book],[data-unbook]");
  if (!b) return;
  const msg = $("#bMsg");
  if (b.dataset.book) {
    const [date, hour] = b.dataset.book.split("_");
    const month = date.slice(0, 7), max = maxFor(month), used = LIMMINE().filter(m => m.date.slice(0, 7) === month).length;
    if (max && used >= max) return setMsg(msg, tn(max, "You've already booked {used} of {n} slot for {month}. Cancel one first if you'd like a different time.", "You've already booked {used} of {n} slots for {month}. Cancel one first if you'd like a different time.", { used, month: new Date(date + "T12:00:00Z").toLocaleDateString(LOC, { timeZone: "UTC", month: "long" }) }), "err");
    if (weekFull(date)) return setMsg(msg, t("You've already booked a slot in this week. Cancel it first if you'd like a different time."), "err");
    // a booking above the tier's limit uses a prize-wheel extra slot (Dragan 19.12.2026): it comes on top of the regular
    // slots of that month and needs an active residency; scripts/booking_rules.py cancels it if the login gets locked
    const pw = perWeek(PLAN()), base = tierMax(SLOTCFG, PLAN());
    const extra = CREDITS().length > 0 && (pw ? LIMMINE().filter(m => mondayOf(m.date) === mondayOf(date)).length >= pw : !!base && used >= base);
    if (!confirm(t("Book {day}, {hour} (Ibiza time)?", { day: dayLabel(date), hour: hourLabel(hour) }) + (extra ? (acc.guestSlotFrom ? "\n\n" + t("You get one extra slot as a credit that never expires. Book it in Book Your Slot whenever you like, on top of your regular slot that month. It needs an active residency: if your residency ends, a booked extra slot is cancelled.")
      : "\n\n🎡 " + t("This is your extra slot from the prize wheel. It needs an active residency: if your residency ends before this date, the extra slot is cancelled.")) : ""))) return;
    b.disabled = true;
    try {
      await fsM.runTransaction(db, async tx => {
        const ref = fsM.doc(db, "slots", b.dataset.book);
        // the month's booking count goes up in the same write: the server only accepts the slot within the limit
        // (firestore.rules limitOk, scripts/booking_rules.py)
        const cref = fsM.doc(db, "bookcount", `${me.uid}_${month}`);
        const [cur, cnt] = [await tx.get(ref), await tx.get(cref)];
        if (cur.exists()) throw new Error("taken");
        tx.set(ref, { uid: me.uid, slug: acc.slug, name: acc.name, date, hour, t: fsM.serverTimestamp(), ...(extra ? { extra: true } : {}) });
        tx.set(cref, { n: (cnt.exists() ? +cnt.data().n || 0 : 0) + 1, last: b.dataset.book });
      });
      const slot = { id: b.dataset.book, date, hour: +hour };
      setMsg(msg, "");
      if (pushable(slot)) await askPush(slot);
      setMsg(msg, t("Booked: {day}, {hour} ✓", { day: dayLabel(date), hour: hourLabel(hour) }), "ok");
    } catch (err) {
      b.disabled = false;
      setMsg(msg, err.message === "taken" || err.code === "permission-denied" ? "Sorry, someone else just booked this slot. Please pick another one." : niceError(err), "err");
    }
  }
  if (b.dataset.unbook) {
    const [date, hour] = b.dataset.unbook.split("_");
    if (isLate(date)) return setMsg(msg, "This slot can't be cancelled any more: slots can only be cancelled until Sunday midnight (Ibiza time) in the week before. Please write to us in Your Chat if something came up.", "err");
    if (!confirm(t("Cancel your slot on {day}, {hour}?", { day: dayLabel(date), hour: hourLabel(hour) }))) return;
    try {
      // the month's booking count goes down again with the cancellation (only if there is one to lower)
      await fsM.runTransaction(db, async tx => {
        const cref = fsM.doc(db, "bookcount", `${me.uid}_${date.slice(0, 7)}`), cnt = await tx.get(cref);
        tx.delete(fsM.doc(db, "slots", b.dataset.unbook));
        if (cnt.exists() && (+cnt.data().n || 0) > 0) tx.set(cref, { n: +cnt.data().n - 1, last: b.dataset.unbook });
      });
      setMsg(msg, "Slot cancelled.", "ok");
    }
    catch (err) { setMsg(msg, niceError(err), "err"); }
  }
});

let drawShows = () => {}; // set in watchLists, also called by setHostInvite
function watchLists() {
  const mine = c => fsM.query(fsM.collection(db, c), fsM.where("uid", "==", me.uid));
  const sorted = s => s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.t?.seconds || 9e9) - (a.t?.seconds || 9e9));
  let shows = null;
  drawShows = () => {
    if (shows) $("#showList").innerHTML = shows.map(x => `<li><h3>${esc(x.title)} <span class="pill ${STATUS[x.status]?.[1] || ""}">${esc(t(STATUS[x.status]?.[0] || x.status))}</span></h3>
      <div class="mute small">${esc(fmtDate(x.airDate))}${x.airTime ? " · " + esc(x.airTime) : ""}${x.freq ? " · " + esc(t(FREQ[x.freq] || "")) : ""}${x.origName || x.fileName ? " · " + esc(x.origName || x.fileName) : ""}</div>
      <div class="mute small">${t("Instagram promo:")} ${x.postAt && ibizaToDate(...x.postAt.split("T")) ? atHTML(ibizaToDate(...x.postAt.split("T"))) : esc(t("3 days before your show (standard)"))}</div>
      ${x.audioState === "bad" ? `<p class="msg err">${esc(t(DAMAGED, { min: x.audioMin || 0 }))}</p>` : ""}
      ${showPubs(x)}
      ${promoFix(x)}
      ${x.status === "new" ? `<button class="linkbtn" data-del-show="${esc(x.id)}">${t("Delete this upload")}</button>` : ""}</li>`).join("") || `<li class="mute">${t("No shows uploaded yet.")}</li>`;
  };
  unsub.push(fsM.onSnapshot(mine("shows"), s => { shows = sorted(s); drawShows(); }));
  unsub.push(fsM.onSnapshot(mine("publish"), s => {
    PUBS = sorted(s); drawPubs(); drawOldPubs(); drawShows();
  }));
}

// Mixcloud & SoundCloud (Dragan, 10.12.2026): like ISR's old Google Forms, residents ask for a Mixcloud upload, a SoundCloud
// upload or a SoundCloud repost; scripts/archive_drive.py (publish) puts each request into the old form's sheet, where ISR's
// uploader picks it up. The automatic archive uploads (scripts/mixcloud_archive.py) stay unlisted and are separate from this.
const PUBKIND = { mixcloud: "Mixcloud", soundcloud: "SoundCloud", repost: "SoundCloud" };
let PUBS = [];
// two tabs, one form: Mixcloud (upload) and SoundCloud (upload or repost, menu)
let PUBTAB = "mixcloud";
const kindNow = () => PUBTAB === "mixcloud" ? "mixcloud" : $("#pKind").value;
const PUBTEXT = {
  mixcloud: ["Mixcloud", "Would you like a mix on our Mixcloud channel? Send it here and we'll put it online within a few hours. Your DJ name is added to the title for you.", "Your Mixcloud uploads"],
  soundcloud: ["SoundCloud", "Would you like a mix on our SoundCloud channel, or your own SoundCloud set reposted by us? Send it here and we'll take care of it within a few hours. Your DJ name is added to the title for you.", "Your SoundCloud uploads and reposts"] };
const openOn = x => `<a class="linkbtn" href="${esc(x.url)}" target="_blank" rel="noopener">${t("Open on {where}", { where: PUBKIND[x.kind] })}</a>`;
// under a show in "Your uploads": its Mixcloud / SoundCloud ticks, with the link once it is online
function showPubs(x) {
  return ["mixcloud", "soundcloud"].filter(k => x.pub?.[k]).map(k => {
    const p = PUBS.find(q => q.show === x.id && q.kind === k);
    if (p?.url) return `<div>${openOn(p)}</div>${inviteLink(p)}`;
    return x.pubOpen || p ? `<div class="mute small">${PUBKIND[k]}: ${esc(p ? t("Received") : t("goes online after your show has aired"))}</div>` : "";
  }).join("");
}
function drawOldPubs() {
  const old = PUBS.filter(x => !x.show);
  $("#oldPubs").classList.toggle("hidden", !old.length);
  $("#oldPubList").innerHTML = old.map(pubItem).join("");
}
function drawPubs() {
  $("#pubList").innerHTML = PUBS.filter(x => (x.kind === "mixcloud") === (PUBTAB === "mixcloud")).map(pubItem).join("") || `<li class="mute">${t("Nothing sent yet.")}</li>`;
}
function pubItem(x) {
  const st = x.status === "done" ? [t("Online ✓"), "done"] : x.status === "error" ? [t("Please send it again"), ""] : [t("Received"), "new"];
  const what = x.kind === "repost" ? t("Repost on SoundCloud") : t("Upload to {where}", { where: PUBKIND[x.kind] || x.kind });
  return `<li><h3>${esc(x.kind === "repost" ? (x.link || "").replace(/^https:\/\/(www\.|m\.)?/, "").split("?")[0] : x.title)} <span class="pill ${st[1]}">${esc(st[0])}</span></h3>
    <div class="mute small">${esc(what)}${x.host ? ` · ${t("host")}: ${esc(x.host)}${x.hostSeen ? " ✓" : ""}` : ""}${x.t ? " · " + esc(new Date(x.t.seconds * 1000).toLocaleDateString(LOC, { day: "numeric", month: "short", year: "numeric" })) : ""}</div>
    ${x.url ? openOn(x) + inviteLink(x) : ""}
    ${x.status === "new" && !x.sheetRow ? `<button class="linkbtn" data-del-pub="${esc(x.id)}">${t("Delete this request")}</button>` : ""}</li>`;
}
document.querySelectorAll('[data-tab="mixcloud"], [data-tab="soundcloud"]').forEach(b => b.addEventListener("click", () => {
  PUBTAB = b.dataset.tab;
  const panel = document.querySelector(`[data-panel="${PUBTAB}"]`), list = $("#pubList").closest(".card");
  if ($("#pubForm").parentElement !== panel) { panel.append($("#pubForm"), list); setMsg($("#pMsg"), ""); }
  const [h, intro, lh] = PUBTEXT[PUBTAB];
  $("#pHead").textContent = h; $("#pIntro").textContent = t(intro); $("#pListHead").textContent = t(lh);
  $("#pKindBox").classList.toggle("hidden", PUBTAB !== "soundcloud");
  fillPub(); drawPubs();
}));
function fillPub() {
  const kind = kindNow();
  $("#pUp").classList.toggle("hidden", kind === "repost"); $("#pRe").classList.toggle("hidden", kind !== "repost");
  $("#pDesc").maxLength = kind === "soundcloud" ? 4000 : 1000;
  $("#pHostBox").classList.toggle("hidden", kind !== "mixcloud");
}
$("#pIntro").textContent = t(PUBTEXT.mixcloud[1]); fillPub();
// "mixcloud.com/name", "https://www.mixcloud.com/name/" or "@name" → "name"
const mcUser = v => v.trim().replace(/^https?:\/\/(www\.|m\.)?/i, "").replace(/^mixcloud\.com\//i, "").replace(/^@/, "").split(/[/?#]/)[0];
$("#pKind").addEventListener("change", fillPub);
$("#pubForm").addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#pMsg"), btn = $("#pBtn"), kind = kindNow(), base = { uid: me.uid, slug: acc.slug, name: acc.name, kind, status: "new", t: fsM.serverTimestamp() };
  if (!$("#pAired").checked) return setMsg(msg, "We can only present mixes that already aired on Ibiza Stardust Radio. Please tick the box once your show has aired.", "err");
  if (kind === "repost") {
    const link = $("#pLink").value.trim();
    if (!/^https:\/\/(on\.|m\.|www\.)?soundcloud\.com\/.+/.test(link)) return setMsg(msg, "Please paste the link to your set on SoundCloud (https://soundcloud.com/…).", "err");
    btn.disabled = true;
    try { await fsM.addDoc(fsM.collection(db, "publish"), { ...base, link }); $("#pLink").value = ""; $("#pAired").checked = false; setMsg(msg, "Thanks! We'll repost your set within a few hours.", "ok"); }
    catch (err) { setMsg(msg, niceError(err), "err"); }
    btn.disabled = false; return;
  }
  const file = $("#pFile").files[0], cover = $("#pCover").files[0];
  const title = $("#pTitle").value.trim(), genre = cleanGenre($("#pGenre").value), description = $("#pDesc").value.trim();
  if (!file) return setMsg(msg, "Please choose the audio file of your mix.", "err");
  if (!/^audio\//.test(typeOf(file)) || file.size > 1.6e9) return setMsg(msg, t('"{name}" is not an audio file we can take. Please choose an MP3, WAV, AIFF or FLAC up to 1.5 GB.', { name: file.name }), "err");
  if (!title) return setMsg(msg, "Please give your mix a name.", "err");
  if (!genre) return setMsg(msg, "Please add the genre.", "err");
  if (!description) return setMsg(msg, "Please write a description.", "err");
  if (!cover || !/^image\//.test(typeOf(cover))) return setMsg(msg, cover ? t('"{name}" is not a picture. Please choose a JPG or PNG.', { name: cover.name }) : "Please add a cover picture.", "err");
  const host = kind === "mixcloud" ? mcUser($("#pHost").value) : "";
  if (host && !/^[\w.-]{1,60}$/.test(host)) return setMsg(msg, "Please enter only your Mixcloud username, as in mixcloud.com/your-name.", "err");
  btn.disabled = true;
  let pic;
  try { pic = await toJpeg(cover); } catch (err) { btn.disabled = false; return setMsg(msg, "This picture can't be read here. Please use a JPG or PNG.", "err"); }
  try {
    const doc = { ...base, title, genre, description: description.slice(0, $("#pDesc").maxLength), fileName: file.name, ...(host ? { host } : {}) };
    setMsg(msg, t("Uploading your mix… {p}%", { p: 0 }));
    doc.path = await upload(`shows/${me.uid}/${Date.now()}-${safeName(file.name)}`, file, $("#pBar"), typeOf(file), p => setMsg(msg, t("Uploading your mix… {p}%", { p: Math.round(p * 100) })));
    doc.coverPath = await upload(`promo/${me.uid}/${Date.now()}-cover.jpg`, await shrink(pic, 3000), null, "image/jpeg");
    await fsM.addDoc(fsM.collection(db, "publish"), doc);
    setMsg(msg, t("Thanks! Your mix goes on {where} within a few hours. You'll find the link below.", { where: PUBKIND[kind] }), "ok");
    for (const id of ["pFile", "pCover", "pTitle", "pGenre", "pDesc", "pHost"]) $("#" + id).value = "";
    $("#pAired").checked = false;
    $("#pBar").hidden = true;
  } catch (err) { setMsg(msg, niceError(err), "err"); }
  btn.disabled = false;
});
["#pubList", "#oldPubList"].forEach(l => $(l).addEventListener("click", async e => {
  const id = e.target.dataset.delPub; if (!id || !confirm(t("Delete this request?"))) return;
  const x = PUBS.find(p => p.id === id) || {};
  try {
    for (const path of [x.path, x.coverPath]) if (path) await stM.deleteObject(stM.ref(st, path)).catch(() => {});
    await fsM.deleteDoc(fsM.doc(db, "publish", id));
  } catch (err) { alert(niceError(err)); }
}));
// Missing promo parts (19.12.2026): shows sent with the old Google Form have no caption, and some have no usable portrait
// (archive_drive.promotion marks them noPhoto). Their row in "2. Resident Promotion" is already there; what the DJ adds here
// goes into it (promoDirty), so the poster run can make the Instagram post.
function promoFix(x) {
  if (!["new", "form"].includes(x.status) || (x.airDate || "") < ibizaDay() || x.promoDirty) return "";
  const cap = !x.caption, photo = !!x.noPhoto;
  if (!cap && !photo) return "";
  return `<div class="promofix" data-fix="${esc(x.id)}">
    ${cap ? `<p class="msg err">${esc(t("Please add your Instagram caption, so we can promote your show."))}</p>
      <label>${esc(t("Instagram caption"))}</label><textarea data-fixcap maxlength="2200" rows="5"></textarea>` : ""}
    ${photo ? `<p class="msg err">${esc(t("Please add a portrait photo for your Instagram promo."))}</p>` : ""}
    ${photo ? "" : `<label>${esc(t("Your portrait photo for the Instagram promo (optional)"))}</label>`}
    <input type="file" data-fixphoto accept="image/*,.heic">
    <button type="button" data-fixsave="${esc(x.id)}">${esc(t("Save"))}</button><p class="msg" data-fixmsg></p></div>`;
}
async function savePromoFix(id, box) {
  const msg = box.querySelector("[data-fixmsg]"), btn = box.querySelector("[data-fixsave]");
  const capEl = box.querySelector("[data-fixcap]"), photo = box.querySelector("[data-fixphoto]").files[0];
  const caption = capEl ? capEl.value.trim() : null;
  if (capEl && !caption) return setMsg(msg, "Please add your Instagram caption, so we can promote your show.", "err");
  if (caption) {
    const c = countTags(caption);
    if (c.at > 20) return setMsg(msg, "Please tag at most 20 artists in your caption.", "err");
    if (c.hash > 5) return setMsg(msg, "Please use at most 5 hashtags in your caption.", "err");
  }
  if (!capEl && !photo) return setMsg(msg, "Please add a portrait photo for your Instagram promo.", "err");
  if (photo && (photo.size > 3e8 || !/^image\//.test(typeOf(photo)))) return setMsg(msg, t('"{name}" is not a photo. Please choose a JPG, PNG or HEIC photo.', { name: photo.name }), "err");
  btn.disabled = true;
  let pic = null;
  if (photo) try { pic = await toJpeg(photo); } catch (err) { btn.disabled = false; return setMsg(msg, BADPHOTO, "err"); }
  try {
    const d = await fsM.getDoc(fsM.doc(db, "shows", id)), sh = d.data() || {};
    if (photo) {
      setMsg(msg, t("Uploading your photo… {p}%", { p: 0 }));
      const ppath = await upload(`promo/${me.uid}/${Date.now()}-${safeName(pic.name)}`, pic, null, pic.type, p => setMsg(msg, t("Uploading your photo… {p}%", { p: Math.round(p * 100) })));
      await fsM.addDoc(fsM.collection(db, "promo"), {
        uid: me.uid, slug: acc.slug, name: acc.name, caption: caption || sh.caption || "", instagram: "", showDate: sh.airDate,
        files: [{ path: ppath, name: pic.name, type: pic.type }], status: "new", t: fsM.serverTimestamp()
      });
    }
    await fsM.updateDoc(fsM.doc(db, "shows", id), { ...(caption ? { caption } : {}), promoDirty: true });
    setMsg(msg, "Saved ✓", "ok");
  } catch (err) { btn.disabled = false; setMsg(msg, niceError(err), "err"); }
}
$("#showList").addEventListener("click", async e => {
  const fix = e.target.dataset.fixsave;
  if (fix) return savePromoFix(fix, e.target.closest(".promofix"));
  const id = e.target.dataset.delShow; if (!id || !confirm(t("Delete this upload?"))) return;
  try {
    const d = await fsM.getDoc(fsM.doc(db, "shows", id));
    for (const path of [d.data()?.path, d.data()?.coverPath]) if (path) await stM.deleteObject(stM.ref(st, path)).catch(() => {});
    await fsM.deleteDoc(fsM.doc(db, "shows", id));
  } catch (err) { alert(niceError(err)); }
});

// resident page
let pending = null;
// photos (Dragan 16.12.2026): up to 5, each checked on upload; the DJ picks the page photo, posters rotate between all approved
let GAL = [], MAIN = "", OLDPHOTO = "", QUAL = {}, PICKS = {}, HIDDEN = {};
const stOf = u => photoStatus(u, PICKS, QUAL);
function drawGal() {
  const g = $("#gal");
  g.innerHTML = GAL.map((u, i) => {
    const st = stOf(u), main = u === MAIN;
    return `<figure class="${main ? "main" : ""} ${st === "no" ? "no" : ""}"><img src="${esc(u)}" alt="">
      <figcaption>${st === "no" ? `<b style="color:#b00020">${esc(t("Not usable: please choose a sharp portrait with your whole head in the picture."))}</b><br>` : main ? `<b>${esc(t("Page photo"))}</b><br>` : ""}
      ${!main && st !== "no" ? `<button type="button" data-gmain="${i}">${esc(t("Use as page photo"))}</button>` : ""}<button type="button" data-gdel="${i}">${esc(t("Remove"))}</button></figcaption></figure>`;
  }).join("") || (OLDPHOTO ? `<figure class="main"><img src="${esc(OLDPHOTO)}" alt=""><figcaption>${esc(t("Your current page photo"))}</figcaption></figure>` : "");
  if (MAIN && stOf(MAIN) === "no") setMsg($("#gMsg"), t("We can't use your page photo. Please pick another one or upload a new photo."), "err");
  // page hidden until a good photo is in (photo-hidden.json, Dragan 16.12.2026); the site shows it again once the page photo passed
  else if (acc.slug in HIDDEN && !(MAIN && ((["ok", "top"].includes((PICKS?.v || {})[photoId(MAIN)]) && (PICKS?.t?.toMillis?.() || 0) > Date.parse(HIDDEN[acc.slug] || 0))
    || (["ok", "top"].includes(stOf(MAIN)) && +photoId(MAIN) > Date.parse(HIDDEN[acc.slug] || 0))))) setMsg($("#gMsg"), t("Your page is hidden on our website until you add a good photo: a sharp portrait with your face clearly visible."), "err");
  const full = GAL.length >= MAX_PHOTOS;
  $("#galAdd").setAttribute("aria-disabled", full);
  $("#galAdd").textContent = full ? t("5 of 5 photos") : t("+ Add photos");
}
// photos are saved right away (the rest of the page stays as published)
async function savePhotos() {
  if (MAIN && !GAL.includes(MAIN)) MAIN = "";
  if (!MAIN || stOf(MAIN) === "no") MAIN = GAL.find(u => stOf(u) !== "no") || "";
  // page never saved yet: take bio and links as shown in the form (from the site), so nothing gets lost
  const p = pending || (() => {
    const links = {};
    for (const l of LINKS.LIST) { const v = LINKS.clean(l.key, $("#eL-" + l.key).value); if (v) links[l.key] = v; }
    const c = cleanBio($("#eBio").value);
    return { bio: c.bio, links, removed: c.removed.join("\n").slice(0, 3000) };
  })();
  await fsM.setDoc(fsM.doc(db, "pages", acc.slug), { uid: me.uid, slug: acc.slug, name: acc.name, bio: p.bio || "", links: p.links || {},
    photoUrl: MAIN, photos: GAL, removed: p.removed || "", t: fsM.serverTimestamp() });
  pending = { ...p, photoUrl: MAIN, photos: GAL };
  drawGal();
}
const WHY = {
  small: "\"{name}\" is too small. Please upload a bigger photo (at least 1000 pixels wide).",
  noface: "\"{name}\": we can't see a face. Please upload a portrait where your face is clearly visible (no logo, artwork or photo from behind).",
  cut: "\"{name}\": your head is cut off at the top. Please upload a photo with your whole head and some space above it.",
  blurry: "\"{name}\" is blurry. Please upload a sharp photo."
};
$("#eFile").addEventListener("change", async e => {
  const files = [...e.target.files]; e.target.value = "";
  const msg = $("#gMsg"), bad = [];
  if (!files.length) return;
  if (GAL.length + files.length > MAX_PHOTOS) bad.push(t("You can have up to 5 photos. Remove one to add another."));
  const { checkPhoto } = await import("../portal/photocheck.js?v=2");
  $("#galAdd").setAttribute("aria-disabled", true);
  let added = 0;
  for (let f of files.slice(0, MAX_PHOTOS - GAL.length)) {
    if (!/^image\//.test(typeOf(f))) { bad.push(t('"{name}" is not a photo. Please choose a JPG, PNG or HEIC photo.', { name: f.name })); continue; }
    setMsg(msg, t("Checking \"{name}\"…", { name: f.name }));
    try { f = await toJpeg(f); } catch (err) { bad.push(`"${f.name}": ${t(BADPHOTO)}`); continue; }
    const c = await checkPhoto(f).catch(() => ({ ok: true }));
    if (!c.ok) { bad.push(t(WHY[c.reason] || WHY.noface, { name: f.name })); continue; }
    try {
      setMsg(msg, t("Uploading your photo… {p}%", { p: 0 }));
      const blob = await shrink(f, 2400);
      const path = await upload(`photos/${me.uid}/${Date.now()}.jpg`, blob, $("#gBar"), blob.type || "image/jpeg", p => setMsg(msg, t("Uploading your photo… {p}%", { p: Math.round(p * 100) })));
      GAL.push(await stM.getDownloadURL(stM.ref(st, path))); added++;
      await savePhotos();
    } catch (err) { bad.push(niceError(err)); }
  }
  $("#gBar").hidden = true;
  setMsg(msg, bad.length ? bad.join(" ") : added ? tn(added, "Photo added ✓", "{n} photos added ✓") : "", bad.length ? "err" : "ok");
  drawGal();
});
$("#gal").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  const msg = $("#gMsg");
  try {
    if (b.dataset.gmain) { MAIN = GAL[+b.dataset.gmain]; await savePhotos(); setMsg(msg, t("Saved! Your page is updated."), "ok"); }
    if (b.dataset.gdel) {
      if (!confirm(t("Remove this photo?"))) return;
      const u = GAL.splice(+b.dataset.gdel, 1)[0];
      await savePhotos();
      const m = decodeURIComponent((u.split("/o/")[1] || "").split("?")[0]);
      if (m.startsWith(`photos/${me.uid}/`)) await stM.deleteObject(stM.ref(st, m)).catch(() => {});
      setMsg(msg, t("Photo removed."), "ok");
    }
  } catch (err) { setMsg(msg, niceError(err), "err"); }
});
async function loadPage() {
  const all = await residents().catch(() => []);
  const r = all.find(x => x.slug === acc.slug) || { name: acc.name };
  // the page as published (pages/{slug}); changes go live straight away, no approval (Dragan 08.12.2026)
  const pg = await fsM.getDoc(fsM.doc(db, "pages", acc.slug)).catch(() => null);
  pending = pg && pg.exists() ? pg.data() : null;
  seedActivity("pages/" + acc.slug, pending); // the activity log names what changed (photos, bio, links)
  const src = pending || r, links = src.links || {};
  $("#eBio").value = src.bio || "";
  for (const p of LINKS.LIST) $("#eL-" + p.key).value = links[p.key] || "";
  GAL = pagePhotos(pending); MAIN = pending?.photoUrl || GAL[0] || "";
  OLDPHOTO = fbPhoto(r.photoUrl) || (r.photo ? "../" + r.photo : "");
  let signedRule;
  [QUAL, PICKS, HIDDEN, signedRule] = await Promise.all([loadQuality(), loadPicks(acc.slug), fetch("../photo-hidden.json", { cache: "no-store" }).then(r => r.json()).catch(() => ({})),
    fsM.getDoc(fsM.doc(db, "public", "signedin")).then(d => d.exists()).catch(() => false)]);
  // while the website shows only signed-in residents, whatever the photo (Dragan 19.12.2026), this DJ's page is online
  if (signedRule) HIDDEN = {};
  drawGal();
  $("#pageLink").href = "../#dj-" + encodeURIComponent(acc.slug);
}
// house rules (Dragan 08.12.2026): no other radio stations or radio residencies, nothing negative about ISR,
// nothing sexual or insulting. Pages go live without approval; sentences that break a rule are simply left out
// (Dragan 08.12.2026), the rest goes live. The left-out sentences are kept in pages/{slug}.removed for ISR.
function cleanBio(text) {
  const removed = [];
  const bio = String(text || "").trim().split(/(\n+)/).map(par => /^\n+$/.test(par) ? par
    : (par.match(/[\s\S]+?(?:[.!?]+["'”’)]*(?=\s|$)\s*|$)/g) || []).filter(x => {
      if (!x.trim() || !pageRuleHit(x)) return true;
      removed.push(x.trim()); return false;
    }).join("").trim()).join("").replace(/\n{3,}/g, "\n\n").trim();
  return { bio, removed };
}
// link fields from social.js (Instagram, SoundCloud, … Website); each is checked against its platform before sending
const LINKS = window.ISR_LINKS;
$("#eLinks").innerHTML = LINKS.LIST.map(p => `<div><label for="eL-${p.key}">${esc(t(p.label))}</label><input id="eL-${p.key}" maxlength="300"${p.handle ? "" : ' inputmode="url"'} autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${p.handle ? "@" : p.key === "website" ? "yourwebsite.com" : esc(t("Paste your {name} link", { name: p.label }))}"></div>`).join("");
$("#pageForm").addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#eMsg"), btn = $("#eBtn");
  const links = {}, bad = [];
  for (const p of LINKS.LIST) {
    const inp = $("#eL-" + p.key), v = LINKS.clean(p.key, inp.value);
    inp.classList.toggle("bad", v === null); inp.setAttribute("aria-invalid", v === null);
    if (v === null) bad.push(p); else if (v) links[p.key] = v;
  }
  if (bad.length) {
    setMsg(msg, t("Please check:") + " " + bad.map(p => t(p.label) + " " + (p.domains.length ? t("(needs a {domain} link)", { domain: p.domains[0] }) : t("(not a web address)"))).join(", "), "err");
    $("#eL-" + bad[0].key).focus(); return;
  }
  const { bio, removed } = cleanBio($("#eBio").value); // sentences that break the house rules are left out
  btn.disabled = true; setMsg(msg, "Saving…");
  try {
    await fsM.setDoc(fsM.doc(db, "pages", acc.slug), { uid: me.uid, slug: acc.slug, name: acc.name, bio, links, photoUrl: MAIN, photos: GAL, removed: removed.join("\n").slice(0, 3000), t: fsM.serverTimestamp() });
    setMsg(msg, removed.length ? tn(removed.length, "Saved! Your page is updated. We left out one sentence that can't be on your ISR page (other radio stations, or words we don't allow).", "Saved! Your page is updated. We left out {n} sentences that can't be on your ISR page (other radio stations, or words we don't allow).") : "Saved! Your page is updated.", "ok");
    $("#eBar").hidden = true; loadPage();
  } catch (err) { setMsg(msg, niceError(err), "err"); }
  btn.disabled = false;
});
