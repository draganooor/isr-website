// Likes for past shows (thumbs up with a counter, in the right part of each Mixcloud player on a resident page).
// TEST: only shown with ?layer=1 in the address (index.html, MCLAYER). No account: Firebase anonymous sign-in, one like per
// browser and show. Firestore likes/{show} holds the count "n", likes/{show}/by/{uid} who liked (rules: firestore.rules).
const SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
const KEY = "isr-likes";
const mine = new Set((() => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { return []; } })());
const save = () => { try { localStorage.setItem(KEY, JSON.stringify([...mine])); } catch (e) {} };
const id = k => k.replace(/^\/+|\/+$/g, "").replace(/\//g, "_").slice(0, 300);
const THUMB = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 10v10H4V10zM7 10l4-7c1.4 0 2.3 1 2 2.4L12.4 9H19a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 20H7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
const cfgP = fetch("chat-config.json", { cache: "no-store" }).then(r => r.json());
let fbP = null;
const fb = () => fbP ||= cfgP.then(async c => {
  const [appM, authM, fsM] = await Promise.all(["app", "auth", "firestore"].map(m => import(`${SDK}firebase-${m}.js`)));
  const app = appM.getApps().length ? appM.getApp() : appM.initializeApp(c.firebase);
  return { authM, fsM, auth: authM.getAuth(app), db: fsM.getFirestore(app) };
});
const count = k => cfgP.then(c => fetch(`https://firestore.googleapis.com/v1/projects/${c.firebase.projectId}/databases/(default)/documents/likes/${id(k)}?key=${c.firebase.apiKey}`))
  .then(r => r.ok ? r.json() : null).then(d => +(d && d.fields && d.fields.n && d.fields.n.integerValue) || 0).catch(() => 0);
const paint = (b, n) => {
  const on = mine.has(id(b.dataset.like));
  b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
  b.innerHTML = `${THUMB}<span>${Math.max(0, n)}</span>`; b.dataset.n = Math.max(0, n);
  b.title = on ? "You like this show. Tap to undo." : "Like this show";
};
addEventListener("isr:likes-ui", () => document.querySelectorAll("[data-like]").forEach(b => { paint(b, +b.dataset.n || 0); count(b.dataset.like).then(n => paint(b, n)); }));
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-like]"); if (!b || b.disabled) return;
  const k = id(b.dataset.like), was = mine.has(k), n = +b.dataset.n || 0;
  was ? mine.delete(k) : mine.add(k); save(); paint(b, n + (was ? -1 : 1)); b.disabled = true; // shows the tap right away
  try {
    const f = await fb();
    const user = f.auth.currentUser || (await f.authM.signInAnonymously(f.auth)).user;
    const p = f.fsM.doc(f.db, "likes", k), by = f.fsM.doc(f.db, "likes", k, "by", user.uid);
    const now = await f.fsM.runTransaction(f.db, async t => {
      const ps = await t.get(p), bs = await t.get(by), c = ps.exists() ? ps.data().n || 0 : 0;
      if (bs.exists()) { t.set(p, { n: c - 1 }); t.delete(by); return { n: c - 1, on: false }; }
      t.set(p, { n: c + 1 }); t.set(by, { t: f.fsM.serverTimestamp() }); return { n: c + 1, on: true };
    });
    now.on ? mine.add(k) : mine.delete(k); save(); paint(b, now.n);
  } catch (err) { was ? mine.add(k) : mine.delete(k); save(); paint(b, n); console.warn("like failed", err); }
  b.disabled = false;
});
