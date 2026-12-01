// Shared helpers for a set's reactions: website chat (Realtime Database, written by ../chat.js) plus the comments on the
// #isrlive Instagram post written during the set (../instagram-archive.json). No Firebase imports, so the public recap page,
// the resident inbox, the admin page and the GitHub Action (scripts/send-recaps.mjs) all use the same rules.
export const GRACE = 15 * 60000;          // the chat stays open 15 minutes after the show
export const RECAP_DAYS = 30;             // a guest's recap page stays open this long after the set
export const setEnd = s => s.end || s.start + 3 * 3600000;
export const inWindow = (s, t) => t >= s.start - 5 * 60000 && t <= setEnd(s) + GRACE;
export const recapOpen = (s, now = Date.now()) => now < s.start + RECAP_DAYS * 86400000;

export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const slugify = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
export const validSetId = id => typeof id === "string" && /^[a-z0-9-]+__[0-9]+$/.test(id);

// moderation: the same word list as the live chat and the Instagram fetcher
let BAD = [];
const norm = s => String(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/[0@]/g, "o").replace(/[1!|]/g, "i").replace(/3/g, "e").replace(/4/g, "a").replace(/[5$]/g, "s").replace(/7/g, "t");
export const setWords = words => { BAD = (words || []).map(w => norm(w).replace(/[^a-z]/g, "")).filter(w => w.length > 2); };
export const isBad = s => { const n = norm(s), flat = n.replace(/[^a-z]/g, ""); return BAD.some(w => w.length > 4 ? flat.includes(w) : new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(n)); };
export const hasLink = s => /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|de|io|ly|me|ru|xyz|top|info|biz|link|click)\b)/i.test(s);
export const clean = m => m && typeof m.m === "string" && m.m.trim() && !isBad(m.m) && !isBad(m.n) && !hasLink(m.m);

// raw database values -> {id, n, m, t, src}
export const chatItems = obj => Object.entries(obj || {}).map(([id, v]) => v && typeof v.m === "string"
  ? { id, n: String(v.n || "").slice(0, 30), m: v.m.slice(0, 200), t: +v.t || 0, src: "chat" } : null).filter(clean);
export const igItems = list => (Array.isArray(list) ? list : []).map(c => c && c.text
  ? { id: "ig" + c.id, n: "@" + String(c.user || "").slice(0, 30), m: String(c.text).slice(0, 200), t: Date.parse(c.ts) || 0, src: "ig" } : null).filter(clean);

// everything listeners wrote about one set, oldest first
export const setItems = (s, chat, ig) => [...chat, ...ig.filter(c => inWindow(s, c.t))].sort((a, b) => a.t - b.t);

// the messages worth showing first: the ones with the most words in them (emoji-only cheers count less)
export function highlights(items, k = 3) {
  const score = m => m.m.replace(/[^\p{L}\p{N}\s]/gu, "").trim().split(/\s+/).filter(Boolean).length * 10 + Math.min(m.m.length, 120) / 12;
  const seen = new Set();
  return [...items].sort((a, b) => score(b) - score(a)).filter(m => { const key = m.m.toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, k);
}
export const people = items => new Set(items.map(m => m.n.toLowerCase())).size;
export function stats(items) {
  return { total: items.length, people: people(items), chat: items.filter(m => m.src === "chat").length, ig: items.filter(m => m.src === "ig").length };
}

const tz = { timeZone: "Europe/Madrid" };
export const fmtDay = t => new Date(t).toLocaleDateString("en-GB", { ...tz, weekday: "short", day: "numeric", month: "short", year: "numeric" });
export const fmtHM = t => new Date(t).toLocaleTimeString("en-GB", { ...tz, hour: "2-digit", minute: "2-digit" });
export const plural = (n, one, many = one + "s") => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

export const ICON = {
  ig: '<svg class="src" viewBox="0 0 24 24" width="14" height="14" aria-label="Instagram" role="img"><rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="6.5" r="1.3" fill="currentColor"/></svg>',
  chat: '<svg class="src" viewBox="0 0 24 24" width="14" height="14" aria-label="Website chat" role="img"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  site: '<svg class="src" viewBox="0 0 24 24" width="14" height="14" aria-label="Message from your page" role="img"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="m3 7 9 6 9-6" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
};
