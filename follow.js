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
const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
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
    const [appM, authM, fsM, msgM] = await Promise.all(["app", "auth", "firestore", "messaging"].map(m => import(`${SDK}firebase-${m}.js`)));
    const app = appM.getApps().length ? appM.getApp() : appM.initializeApp(cfg.firebase);
    return { authM, fsM, msgM, auth: authM.getAuth(app), db: fsM.getFirestore(app), msg: msgM.getMessaging(app) };
  })());
}

// register this browser for push and store which residents it follows
async function sync() {
  const f = await fb();
  if (!f.auth.currentUser) await f.authM.signInAnonymously(f.auth);
  const reg = await navigator.serviceWorker.register("push-sw.js");
  await navigator.serviceWorker.ready;
  const token = await f.msgM.getToken(f.msg, { vapidKey: cfg.vapidKey, serviceWorkerRegistration: reg });
  const ref = t => f.fsM.doc(f.db, "follows", t), old = store.get(TOKEN);
  if (old && old !== token) await f.fsM.deleteDoc(ref(old)).catch(() => {});
  if (follows.size) await f.fsM.setDoc(ref(token), { token, slugs: [...follows], t: f.fsM.serverTimestamp() });
  else await f.fsM.deleteDoc(ref(token)).catch(() => {});
  store.set(TOKEN, token); store.set(SYNCED, Date.now());
}

// iPhone / iPad: push only works for websites added to the home screen (iOS 16.4 or newer)
function iosHelp(name) {
  let d = document.getElementById("followHelp");
  if (!d) {
    d = document.createElement("dialog"); d.id = "followHelp"; d.className = "fhelp";
    document.body.appendChild(d);
    d.addEventListener("click", e => { if (e.target === d || e.target.closest("[data-close]")) d.close(); });
  }
  d.innerHTML = `<h3>Follow ${name ? name.replace(/[&<>"']/g, "") : "your DJ"} on iPhone</h3>
    <p>On iPhone, push messages only work when Ibiza Stardust Radio is on your home screen. It takes 10 seconds:</p>
    <ol><li>Tap the <b>Share</b> button <span aria-hidden="true">(the square with the arrow)</span> in Safari.</li>
    <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
    <li>Open Ibiza Stardust Radio from your home screen and tap <b>Follow</b> again.</li></ol>
    <p class="mute">No account, no email. You can stop any time.</p>
    <button type="button" data-close>Got it</button>`;
  d.showModal();
}

document.addEventListener("click", async e => {
  const b = e.target.closest("[data-follow]");
  if (!b || !b.dataset.slug || !cfg) return;
  const slug = b.dataset.slug, name = b.dataset.name || "this DJ";
  if (follows.has(slug)) {
    follows.delete(slug); save(); paint();
    sync().catch(() => {});
    return toast(`You no longer follow ${name}.`);
  }
  if (!supported) return ios ? iosHelp(name) : toast("Sorry, this browser can't show push messages. Try Chrome, Edge, Firefox or Safari.");
  b.disabled = true;
  try {
    const perm = await Notification.requestPermission(); // first, while the tap still counts
    if (perm !== "granted") return toast(perm === "denied" ? "Notifications are blocked for this site. Allow them in your browser settings, then tap Follow again." : "Please allow notifications so we can tell you when the next show is on.");
    follows.add(slug); save(); paint();
    await sync();
    toast(`Done! We'll send you a message when ${name} has the next show.`);
  } catch (err) {
    console.warn("follow", err);
    follows.delete(slug); save(); paint();
    toast("That didn't work. Please try again in a moment.");
  } finally { b.disabled = false; }
});

fetch("chat-config.json", { cache: "no-store" }).then(r => r.json()).then(c => {
  cfg = c; paint();
  if (!cfg.vapidKey || !follows.size || !supported) return;
  if (Notification.permission === "denied") { follows.clear(); save(); paint(); return; }
  // keep the push token fresh (browsers renew it now and then)
  if (Notification.permission === "granted" && Date.now() - (store.get(SYNCED) || 0) > 864e5) sync().catch(err => console.warn("follow", err));
}).catch(() => {});
