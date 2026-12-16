// Resident area: what listeners wrote in the live chat (and on the #isrlive Instagram post) during each of the DJ's sets.
// Sets and messages live in the Realtime Database written by ../chat.js; Instagram comments come from ../instagram-archive.json.
import { app, $, esc } from "./fb.js";
import { t, tn, LOC } from "../resident/i18n.js?v=21";
const db = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js");
const base = db.getDatabase(app);
const GRACE = 15 * 60000;
const tz = { timeZone: "Europe/Madrid" };
const day = t => new Date(t).toLocaleDateString(LOC, { ...tz, weekday: "short", day: "numeric", month: "short", year: "numeric" });
const hm = t => new Date(t).toLocaleTimeString(LOC, { ...tz, hour: "2-digit", minute: "2-digit" });
const seenKey = slug => "isr-chat-seen-" + slug;
const getSeen = slug => { try { return +localStorage.getItem(seenKey(slug)) || 0; } catch (e) { return 0; } };
const setSeen = (slug, t) => { try { localStorage.setItem(seenKey(slug), String(t)); } catch (e) {} };
const IG = '<svg class="igi" viewBox="0 0 24 24" width="14" height="14" aria-label="Instagram" role="img"><rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="6.5" r="1.3" fill="currentColor"/></svg>';

let off = null;
export function watchChat(slug) {
  if (off) { off(); off = null; }
  const box = $("#chatList"), tab = $("[data-tab=chat]");
  let sets = {}, msgs = {}, ig = [], subs = {};
  const draw = () => {
    const seen = getSeen(slug), list = Object.entries(sets).sort((a, b) => b[1].start - a[1].start);
    let fresh = 0;
    box.innerHTML = list.map(([id, s]) => {
      const end = s.end || s.start + 3 * 3600000;
      const items = [...Object.values(msgs[id] || {}),
        ...ig.filter(c => c.t >= s.start - 5 * 60000 && c.t <= end + GRACE)].sort((a, b) => a.t - b.t);
      const n = items.filter(m => m.t > seen).length; fresh += n;
      return `<li><h3>${esc(day(s.start))} · ${esc(hm(s.start))}${s.end ? "–" + esc(hm(s.end)) : ""}
        <span class="pill">${tn(items.length, "{n} message", "{n} messages")}</span>${n ? `<span class="pill new">${t("{n} new", { n })}</span>` : ""}</h3>
        ${items.length ? `<ul class="msgs">${items.map(m => `<li${m.t > seen ? ' class="fresh"' : ""}>${m.ig ? IG : ""}<b>${esc(m.n)}</b> ${esc(m.m)} <time>${esc(hm(m.t))}</time></li>`).join("")}</ul>`
          : `<p class="mute small">${t("Nobody wrote during this set.")}</p>`}</li>`;
    }).join("") || `<li class="mute">${t("No live sets with chat yet. The chat opens on the website while your show is on air.")}</li>`;
    tab.innerHTML = esc(t("Your Chat")) + (fresh ? `<span class="n" aria-label="${esc(t("{n} new", { n: fresh }))}">${fresh}</span>` : "");
  };
  const q = db.query(db.ref(base, "sets"), db.orderByChild("slug"), db.equalTo(slug));
  const unSets = db.onValue(q, snap => {
    sets = {}; snap.forEach(c => { const v = c.val(); if (v && typeof v.start === "number") sets[c.key] = v; });
    for (const id of Object.keys(sets)) if (!subs[id]) subs[id] = db.onValue(db.ref(base, "chat/" + id), s => {
      msgs[id] = {}; s.forEach(c => { const v = c.val() || {}; if (typeof v.m === "string") msgs[id][c.key] = { n: String(v.n || ""), m: v.m, t: +v.t || 0 }; });
      draw();
    });
    draw();
  }, () => { box.innerHTML = `<li class="mute">${t("The chat archive could not be loaded right now.")}</li>`; });
  fetch("../instagram-archive.json", { cache: "no-store" }).then(r => r.ok ? r.json() : []).then(l => {
    ig = (Array.isArray(l) ? l : []).map(c => ({ n: "@" + String(c.user || "").slice(0, 30), m: String(c.text || "").slice(0, 200), t: Date.parse(c.ts) || 0, ig: true }));
    draw();
  }).catch(() => {});
  // opening the tab marks everything as read (the "new" marks stay visible until the next visit)
  const mark = () => setSeen(slug, Date.now());
  tab.addEventListener("click", mark);
  off = () => { unSets(); Object.values(subs).forEach(f => f()); tab.removeEventListener("click", mark); };
}
export function stopChat() { if (off) { off(); off = null; } }
