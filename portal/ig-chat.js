// Residents' Instagram posts in the community chat (Dragan 29.12.2026). For now only in the channel "test", which only ISR
// (admin page) and the permanent test login (access.test) see; the Resident Chat stays as it is until Dragan says so.
//   igSuggest/{uid | "isr"}  items [{id, url, img, cap, user, at}] newest first, written by the server (scripts/ig_suggest.py);
//                            done {post id: true} = shared or "not now", written here
//   message field ig         one of these items, unchanged (firestore.rules compare it), text is then ""
// Reading stays a conversation: a single post is one flat line, several in a row become one row to swipe.
import { db, fsM, esc, fbPhoto } from "./fb.js";

const DE = { newPost: "Dein neuer Post", ask: "Im Chat teilen?", share: "Teilen", no: "Nicht teilen", posts: "{n} Posts von Residents", all: "Alle ansehen",
  less: "Weniger", pick: "Instagram-Post teilen", latest: "Deine letzten Posts. Tippe auf einen, um ihn zu teilen.", none: "Noch keine Posts gefunden.",
  link: "Oder einen Instagram-Link einfügen", bad: "Das ist kein Link zu einem Instagram-Post.", post: "Instagram-Post", open: "In Instagram öffnen", del: "Löschen", shared: "Geteilt ✓" };
const EN = { newPost: "Your new post", ask: "Share it in the chat?", share: "Share", no: "Don't share", posts: "{n} posts from residents", all: "See all",
  less: "Show less", pick: "Share an Instagram post", latest: "Your latest posts. Tap one to share it.", none: "No posts found yet.",
  link: "Or paste an Instagram link", bad: "This is not a link to an Instagram post.", post: "Instagram post", open: "Open in Instagram", del: "Delete", shared: "Shared ✓" };
export const IG = '<svg class="igi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5.5"/><circle cx="12" cy="12" r="4.3"/><circle cx="17.3" cy="6.7" r=".9" fill="currentColor"/></svg>';
const LINK = /^https:\/\/(?:www\.)?instagram\.com\/(?:[A-Za-z0-9._]+\/)?(?:p|reel|reels|tv)\/[A-Za-z0-9_-]+\/?(?:\?\S*)?$/;
const FRESH = 3 * 864e5; // older posts are not suggested any more, they stay in the list behind the Instagram button

// the post of a message: shared with a tap (ig), or just a pasted link
export function igOf(m) {
  if (!m || m.join || m.img) return null;
  if (m.ig && LINK.test(m.ig.url || "")) return m.ig;
  const s = typeof m.text === "string" ? m.text.trim() : "";
  return !m.reply && LINK.test(s) ? { id: "", url: s, img: "", cap: "" } : null;
}

// c: { box (above the text field), key (uid or "isr"), L, pop, share(ig, text), canWrite() }
export function startIg(c) {
  const T = (k, n) => (c.L === "de" ? DE : EN)[k].replace("{n}", n);
  const ref = fsM.doc(db, "igSuggest", c.key);
  let items = [], done = {}, wide = new Set(), on = false, busy = false;
  const good = x => x && LINK.test(x.url || "") && fbPhoto(x.img);
  const stop = fsM.onSnapshot(ref, d => { const v = d.exists() ? d.data() : {}; items = (v.items || []).filter(good); done = v.done || {}; ask(); }, () => {});
  const pic = (ig, cls = "") => fbPhoto(ig.img) ? `<img class="${cls}" src="${esc(ig.img)}" alt="" loading="lazy">` : `<span class="igno ${cls}">${IG}</span>`;
  const line = ig => esc(String(ig.cap || "").replace(/\s+/g, " ").trim().slice(0, 140) || T("open"));

  // ---- the suggestion: the newest own post that is neither shared nor declined ----
  function ask() {
    const x = on && c.canWrite() ? items.find(i => !done[i.id] && Date.now() - Date.parse(i.at) < FRESH) : null;
    c.box.classList.toggle("hidden", !x);
    c.box.innerHTML = !x ? "" : `<div class="igat">${IG}<b>${esc(T("newPost"))}</b></div><div class="igab">${pic(x)}<div><p class="igcap">${line(x)}</p><p><b>${esc(T("ask"))}</b></p></div></div>
      <div class="igbt"><button type="button" class="btn" data-ig-yes="${esc(x.id)}">${esc(T("share"))}</button><button type="button" class="btn ghost" data-ig-no="${esc(x.id)}">${esc(T("no"))}</button></div>`;
  }
  const mark = id => fsM.updateDoc(ref, { ["done." + id]: true });
  async function share(id) {
    const x = items.find(i => i.id === id); if (!x || busy) return false;
    busy = true;
    try { if (!await c.share(x, "")) return false; done = { ...done, [id]: true }; ask(); mark(id).catch(() => {}); return true; }
    finally { busy = false; }
  }
  c.box.addEventListener("click", e => {
    const y = e.target.closest("[data-ig-yes]"), n = e.target.closest("[data-ig-no]");
    if (y) { y.disabled = true; share(y.dataset.igYes).then(ok => { if (!ok) y.disabled = false; }); }
    if (n) { done = { ...done, [n.dataset.igNo]: true }; ask(); mark(n.dataset.igNo).catch(() => {}); }
  });

  // ---- the Instagram button: the latest own posts, or a pasted link ----
  function pick() {
    const card = c.pop.querySelector(".card");
    c.pop.dataset.out = ""; c.pop.dataset.uid = "";
    card.innerHTML = `<h3>${esc(T("pick"))}</h3><p class="mute small">${esc(T(items.length ? "latest" : "none"))}</p>
      <div class="iggrid">${items.map(i => `<button type="button" data-ig-pick="${esc(i.id)}" aria-label="${line(i)}">${pic(i)}</button>`).join("")}</div>
      <form class="iglink"><input type="url" inputmode="url" placeholder="${esc(T("link"))}" aria-label="${esc(T("link"))}"><button class="btn">${esc(T("share"))}</button></form>
      <p class="msg igmsg"></p><div class="actions"><button type="button" class="btn ghost" data-close>${c.L === "de" ? "Schließen" : "Close"}</button></div>`;
    c.pop.classList.remove("hidden");
    const close = () => c.pop.classList.add("hidden");
    card.querySelector(".iggrid").onclick = async e => { const b = e.target.closest("[data-ig-pick]"); if (b && await share(b.dataset.igPick)) close(); };
    card.querySelector(".iglink").onsubmit = async e => {
      e.preventDefault(); const v = card.querySelector(".iglink input").value.trim();
      if (!LINK.test(v)) { const m = card.querySelector(".igmsg"); m.textContent = T("bad"); m.className = "msg err igmsg"; return; }
      if (await c.share(null, v)) close();
    };
  }

  // ---- posts between the messages ----
  // h: { name(m), time(m), can(m) (may delete), check(m), mine }
  const fire = m => { const r = Object.values(m.react || {}), mine = (m.react || {})[c.uid] === "🔥"; return `<button type="button" class="igfire${mine ? " on" : ""}" data-react="🔥" aria-label="🔥 ${r.length}">🔥${r.length ? " " + r.length : ""}</button>`; };
  const row = (m, h) => { const ig = igOf(m); return `<div class="cm igrow${m.chk && m.ok !== true ? " unchecked" : ""}" data-id="${esc(m.id)}">
      <a href="${esc(ig.url)}" target="_blank" rel="noopener nofollow ugc" title="${esc(T("open"))}">${pic(ig)}<span class="igtx"><span class="igwho">${IG}<b>${esc(h.name(m))}</b> <time>${esc(h.time(m))}</time></span><span class="igcap">${line(ig)}</span></span></a>
      ${h.can(m) ? `<button type="button" class="igdel" data-a="del" aria-label="${esc(T("del"))}" title="${esc(T("del"))}">✕</button>` : ""}${fire(m)}${h.check(m)}</div>`; };
  function group(ms, h) {
    if (ms.length === 1) return row(ms[0], h);
    const key = ms[0].id, open = wide.has(key);
    return `<div class="igset"><div class="igsh">${IG}<span>${esc(T("posts", ms.length))}</span><button type="button" class="linkbtn" data-ig-wide="${esc(key)}">${esc(T(open ? "less" : "all"))}</button></div>
      ${open ? ms.map(m => row(m, h)).join("") : `<div class="igsr" data-strip="${esc(key)}">${ms.map(m => { const ig = igOf(m); return `<div class="cm igs" data-id="${esc(m.id)}"><a href="${esc(ig.url)}" target="_blank" rel="noopener nofollow ugc" aria-label="${esc(h.name(m))}: ${line(ig)}">${pic(ig)}<b>${esc(h.name(m))}</b></a>${fire(m)}</div>`; }).join("")}</div>`}</div>`;
  }
  return {
    group, pick, stop,
    toggle(key) { if (!wide.delete(key)) wide.add(key); },
    show(v) { on = v; ask(); },
  };
}
