// Notifications of Mission Control (community chat Dragan 17.12.2026: web push, no mails; in the tab "Settings" Dragan 22.12.2026).
// Everything is ON by default for every resident. Under "Settings" they switch each area on or off:
//   #Announcements, Blackboard (new offers and its group chats), Direct messages, Prize wheel, Your photos, Payment    all (default) / off
//   #Resident Chat, #Collab Chat                                          all (default) / only mentions and replies / off
// A phone or browser only shows notifications after its owner allowed them once, and it may only ask after a tap. So a
// window without "Not now" asks for it when the resident first enters the chat (Dragan 22.12.2026) and points to this tab.
// Whoever says no to the phone's own question, or whose device can't do it, still gets into the chat. Already allowed (e.g.
// for "Follow" on the website): this device is added by itself. "Turn off on this device" is remembered.
// Stored in communityPush/{uid}: tokens (devices), prefs, texts (channel names and the titles in the resident's
// Mission Control language, so the server needs no translations), lang. Sent by scripts/community_push.py (chat, within
// about a minute) and scripts/resident_push.py (prize wheel, photos, payment). iPhone / iPad: web push only works in a
// website added to the Home Screen (iOS 16.4 or newer), so there the tab explains that first.
import { app, db, fsM, esc } from "./fb.js";

const SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
// the same as DEFAULT and prefs_of() in scripts/community_push.py. v: 2 since 22.12.2026; before, "mentions" was the default
// and saved for everybody, so without v it counts as "all". "off" was always the resident's own choice and stays.
export const DEFAULT = { announcements: "all", general: "all", collabs: "all", dm: "all", board: "all", wheel: "all", photo: "all", pay: "all" };
const prefsOf = doc => {
  const p = doc?.prefs || {}, out = { ...DEFAULT, ...p, v: 2 };
  if (!p.v) for (const c of ["general", "collabs"]) if (out[c] === "mentions") out[c] = "all";
  return out;
};
const textsOf = t => ({ announcements: t("Announcements"), general: t("Resident Chat"), collabs: t("Collab Chat"),
  mention: t("{name} mentioned you in #{channel}"), reply: t("{name} replied to you in #{channel}"), dm: t("Message from {name}"),
  board: "Blackboard", join: t("{name} is interested in this offer") });
// [area, label, also "only mentions and replies"]
const AREAS = [["announcements", t => "# " + t("Announcements")], ["general", t => "# " + t("Resident Chat"), true], ["collabs", t => "# " + t("Collab Chat"), true],
  ["board", () => "📌 Blackboard"], ["dm", t => "✉️ " + t("Direct messages")], ["wheel", t => "🎡 " + t("Prize wheel")], ["photo", t => "📷 " + t("Your photos")], ["pay", t => "💳 " + t("Payment")]];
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

// opts: { me, t, LANG, box (card of the tab), tab (its button), chatTab (button of the chat), onState }; returns the function that stops it
export function startNotifications(opts) {
  const { me, t, box, tab, chatTab } = opts;
  const ref = fsM.doc(db, "communityPush", me.uid);
  // KEY: this device's token while it is on. HIDE: this device was switched on or off by hand, never add it by itself.
  // SEEN: the window for devices that can't show notifications (iPhone browser) was shown
  const KEY = `isr-comm-push-${me.uid}`, HIDE = `isr-comm-push-hint-${me.uid}`, SEEN = `isr-comm-push-seen-${me.uid}`;
  const local = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
  let doc = null, loaded = false, msgP = null, busy = false, stopped = false;

  const onHere = () => !!local.get(KEY) && supported && perm() === "granted" && (doc?.tokens || []).includes(local.get(KEY));
  const write = extra => fsM.setDoc(ref, { prefs: prefsOf(doc), texts: textsOf(t), lang: opts.LANG || "en", t: fsM.serverTimestamp(),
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
    const d = await fsM.getDoc(ref); doc = d.exists() ? d.data() : null; loaded = true; // an error must not look like "no choice yet"
  }

  async function turnOn() {
    const got = perm() === "granted" ? "granted" : APP ? (appPerm = await APP.permission()) : await Notification.requestPermission(); // first, while the tap still counts
    if (got !== "granted") throw new Error(got === "denied" ? "blocked" : "dismissed");
    if (!loaded) await load();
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
    if (tok && APP) await fsM.setDoc(fsM.doc(db, "residentPush", me.uid), { tokens: fsM.arrayRemove(tok.slice(4)), lang: opts.LANG || "en", t: fsM.serverTimestamp() }, { merge: true });
    local.set(KEY, null); local.set(HIDE, "1"); await load();
  }

  const iosText = () => iosOld ? t("Notifications on iPhone and iPad need iOS 16.4 or newer. Please update under Settings → General → Software Update.") : t("On iPhone and iPad, notifications only work when Mission Control is on your Home Screen: in Safari tap Share (on newer iPhones in the ··· or ☰ menu), then “Add to Home Screen”. Open Mission Control from your Home Screen, log in once and turn notifications on here.");
  function draw(note = "", kind = "") {
    if (stopped) return;
    let state;
    if (onHere()) state = `<p class="msg ok">${esc(t("Notifications are on for this device."))}</p><div class="actions"><button type="button" class="btn ghost" data-push="off">${esc(t("Turn off on this device"))}</button></div>`;
    else if (!supported && ios) state = `<p>${esc(iosText())}</p>`;
    else if (!supported) state = `<p>${esc(t("This browser can't show notifications. Try Chrome, Edge, Firefox or Safari."))}</p>`;
    else if (perm() === "denied") state = `<p class="msg err">${esc(t("Notifications are blocked for this site. Allow them in your browser settings, then try again."))}</p>`;
    else state = `${perm() === "granted" ? "" : `<p>${esc(t("Your phone or browser needs your permission once. Tap the button and choose “Allow”."))}</p>`}<div class="actions"><button type="button" class="btn" data-push="on">${esc(t("Turn on notifications"))}</button></div>`;
    const p = prefsOf(doc), dis = loaded ? "" : " disabled";
    box.innerHTML = `<h2>🔔 ${esc(t("Notifications"))}</h2>
      <p>${esc(t("All notifications are on automatically. Here you can switch each one on or off yourself."))}</p>
      ${state}
      <div class="nrows">${AREAS.map(([id, label, chat]) => `<label class="nrow"><span>${esc(label(t))}</span><input type="checkbox" role="switch" data-area="${id}"${p[id] === "off" ? "" : " checked"}${dis}></label>${chat && p[id] !== "off"
        ? `<label class="nrow sub"><span>${esc(t("Only mentions and replies"))}</span><input type="checkbox" role="switch" data-only="${id}"${p[id] === "mentions" ? " checked" : ""}${dis}></label>` : ""}`).join("")}</div>
      <p class="msg ${kind}" aria-live="polite">${esc(note)}</p>`;
    box.querySelectorAll("[data-push]").forEach(b => { b.disabled = busy || !loaded; });
    opts.onState?.(onHere());
  }
  async function act(fn) {
    if (busy) return; busy = true;
    box.querySelectorAll("[data-push]").forEach(b => { b.disabled = true; });
    let note = "", kind = "";
    try { await fn(); } catch (err) {
      console.warn("notifications", err);
      if (err.message !== "blocked" && err.message !== "dismissed") { kind = "err"; note = t("That didn't work. Please try again in a moment."); }
    }
    busy = false; draw(note, kind);
  }
  const onClick = e => {
    const b = e.target.closest("[data-push]"); if (b) act(b.dataset.push === "on" ? turnOn : turnOff);
  };
  let saving = Promise.resolve();
  const onChange = e => {
    const s = e.target.closest("[data-area],[data-only]"); if (!s) return;
    const area = s.dataset.area || s.dataset.only, val = s.dataset.only ? (s.checked ? "mentions" : "all") : (s.checked ? "all" : "off");
    const sel = s.dataset.only ? `[data-only="${area}"]` : `[data-area="${area}"]`;
    // one after the other, so two quick taps never overwrite each other
    saving = saving.then(async () => {
      const next = { ...prefsOf(doc), [area]: val };
      try { await write({ prefs: next }); doc = { ...(doc || { tokens: [] }), prefs: next }; draw(t("Saved ✓"), "ok"); }
      catch (err) { console.warn("notifications", err); draw(t("That didn't work. Please try again in a moment."), "err"); }
      box.querySelector(sel)?.focus({ preventScroll: true });
    });
  };
  // window on entering the chat: until the phone's own question is answered, once per visit; on an iPhone browser once
  let gate = null, asked = false;
  const closeGate = () => { gate?.remove(); gate = null; };
  const enterChat = () => {
    if (stopped || gate || asked || APP) return; // the ISR app asks by itself when it starts
    const can = supported && perm() === "default";
    if (!can && !(!supported && ios && !local.get(SEEN))) return;
    asked = true;
    gate = document.createElement("div"); gate.className = "cpop"; gate.setAttribute("role", "dialog"); gate.setAttribute("aria-modal", "true");
    gate.innerHTML = `<div class="card"><h3>🔔 ${esc(t("Notifications"))}</h3>
      <p>${esc(can ? t("Your phone or browser needs your permission once. Tap the button and choose “Allow”.") : iosText())}</p>
      <p class="mute small">${esc(t("You can manage your notifications at any time under “{tab}”.", { tab: `${t("Settings")} › ${t("Notifications")}` }))}</p>
      <div class="actions"><button type="button" class="btn">${esc(can ? t("Turn on notifications") : t("Got it"))}</button></div></div>`;
    document.body.append(gate);
    const btn = gate.querySelector("button"); btn.focus();
    btn.addEventListener("click", async () => {
      if (!can) { local.set(SEEN, "1"); return closeGate(); }
      btn.disabled = true;
      // some browsers only show a small icon and never answer: nobody stays locked out of the chat
      const wait = setTimeout(closeGate, 15000);
      let got = "default";
      try { got = await Notification.requestPermission(); } catch (e) { console.warn("notifications", e); }
      clearTimeout(wait); closeGate();
      if (got === "granted") act(turnOn); else draw();
    });
  };
  const onTab = () => draw();
  box.addEventListener("click", onClick); box.addEventListener("change", onChange);
  tab.addEventListener("click", onTab); chatTab.addEventListener("click", enterChat);
  if (chatTab.getAttribute("aria-selected") === "true") enterChat();

  draw();
  load().then(async () => {
    draw();
    if (stopped || busy || !supported || perm() !== "granted") return;
    if (!onHere()) { // allowed already, or the server dropped an old token: add this device, unless it was switched off here
      if (!APP && (local.get(KEY) || !local.get(HIDE))) act(turnOn);
      return;
    }
    // keep this device's token fresh (browsers renew it now and then) and the texts in the current language
    const day = 864e5, k = KEY + "-synced";
    if (doc?.prefs?.v && Date.now() - (+local.get(k) || 0) < day && doc?.lang === (opts.LANG || "en")) return;
    try {
      const tok = await token(), old = local.get(KEY);
      if (tok !== old) { await fsM.updateDoc(ref, { tokens: fsM.arrayRemove(old), t: fsM.serverTimestamp() }); await write({ tokens: fsM.arrayUnion(tok) }); local.set(KEY, tok); }
      else await write({});
      local.set(k, String(Date.now())); await load(); draw();
    } catch (e) { console.warn("notifications", e); }
  }).catch(e => { console.warn("notifications", e); draw(t("That didn't work. Please try again in a moment."), "err"); });

  return () => {
    stopped = true;
    box.removeEventListener("click", onClick); box.removeEventListener("change", onChange);
    tab.removeEventListener("click", onTab); chatTab.removeEventListener("click", enterChat); closeGate();
  };
}

// ISR app: community notifications are switched on by themselves the first time a resident logs into Mission Control in
// the app (resident/app.js, Dragan 21.12.2026), with the usual defaults; they can be changed or turned off under "Settings".
export async function enableInApp({ me, t, LANG }) {
  if (!APP) return;
  const ref = fsM.doc(db, "communityPush", me.uid);
  const tok = "app:" + await APP.token();
  const d = await fsM.getDoc(ref), doc = d.exists() ? d.data() : null, list = doc?.tokens || [];
  if (!list.includes(tok)) {
    if (list.length >= 10) await fsM.updateDoc(ref, { tokens: fsM.arrayRemove(list[0]), t: fsM.serverTimestamp() });
    await fsM.setDoc(ref, { prefs: prefsOf(doc), lang: LANG || "en", t: fsM.serverTimestamp(), tokens: fsM.arrayUnion(tok), texts: textsOf(t) }, { merge: true });
  }
  try { localStorage.setItem(`isr-comm-push-${me.uid}`, tok); localStorage.setItem(`isr-comm-push-hint-${me.uid}`, "1"); } catch (e) {}
}
