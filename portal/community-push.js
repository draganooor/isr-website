// Push notifications for the community chat (Dragan 17.12.2026: web push from Mission Control, no mails).
// Each resident switches notifications on per device (Firebase Cloud Messaging, the same service worker ../push-sw.js
// the listeners' Follow button uses) and chooses per channel what they get:
//   #Announcements  all (default) / off
//   #Resident Chat, #Collab Chat  all messages / only mentions and replies (default) / off
// Stored in communityPush/{uid}: tokens (devices), prefs, texts (channel names and the two titles in the resident's
// Mission Control language, so the server needs no translations), lang. scripts/community_push.py sends them from the
// calendar sync loop within about a minute. iPhone / iPad: web push only works in a website added to the Home Screen
// (iOS 16.4 or newer), so there the panel explains that first.
import { app, db, fsM, esc } from "./fb.js";

const SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
export const DEFAULT = { announcements: "all", general: "mentions", collabs: "mentions", dm: "all" }; // dm: direct messages (21.12.2026)
const ua = navigator.userAgent;
const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
// In the ISR app (../app-bridge.js) push is native: the token goes into the same list with the prefix "app:",
// so scripts/community_push.py sends it as a native notification (no service worker, no Home Screen step).
const APP = window.ISRApp && window.ISRApp.native ? window.ISRApp : null;
const supported = !!APP || ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
let appPerm = "default";
if (APP) window.Capacitor?.Plugins?.FirebaseMessaging?.checkPermissions?.().then(p => { appPerm = p.receive === "prompt" || p.receive === "prompt-with-rationale" ? "default" : p.receive; }).catch(() => {});
const perm = () => APP ? appPerm : Notification.permission;
const iosOld = (() => { const m = ua.match(/OS (\d+)[_.](\d+)/); return ios && m && +m[1] + m[2] / 100 < 16.4; })();

// opts: { me, t, LANG, channels: [{id, label}], bar (element for the one-time hint), pop (dialog box element), onState }
export function startCommunityPush(opts) {
  const { me, t, channels } = opts;
  const ref = fsM.doc(db, "communityPush", me.uid);
  const KEY = `isr-comm-push-${me.uid}`, HIDE = `isr-comm-push-hint-${me.uid}`;
  const local = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
  let doc = null, msgP = null, busy = false;

  const texts = () => ({ announcements: t("Announcements"), general: t("Resident Chat"), collabs: t("Collab Chat"),
    mention: t("{name} mentioned you in #{channel}"), reply: t("{name} replied to you in #{channel}"), dm: t("Message from {name}") });
  const prefs = () => ({ ...DEFAULT, ...(doc?.prefs || {}) });
  const onHere = () => !!local.get(KEY) && supported && perm() === "granted" && (doc?.tokens || []).includes(local.get(KEY));
  const write = extra => fsM.setDoc(ref, { prefs: prefs(), texts: texts(), lang: opts.LANG || "en", t: fsM.serverTimestamp(),
    ...(doc ? {} : { tokens: [] }), ...extra }, { merge: true });

  async function messaging() {
    return msgP || (msgP = (async () => {
      const [msgM, cfg] = await Promise.all([import(`${SDK}firebase-messaging.js`), fetch("../chat-config.json", { cache: "no-store" }).then(r => r.json())]);
      return { msgM, msg: msgM.getMessaging(app), vapidKey: cfg.vapidKey };
    })());
  }
  async function token() {
    if (APP) return "app:" + await APP.token();
    const m = await messaging();
    const reg = await navigator.serviceWorker.register("../push-sw.js");
    await navigator.serviceWorker.ready;
    return m.msgM.getToken(m.msg, { vapidKey: m.vapidKey, serviceWorkerRegistration: reg });
  }
  async function load() {
    try { const d = await fsM.getDoc(ref); doc = d.exists() ? d.data() : null; } catch (e) { doc = null; }
  }

  async function turnOn() {
    const got = APP ? (appPerm = await APP.permission()) : await Notification.requestPermission(); // first, while the tap still counts
    if (got !== "granted") throw new Error(got === "denied" ? "blocked" : "dismissed");
    const tok = await token(), old = local.get(KEY), list = doc?.tokens || [];
    if (old && old !== tok && list.includes(old)) { await fsM.updateDoc(ref, { tokens: fsM.arrayRemove(old), t: fsM.serverTimestamp() }); list.splice(list.indexOf(old), 1); }
    if (!list.includes(tok) && list.length >= 10) await fsM.updateDoc(ref, { tokens: fsM.arrayRemove(list[0]), t: fsM.serverTimestamp() });
    await write({ tokens: fsM.arrayUnion(tok) });
    local.set(KEY, tok); local.set(HIDE, "1");
    window.plausible?.("Community push on");
    await load();
  }
  async function turnOff() {
    const tok = local.get(KEY);
    if (tok && doc) await fsM.updateDoc(ref, { tokens: fsM.arrayRemove(tok), t: fsM.serverTimestamp() });
    local.set(KEY, null); await load();
  }

  // the panel in the community's dialog box
  function panel(note = "", kind = "") {
    const box = opts.pop.querySelector(".card");
    let state;
    if (onHere()) state = `<p class="msg ok">${esc(t("Notifications are on for this device."))}</p><div class="actions"><button type="button" class="btn ghost" data-push="off">${esc(t("Turn off on this device"))}</button></div>`;
    else if (!supported && ios) state = `<p>${esc(iosOld ? t("Notifications on iPhone and iPad need iOS 16.4 or newer. Please update under Settings → General → Software Update.") : t("On iPhone and iPad, notifications only work when Mission Control is on your Home Screen: in Safari tap Share (on newer iPhones in the ··· or ☰ menu), then “Add to Home Screen”. Open Mission Control from your Home Screen, log in once and turn notifications on here."))}</p>`;
    else if (!supported) state = `<p>${esc(t("This browser can't show notifications. Try Chrome, Edge, Firefox or Safari."))}</p>`;
    else if (perm() === "denied") state = `<p class="msg err">${esc(t("Notifications are blocked for this site. Allow them in your browser settings, then try again."))}</p>`;
    else state = `<div class="actions"><button type="button" class="btn" data-push="on">${esc(t("Turn on notifications"))}</button></div>`;
    const p = prefs();
    const opt = (v, l, cur) => `<option value="${v}"${cur === v ? " selected" : ""}>${esc(t(l))}</option>`;
    box.innerHTML = `<h3>🔔 ${esc(t("Notifications"))}</h3>
      <p class="mute small">${esc(t("Get a notification on this device for announcements and when someone mentions you or replies to you."))}</p>
      ${state}
      <div class="cpushprefs">${channels.map(c => `<label><span># ${esc(t(c.label))}</span><select data-pref="${c.id}">${c.isrOnly
        ? opt("all", "All messages", p[c.id]) + opt("off", "Off", p[c.id])
        : opt("all", "All messages", p[c.id]) + opt("mentions", "Only mentions and replies", p[c.id]) + opt("off", "Off", p[c.id])}</select></label>`).join("")}
        <label><span>✉️ ${esc(t("Direct messages"))}</span><select data-pref="dm">${opt("all", "All messages", p.dm) + opt("off", "Off", p.dm)}</select></label></div>
      <p class="msg ${kind}">${esc(note)}</p>
      <div class="actions"><button type="button" class="btn ghost" data-close>${esc(t("Close"))}</button></div>`;
  }
  async function act(fn) {
    if (busy) return; busy = true;
    opts.pop.querySelectorAll("[data-push]").forEach(b => { b.disabled = true; });
    let note = "", kind = "";
    try { await fn(); } catch (err) {
      console.warn("community push", err);
      kind = "err";
      note = err.message === "blocked" ? t("Notifications are blocked for this site. Allow them in your browser settings, then try again.")
        : err.message === "dismissed" ? "" : t("That didn't work. Please try again in a moment.");
    }
    busy = false; panel(note, kind); hint(); opts.onState?.(onHere());
  }
  opts.pop.addEventListener("click", e => {
    const b = e.target.closest("[data-push]"); if (!b) return;
    act(b.dataset.push === "on" ? turnOn : turnOff);
  });
  opts.pop.addEventListener("change", async e => {
    const s = e.target.closest("[data-pref]"); if (!s) return;
    const next = { ...prefs(), [s.dataset.pref]: s.value };
    try { await write({ prefs: next }); doc = { ...(doc || { tokens: [] }), prefs: next }; panel(t("Saved ✓"), "ok"); }
    catch (err) { panel(t("That didn't work. Please try again in a moment."), "err"); }
  });

  // one-time hint above the chat until the resident turns notifications on here or says "Not now"
  function hint() {
    const show = !onHere() && !local.get(HIDE) && (supported ? perm() !== "denied" : ios);
    opts.bar.classList.toggle("hidden", !show);
    if (!show) return;
    opts.bar.innerHTML = `<span>🔔 ${esc(t("Get a notification on this device for announcements and when someone mentions you or replies to you."))}</span>
      <span class="actions"><button type="button" class="btn small" data-hint="on">${esc(t("Turn on notifications"))}</button><button type="button" class="linkbtn" data-hint="no">${esc(t("Not now"))}</button></span>`;
  }
  opts.bar.addEventListener("click", e => {
    const b = e.target.closest("[data-hint]"); if (!b) return;
    if (b.dataset.hint === "no") { local.set(HIDE, "1"); return hint(); }
    if (supported && perm() !== "denied") { open(); act(turnOn); } else open();
  });

  function open() { panel(); opts.pop.classList.remove("hidden"); }

  // keep this device's token fresh (browsers renew it now and then) and the texts in the current language
  load().then(async () => {
    hint(); opts.onState?.(onHere());
    if (!onHere()) return;
    const day = 864e5, k = KEY + "-synced";
    if (Date.now() - (+local.get(k) || 0) < day && doc?.lang === (opts.LANG || "en")) return;
    try {
      const tok = await token(), old = local.get(KEY);
      if (tok !== old) { await fsM.updateDoc(ref, { tokens: fsM.arrayRemove(old), t: fsM.serverTimestamp() }); await write({ tokens: fsM.arrayUnion(tok) }); local.set(KEY, tok); }
      else await write({});
      local.set(k, String(Date.now())); await load(); opts.onState?.(onHere());
    } catch (e) { console.warn("community push", e); }
  });

  return { open };
}

// ISR app: community notifications are switched on by themselves the first time a resident logs into Mission Control in
// the app (resident/app.js, Dragan 21.12.2026), with the usual defaults; they can be changed or turned off with the bell.
export async function enableInApp({ me, t, LANG }) {
  if (!APP) return;
  const ref = fsM.doc(db, "communityPush", me.uid);
  const tok = "app:" + await APP.token();
  const d = await fsM.getDoc(ref), doc = d.exists() ? d.data() : null, list = doc?.tokens || [];
  if (!list.includes(tok)) {
    if (list.length >= 10) await fsM.updateDoc(ref, { tokens: fsM.arrayRemove(list[0]), t: fsM.serverTimestamp() });
    await fsM.setDoc(ref, { prefs: { ...DEFAULT, ...(doc?.prefs || {}) }, lang: LANG || "en", t: fsM.serverTimestamp(), tokens: fsM.arrayUnion(tok),
      texts: { announcements: t("Announcements"), general: t("Resident Chat"), collabs: t("Collab Chat"),
        mention: t("{name} mentioned you in #{channel}"), reply: t("{name} replied to you in #{channel}"), dm: t("Message from {name}") } }, { merge: true });
  }
  try { localStorage.setItem(`isr-comm-push-${me.uid}`, tok); localStorage.setItem(`isr-comm-push-hint-${me.uid}`, "1"); } catch (e) {}
}
