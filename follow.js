// "Follow" a resident: listeners get a push message (Web Push through Firebase Cloud Messaging) when the
// resident's show is announced for the week and again when it starts. No account, no email.
// The follow list lives in this browser (localStorage) and in Firestore follows/{push token};
// the "Followers" GitHub Action (scripts/notify_followers.py) sends the messages.
// Buttons: any element with data-follow; index.html fills data-slug and data-name and fires "isr:follow-ui".
// Stays hidden until chat-config.json has a "vapidKey" (Firebase console → Cloud Messaging → Web Push certificates).
const SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
const LIST = "isr-follows", TOKEN = "isr-push-token", SYNCED = "isr-push-synced";
const store = {
  get: k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
const follows = new Set(store.get(LIST) || []);
const save = () => store.set(LIST, [...follows]);
const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
// In the ISR app (app-bridge.js) push is native: no service worker, no "add to home screen" guide.
const APP = window.ISRApp && window.ISRApp.native ? window.ISRApp : null;
const supported = !!APP || ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
let cfg = null, fbP = null;

const toast = m => { const t = document.getElementById("toast"); if (!t) return; t.textContent = m; t.classList.add("on"); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("on"), 5000); };
const BELL = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z M10 20a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';

function paint() {
  const on = !!(cfg && cfg.vapidKey) && (supported || ios);
  document.querySelectorAll("[data-follow]").forEach(b => {
    const slug = b.dataset.slug, f = follows.has(slug);
    b.hidden = !on || !slug;
    b.classList.toggle("on", f);
    b.setAttribute("aria-pressed", f);
    b.innerHTML = f ? `${BELL}<span>Following</span>` : `${BELL}<span>Follow</span>`;
    b.title = f ? `You get a push message when ${b.dataset.name || "this DJ"} has a show. Tap to stop.` : `Get a push message when ${b.dataset.name || "this DJ"} has the next show`;
  });
}
addEventListener("isr:follow-ui", paint);

function fb() {
  return fbP || (fbP = (async () => {
    const mods = APP ? ["app", "auth", "firestore"] : ["app", "auth", "firestore", "messaging"]; // app: native push, no web messaging
    const [appM, authM, fsM, msgM] = await Promise.all(mods.map(m => import(`${SDK}firebase-${m}.js`)));
    const app = appM.getApps().length ? appM.getApp() : appM.initializeApp(cfg.firebase);
    return { authM, fsM, msgM, auth: authM.getAuth(app), db: fsM.getFirestore(app), msg: msgM ? msgM.getMessaging(app) : null };
  })());
}

// register this browser for push and store which residents it follows
async function sync() {
  const f = await fb();
  if (!f.auth.currentUser) await f.authM.signInAnonymously(f.auth);
  const token = APP ? await APP.token() : await webToken(f);
  const ref = t => f.fsM.doc(f.db, "follows", t), old = store.get(TOKEN);
  if (old && old !== token) await f.fsM.deleteDoc(ref(old)).catch(() => {});
  // app: true = native app token, scripts/notify_followers.py then sends a native notification
  if (follows.size) await f.fsM.setDoc(ref(token), { token, slugs: [...follows], t: f.fsM.serverTimestamp(), ...(APP ? { app: true } : {}) });
  else await f.fsM.deleteDoc(ref(token)).catch(() => {});
  store.set(TOKEN, token); store.set(SYNCED, Date.now());
}
async function webToken(f) {
  const reg = await navigator.serviceWorker.register("push-sw.js");
  await navigator.serviceWorker.ready;
  return f.msgM.getToken(f.msg, { vapidKey: cfg.vapidKey, serviceWorkerRegistration: reg });
}

// iPhone / iPad: push only works for websites added to the home screen (iOS 16.4 or newer).
// A website can't add itself and the share sheet a page can open (navigator.share) has no "Add to Home Screen",
// so a tap on Follow shows a short picture guide to Safari's own menu. The DJ is kept in the address (?follow=slug),
// which the home screen icon opens, and the first start from there asks for notifications with one tap.
const standalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const PENDING = "isr-follow-pending", ASKED = "isr-follow-asked";
const esc = s => String(s || "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function iosInfo() {
  const ua = navigator.userAgent, os = ua.match(/OS (\d+)[_.](\d+)/), saf = ua.match(/Version\/(\d+)/);
  const v = os ? +os[1] + os[2] / 100 : 0;
  const app = /CriOS/.test(ua) ? "chrome" : /FxiOS/.test(ua) ? "firefox" : /EdgiOS/.test(ua) ? "edge"
    : /Instagram|FBAN|FBAV|FB_IAB|Line\/|TikTok|musical_ly|GSA\//.test(ua) ? "inapp" : "safari";
  // Safari 26 freezes "OS 18_6" in its user agent, its "Version/26" tells the real version
  const major = app === "safari" && saf ? Math.max(+saf[1], Math.floor(v)) : Math.floor(v);
  return { app, old: v && v < 16.4, major, ipad: /iPad/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) };
}
const SHARE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const MENU_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" class="ii" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const ADD_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
function dialog() {
  let d = document.getElementById("followHelp");
  if (!d) {
    d = document.createElement("dialog"); d.id = "followHelp"; d.className = "fhelp";
    document.body.appendChild(d);
    d.addEventListener("click", e => { if (e.target === d || e.target.closest("[data-close]")) d.close(); });
  }
  return d;
}
function iosHelp(slug, name) {
  const d = dialog(), i = iosInfo(), who = esc(name || "your DJ");
  const row = (icon, text, hi) => `<div class="frow${hi ? " hi" : ""}"><span>${text}</span>${icon}</div>`;
  let body;
  if (i.old) {
    body = `<p>On iPhone and iPad, push messages need iOS 16.4 or newer. Please update your ${i.ipad ? "iPad" : "iPhone"} under <b>Settings → General → Software Update</b>, then tap <b>Follow</b> again.</p>`;
  } else if (i.app === "inapp" || i.app === "firefox") {
    body = `<p>This browser can't add websites to your home screen. Please open this page in <b>Safari</b>${i.app === "inapp" ? " (tap <b>•••</b> and <b>Open in browser</b>)" : ""} and tap <b>Follow</b> there.</p>`;
  } else {
    // remember the DJ in the address the home screen icon will open
    try { const u = new URL(location.href); u.searchParams.set("follow", slug); history.replaceState(history.state, "", u); } catch (e) {}
    try { localStorage.setItem(PENDING, JSON.stringify({ slug, name, t: Date.now() })); } catch (e) {}
    const first = i.app === "safari" && i.major >= 26
      ? `<li>Tap the menu button ${MENU_ICON} in the address bar${i.ipad ? "" : " (or <b>•••</b>)"}, then <b>Share</b>.</li>`
      : i.app === "safari"
        ? `<li>Tap the <b>Share</b> button ${SHARE_ICON.replace('width="20" height="20"', 'width="16" height="16" class="ii"')} ${i.ipad ? "at the top" : "at the bottom of Safari"}.</li>`
        : `<li>Tap the <b>Share</b> button ${SHARE_ICON.replace('width="20" height="20"', 'width="16" height="16" class="ii"')} next to the address bar.</li>`;
    body = `<p>On ${i.ipad ? "iPad" : "iPhone"}, push messages only work when Ibiza Stardust Radio is on your home screen. It takes 10 seconds:</p>
    <ol>${first}
    <li>Scroll down a little${i.major >= 26 ? " (or tap <b>View More</b>)" : ""} and choose <b>Add to Home Screen</b>.
      <div class="fpic">${row(SHARE_ICON, "Copy", 0)}${row(ADD_ICON, "Add to Home Screen", 1)}</div></li>
    <li>Tap <b>Add</b>${i.major >= 26 ? " (leave <b>Open as Web App</b> switched on)" : ""}.
      <div class="fpic fbar"><span>Cancel</span><b>Add to Home Screen</b><span class="hi">Add</span></div></li>
    <li>Open <b>ISR</b> from your home screen and tap <b>Allow</b>. Done: you follow ${who}.</li></ol>
    ${i.app === "safari" && !i.ipad ? `<div class="farrow${i.major >= 26 ? " r" : ""}" aria-hidden="true">↓</div>` : ""}`;
  }
  d.innerHTML = `<h3>Follow ${who} on ${i.ipad ? "iPad" : "iPhone"}</h3>${body}
    <p class="mute">No account, no email. You can stop any time.</p>
    <button type="button" data-close>Got it</button>`;
  d.showModal(); d.scrollTop = 0;
}

// first start from the home screen: one tap allows notifications and finishes the follow
function finishPending() {
  if (APP || !standalone || !supported || Notification.permission === "denied") return;
  let p = null;
  try { const q = new URL(location.href).searchParams.get("follow"); if (q) p = { slug: q }; } catch (e) {}
  if (!p) p = store.get(PENDING);
  if (!p || !p.slug || follows.has(p.slug)) return;
  const asked = store.get(ASKED) || [];
  if (asked.includes(p.slug)) return; // asked once already: the Follow button still works
  store.set(ASKED, asked.concat(p.slug));
  const btn = document.querySelector(`[data-follow][data-slug="${CSS.escape(p.slug)}"]`);
  const name = (btn && btn.dataset.name) || (store.get(PENDING) || {}).name || "your DJ";
  const d = dialog();
  d.innerHTML = `<h3>Almost done</h3><p>Allow notifications and we'll tell you when <b>${esc(name)}</b> has the next show.</p>
    <button type="button" id="fAllow">Allow notifications</button><button type="button" class="fsec" data-close>Not now</button>`;
  d.querySelector("#fAllow").addEventListener("click", () => { d.close(); follow(p.slug, name, btn); });
  d.showModal();
}

async function follow(slug, name, b) {
  if (b) b.disabled = true;
  try {
    const perm = APP ? await APP.permission() : await Notification.requestPermission(); // first, while the tap still counts
    if (perm !== "granted") return toast(perm === "denied" ? (APP ? "Notifications are off for the ISR app. Switch them on in your phone's settings, then tap Follow again." : "Notifications are blocked for this site. Allow them in your browser settings, then tap Follow again.") : "Please allow notifications so we can tell you when the next show is on.");
    follows.add(slug); save(); paint(); window.plausible?.("Follow", { props: { dj: slug } });
    try { localStorage.removeItem(PENDING); } catch (e) {}
    await sync();
    toast(`Done! We'll send you a message when ${name} has the next show.`);
  } catch (err) {
    console.warn("follow", err);
    follows.delete(slug); save(); paint();
    toast("That didn't work. Please try again in a moment.");
  } finally { if (b) b.disabled = false; }
}

document.addEventListener("click", e => {
  const b = e.target.closest("[data-follow]");
  if (!b || !b.dataset.slug || !cfg) return;
  const slug = b.dataset.slug, name = b.dataset.name || "this DJ";
  if (follows.has(slug)) {
    follows.delete(slug); save(); paint();
    sync().catch(() => {});
    return toast(`You no longer follow ${name}.`);
  }
  if (!supported) return ios ? iosHelp(slug, name) : toast("Sorry, this browser can't show push messages. Try Chrome, Edge, Firefox or Safari.");
  follow(slug, name, b);
});

fetch("chat-config.json", { cache: "no-store" }).then(r => r.json()).then(c => {
  cfg = c; paint();
  if (cfg.vapidKey) setTimeout(finishPending, 600); // after the page has filled in the DJ's name
  if (!cfg.vapidKey || !follows.size || !supported) return;
  if (APP) { if (Date.now() - (store.get(SYNCED) || 0) > 864e5) sync().catch(err => console.warn("follow", err)); return; }
  if (Notification.permission === "denied") { follows.clear(); save(); paint(); return; }
  // keep the push token fresh (browsers renew it now and then)
  if (Notification.permission === "granted" && Date.now() - (store.get(SYNCED) || 0) > 864e5) sync().catch(err => console.warn("follow", err));
}).catch(() => {});
