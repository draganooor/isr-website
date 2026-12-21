// "New in Mission Control" (Dragan 19.12.2026): a small window at login with the new features a resident hasn't seen yet.
// Each entry once per account (communityMembers/{uid}.news = ids already shown; test login: this browser only, until the
// next test reset). Never in the same visit as the big language note: that one always comes first.
// Entries are written and translated by Claude (all 40 languages, never machine-translated at runtime) and only go
// live (live: true) after Dragan's OK. With ?whatsnew=preview in the address, every entry shows, live or not, and nothing is marked as seen.
import { db, fsM, esc } from "./fb.js";

// newest first. { id: "2026-12-20-something", live: false, text: { en: "…", de: "…", …all 40… } }
export const NEWS = [
];

export async function whatsNew({ me, acc, t, LANG }) {
  const preview = new URLSearchParams(location.search).get("whatsnew") === "preview";
  const key = `isr-whatsnew-${me.uid}-${acc.testReset || 0}`;
  const ref = fsM.doc(db, "communityMembers", me.uid);
  let seen = [];
  if (!preview) {
    if (acc.test) { try { seen = JSON.parse(localStorage.getItem(key) || "[]"); } catch (e) {} }
    else {
      seen = await fsM.getDoc(ref).then(d => (d.exists() && d.data().news) || [], () => null); // can't read: don't nag
      if (!seen) return false;
    }
  }
  const list = NEWS.filter(n => (preview || n.live) && !seen.includes(n.id));
  if (!list.length) return false;
  const L = LANG || "en";
  const box = document.createElement("div");
  box.className = "cpop"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true");
  box.innerHTML = `<div class="card"><h3 style="margin:0 0 10px">${esc(t("New in Mission Control"))} ✨</h3>
    ${list.map(n => `<p style="margin:0 0 12px;white-space:pre-line">${esc(n.text[L] || n.text.en)}</p>`).join("")}
    <div class="actions"><button type="button" class="btn" data-close>${esc(t("Got it"))}</button></div></div>`;
  box.addEventListener("click", e => { if (e.target === box || e.target.closest("[data-close]")) box.remove(); });
  document.body.appendChild(box);
  if (preview) return true;
  const ids = list.map(n => n.id);
  if (acc.test) { try { localStorage.setItem(key, JSON.stringify(seen.concat(ids))); } catch (e) {} return true; }
  fsM.setDoc(ref, { slug: acc.slug, name: acc.name, news: fsM.arrayUnion(...ids), t: fsM.serverTimestamp() }, { merge: true }).catch(() => {});
  return true;
}
