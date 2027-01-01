// Community chat for paying residents (Dragan 15.12.2026): replaces the Instagram group chat of the residents.
// Shown in Mission Control (resident/app.js, tab "Community") and on the admin page (admin/app.js, tab "Community"),
// where ISR can post announcements, pin messages, delete any message and mute or block a resident.
//
// Firestore (rules in firestore.rules, "community"):
//   community/{channel}/msgs/{id}  one message: uid, slug, name, text, t, reply {id, name, text}, react {uid: emoji},
//                                  edited, pinned (ISR only), isr (written by ISR)
//   communityMeta/last              time of the newest message per channel, for the unread mark on the tab (1 read per login)
//   communityMembers/{uid}          residents who opened the community (also the ones without a public page)
//   communityMod/{uid}              muteUntil / banned, set by ISR on the admin page
//   communityBlocked/{id}           messages that broke the house rules (portal/rules.js) and were not posted; only ISR sees them
// Access: only active logins (access/{uid} not disabled), so whoever stops paying loses access automatically and gets it
// back when they return. DJs' own words are never changed. Translations (Dragan 19.12.2026: everyone reads the whole chat in
// the language chosen in Mission Control, announcements too): scripts/community_translate.py (Claude, in the sync loop) adds
//   tr {language code: text}, trLang (language of the post), trSrc (the text that was translated)
// to each message. A post (not your own) in another language than the reader's simply shows the translation, no hint and no
// "show original" (Dragan 19.12.: everyone writes and reads in their own language); the stored text stays exactly as written.
// After an edit the translation counts only once trSrc matches the new text again (about a minute later).
//
// Photos (Dragan 19.12.2026): residents can post a photo in Resident Chat and Collab Chat (not in Announcements, ISR can
// everywhere). The browser makes it smaller first (longest side 1600 px, JPEG), then it goes to Firebase Storage
// community/{channel}/{uid}/{file} (storage.rules) and the message gets
//   img    {path, url, w, h}; text may then be "" (a photo without words). Deleting the message also deletes the file.
//
// Watchdog (Dragan 19.12.2026: "Alles muss positiv sein"): every message of a resident, text and photo, is checked by
// Claude on the server (scripts/community_moderate.py, within seconds) against ISR's chat rules: no other radios or
// platforms, nothing negative about ISR, nothing negative, too personal, political, racist, sarcastic or mocking.
//   chk    true on every new resident message (firestore.rules insist), also set again after an edit
//   ok     set by the server only: true = fine, false = blocked; why = short German reason for ISR
// Until the check is done and when blocked, only the sender and ISR see the message. Blocked ones are also listed for
// ISR under "Blockierte Nachrichten" (communityBlocked) with "Freigeben". Older messages (no chk) stay as they were.
// The quick word check in the browser (portal/rules.js) still stops obvious cases before they are even sent.
//
// Direct messages (Dragan 21.12.2026): two residents talk one to one; ISR can write to any resident from the admin page
// (as "Ibiza Stardust Radio"), and every resident to ISR ("Chat with ISR", Dragan 22.12.2026). Tab "Direct messages" next to the channels lists the conversations
// and all residents (Dragan 22.12.2026); a conversation starts from the name there or from a profile card ("Send a message"). Same chat as the channels (replies, reactions, photos, edits) and the
// same watchdog, translations and push notifications, done by the same server scripts.
//   dms/{a_b}              one conversation; a, b = the two uids sorted ("isr" for ISR): m [a, b], n {uid: name},
//                          s {uid: slug}, t (start), lt / lu (time and sender of the newest message), r {uid: read up to},
//                          a (time of the newest message or edit: the server's check and translation look at it)
//   dms/{a_b}/msgs/{id}    the messages, fields as in the channels (no pins)
//   Storage dms/{a_b}/{uid}/{file}  photos
// Inside this file a conversation is the "channel" "dm_" + its id.
//
// Blackboard (Dragan 22.12.2026, portal/board.js): gig offers of the residents. Tapping "I'm interested" opens the group chat
// of that offer (its author and everybody interested); it works like a direct message conversation with more than two people:
//   board/{id}             the offer itself, with the conversation fields m, n, s, lt, lu, r, a (see portal/board.js)
//   board/{id}/msgs/{id}   the messages; join: true = "{name} is interested in this offer", written by the button
//   Storage board/{id}/{uid}/{file}  photos
// Inside this file the group chat of an offer is the "channel" "bd_" + its id.
import { db, fsM, $, esc, fbPhoto, residents, st, stM } from "./fb.js";
import { toJpeg } from "./photojpeg.js?v=1";
import { ruleHit } from "./rules.js?v=1";
import { LANGS } from "./i18n.js?v=13";
import { startBoard } from "./board.js?v=1";
import { startIg, igOf, IG } from "./ig-chat.js?v=2";
import { startSafety } from "./safety.js?v=2";

export const CHANNELS = [
  { id: "announcements", label: "Announcements", info: "Only Ibiza Stardust Radio posts here. News and important info for all residents.", isrOnly: true },
  { id: "general", label: "Resident Chat", info: "Talk with the other residents: music, gear, gigs, ideas." },
  { id: "collabs", label: "Collab Chat", info: "Looking for a B2B partner, a remix, a vocalist or a gig swap? Post it here." },
];
// Test channel (Dragan 29.12.2026): only ISR and the permanent test login see it (firestore.rules testCh). No push, no unread mark.
const TEST = { id: "test", label: "Test", info: "Testkanal: nur ISR und der Test-Login sehen ihn." };
const REACT = ["🔥", "🙌", "❤️", "😂", "👏", "🎧"];
const PAGE = 60, MAXLEN = 2000;
const IMG_MAX = 1600, IMG_BYTES = 2.5 * 1024 * 1024; // longest side in px, upper limit after making it smaller
const tz = { timeZone: "Europe/Madrid" };
const IG_BASE = "https://instagram.com/";

// opts: { root, tab, me (Firebase user), acc ({slug, name}, null for ISR), admin (bool), t, tn, LOC, unsub (array) }
export function startCommunity(opts) {
  const { root, tab, me, acc, admin, t, LOC } = opts, L = opts.LANG || "en";
  // preview of Mission Control for former residents (Dragan 19.12.2026): they read everything, but write, react and
  // get notifications only once they are residents again (firestore.rules preview(): reading only)
  const RO = !!opts.readOnly;
  const CHS = admin || (acc?.test && !RO) ? [...CHANNELS, TEST] : CHANNELS;
  const GROUP = { hr: "hbs", bs: "hbs", sr: "hbs" }; // Croatian, Bosnian, Serbian readers understand each other's posts
  const g = l => GROUP[l] || l;
  // Instagram posts and the look with speech bubbles (portal/ig-chat.js): in the Resident Chat and the test channel. The test
  // login shares only in the test channel, its suggestions are somebody else's posts.
  const NEU = ch => ch === "general" || ch === "test";
  const canIg = ch => !RO && NEU(ch) && (!acc?.test || ch === "test");
  // translation of a message for this reader ("" = show the original)
  const trOf = m => (m && m.uid !== me.uid && m.tr && m.trSrc === m.text && m.trLang && g(m.trLang) !== g(L) && typeof m.tr[L] === "string") ? m.tr[L] : "";
  const shown = m => trOf(m) || m.text;
  // what stands for a message in pins and quotes: its text, or "📷 Photo" for a photo without words
  const label = m => shown(m) || (m.img ? "📷 " + t("Photo") : "");
  // resident messages wait for the server's check (ok); until then and when blocked only the sender and ISR see them
  const visible = m => typeof m.text === "string" && (!m.chk || m.ok === true || m.uid === me.uid || admin);
  // report messages, block people (portal/safety.js); messages of blocked people are left out, ISR itself can't be blocked
  let safety = null;
  const hiddenMsg = m => !!safety && !m.isr && m.uid !== me.uid && safety.blocked(m.uid);
  const unsub = [];
  const seenKey = ch => `isr-comm-seen-${me.uid}-${ch}`;
  const getSeen = ch => { try { return +localStorage.getItem(seenKey(ch)) || 0; } catch (e) { return 0; } };
  const setSeen = (ch, v) => { try { if (v > getSeen(ch)) localStorage.setItem(seenKey(ch), String(v)); } catch (e) {} };
  const ms = (x, d = 0) => x?.toMillis ? x.toMillis() : (typeof x === "number" ? x : d);
  const mt = m => ms(m.t, Date.now()); // a message still on its way has no server time yet
  const day = v => new Date(v).toLocaleDateString(LOC, { ...tz, weekday: "long", day: "numeric", month: "long" });
  const hm = v => new Date(v).toLocaleTimeString(LOC, { ...tz, hour: "2-digit", minute: "2-digit" });

  let cur = "general", first = "general", msgs = [], pins = [], limit = PAGE, last = {}, open = false, mod = {}, mods = {};
  let approve = async () => {}; // ISR only, set below
  // direct messages: ISR's conversations all count as "isr", whichever admin writes
  const MY = admin ? "isr" : me.uid, ISR_NAME = "Ibiza Stardust Radio";
  let convs = [], conv = null, wantDm = "", readSent = {};
  // conversations (not channels): direct messages "dm_…" and the group chats of the blackboard "bd_…"
  const isBd = ch => typeof ch === "string" && ch.startsWith("bd_");
  const isDm = ch => typeof ch === "string" && (ch.startsWith("dm_") || isBd(ch));
  const chId = c => (c.coll === "board" ? "bd_" : "dm_") + c.id;
  const collOf = ch => isBd(ch) ? "board" : "dms";
  let boards = [], wantBd = "", board = null; // the offers whose group chat this login is in, see watchBoards
  const allConvs = () => [...convs, ...boards];
  // the chat on screen (not one that is still loaded behind a list)
  const reading = () => open && !q(".cbody").classList.contains("hidden");
  const chOf = ch => isDm(ch) ? { id: ch, dm: true, info: "" } : (CHS.find(c => c.id === ch) || CHS[1]);
  const msgCol = ch => isDm(ch) ? fsM.collection(db, collOf(ch), ch.slice(3), "msgs") : fsM.collection(db, "community", ch, "msgs");
  // "boardpost": the offer on the blackboard itself (blocked offers on the admin page)
  const msgRef = (ch, id) => ch === "boardpost" ? fsM.doc(db, "board", id)
    : isDm(ch) ? fsM.doc(db, collOf(ch), ch.slice(3), "msgs", id) : fsM.doc(db, "community", ch, "msgs", id);
  const otherOf = c => (c.m || []).find(x => x !== MY) || "";
  const convName = c => { const o = otherOf(c); return o === "isr" ? ISR_NAME : (byUid[o]?.name || c.n?.[o] || "?"); };
  const unreadDm = c => !!c.lt && c.lu !== MY && ms(c.lt) > ms(c.r?.[MY] || 0);
  let igChat = null;
  let started = false, people = null, byUid = {}, bySlug = {}, igMap = {}, reply = null, editing = null, chUnsub = [];

  root.innerHTML = `<div class="card comm">${admin ? '<div class="cadmin"></div>' : ""}
    <div class="ctabs" role="tablist">${CHS.map(c => `<button type="button" data-ch="${c.id}"># ${esc(t(c.label))}<span class="n" hidden></span></button>`).join("")}<button type="button" data-ch="board">📌 Blackboard<span class="n" hidden></span></button>${RO ? "" : `<button type="button" data-ch="dms">✉️ ${esc(t("Direct messages"))}<span class="n" hidden></span></button>`}${admin || RO ? "" : `<button type="button" class="cbell" aria-label="${esc(t("Notifications"))}" title="${esc(t("Notifications"))}">🔔</button>`}</div>
    <p class="mute small cinfo"></p>
    <div class="ctip hidden"><span>🌍 ${esc(t("The whole chat appears in your chosen language. You can write in any language you like, including your chosen language. The other chat members see what you write in their own language."))}</span><button type="button" class="btn ghost">${esc(t("Got it"))}</button></div>
    <div class="cpins hidden"></div>
    <div class="cbody">
      <div class="cdmhead hidden"><button type="button" class="linkbtn" data-back><span class="arr">←</span> ${esc(t("Back"))}</button><button type="button" class="cname"></button></div>
      <div class="cmsgs" aria-live="polite"></div>
      <div class="cbar hidden"><span></span><button type="button" class="linkbtn" aria-label="${esc(t("Close"))}" title="${esc(t("Close"))}">✕</button></div>
      <div class="cimgpre hidden"><img alt=""><button type="button" class="linkbtn" aria-label="${esc(t("Close"))}" title="${esc(t("Close"))}">✕</button></div>
      <div class="igask hidden"></div>
      <form class="cform"><button type="button" class="cphoto cig hidden" aria-label="Instagram" title="Instagram">${IG}</button><label class="cphoto" title="${esc(t("Add a photo"))}" aria-label="${esc(t("Add a photo"))}">📷<input type="file" accept="image/*" hidden></label><textarea rows="1" maxlength="${MAXLEN}" placeholder="${esc(t("Write a message…"))}"></textarea><button class="btn">${esc(t("Send"))}</button></form>
      <div class="cmention hidden"></div>
      <p class="msg cnote"></p>
    </div>
    <div class="cboard hidden"></div>
    <div class="cpeople hidden">${admin || RO ? "" : `<button type="button" class="cisr"></button>`}<input type="search" placeholder="${esc(t("Search residents"))}"><ul class="list"></ul></div>
    ${admin ? "" : RO ? `<p class="mute small">${esc(t("Preview: you can read the chats. Writing is only for residents."))}</p>` : `<p class="mute small">${esc(t("Only paying residents can see this community. Please keep it friendly and respectful."))}</p>`}
  </div>
  <div class="cpop hidden" role="dialog" aria-modal="true"><div class="card"></div></div>`;
  const q = s => root.querySelector(s);
  const list = q(".cmsgs"), form = q(".cform"), ta = form.querySelector("textarea"), sendBtn = form.querySelector("button.btn"), photoIn = form.querySelector(".cphoto input"), pre = q(".cimgpre"), note = q(".cnote"), bar = q(".cbar"), pop = q(".cpop");
  const setNote = (s, k = "err") => { note.textContent = s; note.className = "msg cnote " + (s ? k : ""); };

  // ---- people: the residents list shows exactly the resident pages the website shows (Dragan 20.12.2026: residents without a
  // visible page are hidden there, and appear again as soon as their page shows on the site); site-residents.js decides that for
  // both. Everyone who opened the community stays known for the profile cards of chat messages. ----
  const siteRes = () => window.ISR_SITE ? Promise.resolve(window.ISR_SITE) : new Promise((ok, no) => {
    const sc = document.createElement("script"); sc.src = "../site-residents.js?v=1";
    sc.onload = () => ok(window.ISR_SITE); sc.onerror = no; document.head.appendChild(sc);
  });
  let pageList = [], loadedAt = 0; // not "shown": that name is the message-text helper above
  async function loadPeople() {
    if (people && Date.now() - loadedAt < 120000) return people; // fresh every 2 minutes: a page that just went visible shows
    loadedAt = Date.now();
    const [site, rs, mem, ig] = await Promise.all([
      siteRes().then(x => x.load("../")).catch(() => null),
      residents().catch(() => []),
      fsM.getDocs(fsM.collection(db, "communityMembers")).then(s => s.docs.map(d => ({ uid: d.id, ...d.data() }))).catch(() => []),
      fetch("../residents-instagram.json", { cache: "no-store" }).then(r => r.ok ? r.json() : {}).catch(() => ({})),
    ]);
    igMap = ig || {};
    const out = new Map();
    for (const r of rs) if (r.slug) out.set(r.slug, { slug: r.slug, name: r.name, links: r.links || {}, photo: fbPhoto(r.photoUrl) || (r.photo ? "../" + r.photo : ""), page: false });
    // the pages the site shows, in its order (newest residents first), with the photo the site shows
    for (const r of site ? site.all : []) {
      const p = out.get(r.slug) || { slug: r.slug, name: r.name, links: {} };
      Object.assign(p, { name: r.name || p.name, links: r.links || p.links || {}, photo: fbPhoto(r.photoUrl) || (r.photo ? "../" + r.photo : "") || p.photo, page: true });
      out.set(r.slug, p);
    }
    for (const m of mem) {
      const p = out.get(m.slug) || { slug: m.slug, name: m.name, links: {}, photo: "", page: false };
      p.uid = m.uid; p.seen = mt(m); out.set(m.slug, p); byUid[m.uid] = p;
    }
    people = [...out.values()];
    people.forEach(p => { bySlug[p.slug] = p; });
    pageList = (site ? site.all : []).map(r => bySlug[r.slug]).filter(Boolean);
    return people;
  }
  const igName = u => "@" + (String(u).match(/instagram\.com\/([^/?#]+)/i) || [, u])[1].replace(/^@/, "");
  const instagram = p => p.links?.instagram || (igMap[p.slug] ? IG_BASE + String(igMap[p.slug]).replace(/^@/, "") : "");
  const avatar = (p, name) => p?.photo ? `<img class="cav" src="${esc(p.photo)}" alt="" loading="lazy">`
    : `<span class="cav">${esc((name || "?").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2).toUpperCase() || "?")}</span>`;

  // ---- message text: links clickable, @mentions marked ----
  function fmt(text) {
    let h = esc(text).replace(/https?:\/\/[^\s<]+[^\s<.,!?)'"]/g, u => `<a href="${u}" target="_blank" rel="noopener nofollow ugc">${u}</a>`);
    const names = (people || []).map(p => p.name).filter(Boolean).sort((a, b) => b.length - a.length);
    for (const n of names) h = h.split("@" + esc(n)).join(`<b class="cmen${acc && n === acc.name ? " me" : ""}">@${esc(n)}</b>`);
    return h;
  }

  function msgHtml(m, prev) {
    if (m.join) return `${!prev || day(mt(prev)) !== day(mt(m)) ? `<div class="cday">${esc(day(mt(m)))}</div>` : ""}<div class="cjoin">🙌 ${esc(t("{name} is interested in this offer", { name: m.isr ? ISR_NAME : m.name }))}</div>`;
    const at = mt(m), p = m.isr ? null : (byUid[m.uid] || bySlug[m.slug]);
    const mine = m.uid === me.uid, newDay = !prev || day(mt(prev)) !== day(at);
    const neu = NEU(cur); // the new look: speech bubbles, own messages on the right
    const same = !newDay && prev && !prev.join && !(neu && igOf(prev)) && prev.uid === m.uid && at - mt(prev) < 5 * 60000 && !m.reply;
    const counts = {}; for (const e of Object.values(m.react || {})) counts[e] = (counts[e] || 0) + 1;
    const myR = (m.react || {})[me.uid];
    const name = m.isr ? "Ibiza Stardust Radio" : m.name;
    const canWrite = !(chOf(cur).isrOnly && !admin);
    return `${newDay ? `<div class="cday">${esc(day(at))}</div>` : ""}<div class="cm${same ? " same" : ""}${neu && mine ? " mine" : ""}${m.isr ? " isr" : ""}${m.chk && m.ok !== true ? " unchecked" : ""}${m.pinned ? " pinned" : ""}" data-id="${esc(m.id)}">
      ${same ? '<span class="cav sp"></span>' : m.isr ? '<img class="cav" src="../img/favicon-64.png" alt="">' : `<button type="button" class="cavb" data-who="${esc(m.uid)}" data-slug="${esc(m.slug)}">${avatar(p, m.name)}</button>`}
      <div class="cmain">
        ${same ? "" : `<div class="chead">${m.isr ? `<b>${esc(name)}</b> <span class="pill done">ISR</span>` : `<button type="button" class="cname" data-who="${esc(m.uid)}" data-slug="${esc(m.slug)}">${esc(name)}</button>`} <time>${esc(hm(at))}</time>${m.pinned ? ` <span class="pill new">📌 ${esc(t("Pinned"))}</span>` : ""}</div>`}
        ${neu ? '<div class="cbub">' : ""}${m.reply ? `<button type="button" class="cquote" data-jump="${esc(m.reply.id || "")}"><b>${esc(m.reply.name || "")}</b> ${esc(String(quoted(m.reply)).slice(0, 140))}</button>` : ""}
        ${imgHtml(m, mine)}
        ${shown(m) || m.edited ? `<div class="ctext">${fmt(shown(m))}${m.edited ? ` <span class="mute small">(${esc(t("edited"))})</span>` : ""}</div>` : ""}${neu ? "</div>" : ""}
        ${checkHtml(m, mine)}
        ${Object.keys(counts).length ? `<div class="creact">${Object.entries(counts).map(([e, n]) => `<button type="button" data-react="${e}"${myR === e ? ' class="on"' : ""}>${e} ${n}</button>`).join("")}</div>` : ""}
        ${RO ? "" : `<div class="cact">
          <span class="cpick hidden">${REACT.map(e => `<button type="button" data-react="${e}">${e}</button>`).join("")}</span>
          <button type="button" data-a="react" aria-label="${esc(t("React"))}" title="${esc(t("React"))}">☺︎+</button>
          ${canWrite ? `<button type="button" data-a="reply">${esc(t("Reply"))}</button>` : ""}
          ${mine ? `<button type="button" data-a="edit">${esc(t("Edit"))}</button>` : ""}
          ${mine || admin ? `<button type="button" data-a="del">${esc(t("Delete"))}</button>` : ""}
          ${safety && !mine && !m.isr ? `<button type="button" data-a="report">${esc(safety.T[0])}</button>` : ""}
          ${admin && !isDm(cur) ? `<button type="button" data-a="pin">${m.pinned ? "Lösen" : "Anpinnen"}</button>` : ""}
          ${admin && m.chk && m.ok !== true ? `<button type="button" data-a="approve">Freigeben</button>` : ""}
        </div>`}
      </div></div>`;
  }

  // the quoted text of a reply, in the reader's language when the quoted message is loaded and translated
  function quoted(rp) {
    const o = msgs.find(x => x.id === rp.id) || pins.find(x => x.id === rp.id);
    return (o && (trOf(o) || label(o))) || rp.text || "📷";
  }
  // a photo in a message; pending or blocked ones only reach the sender and ISR (see visible)
  function imgHtml(m, mine) {
    const im = m.img; if (!im || typeof im.url !== "string" || !fbPhoto(im.url)) return "";
    const w = Math.round(+im.w || 0), h = Math.round(+im.h || 0);
    return `<button type="button" class="cimg${m.ok === false ? " blocked" : ""}" data-img="${esc(im.url)}"><img src="${esc(im.url)}" alt=""${w && h ? ` width="${w}" height="${h}"` : ""} loading="lazy"></button>`;
  }
  // state of the server's check, only for the sender and ISR
  function checkHtml(m, mine) {
    if (!m.chk || m.ok === true || !(mine || admin)) return "";
    if (m.ok === false) return admin ? `<p class="small"><span class="pill late">Blockiert${m.why ? ": " + esc(m.why) : ""}</span> <span class="mute">Nur du und der DJ sehen den Beitrag.</span></p>`
      : `<p class="msg err small">${esc(t("This message can't be posted in the community."))}</p>`;
    if (admin) return `<p class="mute small">Wird geprüft, die anderen sehen den Beitrag noch nicht.</p>`;
    return m.img ? `<p class="mute small">${esc(t("Your photo is being checked. The others will see it in a few seconds."))}</p>` : "";
  }
  function bigImg(url) {
    const box = document.createElement("div");
    box.className = "cpop cbig"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true");
    box.innerHTML = `<img src="${esc(url)}" alt=""><button type="button" class="btn ghost" data-close>${esc(t("Close"))}</button>`;
    const close = () => { box.remove(); document.removeEventListener("keydown", esc_); };
    const esc_ = e => { if (e.key === "Escape") close(); };
    box.addEventListener("click", close); document.addEventListener("keydown", esc_);
    document.body.appendChild(box);
  }
  // Instagram posts that follow each other on the same day become one row (portal/ig-chat.js)
  const igH = { name: m => m.isr ? ISR_NAME : m.name, time: m => hm(mt(m)), can: m => m.uid === me.uid || admin, check: m => checkHtml(m, m.uid === me.uid),
    report: () => safety ? safety.T[0] : "" };
  function withPosts() {
    let out = "";
    for (let i = 0; i < msgs.length; i++) {
      const prev = msgs[i - 1], d = day(mt(msgs[i]));
      if (!igOf(msgs[i])) { out += msgHtml(msgs[i], prev); continue; }
      const set = [msgs[i]];
      while (msgs[i + 1] && igOf(msgs[i + 1]) && day(mt(msgs[i + 1])) === d) set.push(msgs[++i]);
      out += (!prev || day(mt(prev)) !== d ? `<div class="cday">${esc(d)}</div>` : "") + igChat.group(set, igH);
    }
    return out;
  }
  function draw() {
    if (!started) return;
    list.classList.toggle("cneu", NEU(cur));
    const swiped = Object.fromEntries([...list.querySelectorAll("[data-strip]")].map(x => [x.dataset.strip, x.scrollLeft])); // rows stay where they were swiped to
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 120;
    const ch = chOf(cur);
    list.innerHTML = (msgs.length >= limit ? `<div class="cmore"><button type="button" class="btn ghost">${esc(t("Load older messages"))}</button></div>` : "")
      + ((NEU(cur) ? withPosts() : msgs.map((m, i) => msgHtml(m, msgs[i - 1])).join("")) || `<p class="mute cempty">${esc(t("No messages yet. Say hi!"))}</p>`);
    if (nearBottom || !list.dataset.drawn) list.scrollTop = list.scrollHeight;
    list.querySelectorAll("[data-strip]").forEach(x => { x.scrollLeft = swiped[x.dataset.strip] || 0; });
    list.dataset.drawn = "1";
    const pb = q(".cpins");
    pb.classList.toggle("hidden", !pins.length);
    pb.innerHTML = pins.map(m => `<button type="button" data-jump="${esc(m.id)}">📌 <b>${esc(m.isr ? "Ibiza Stardust Radio" : m.name)}</b> ${esc(label(m).slice(0, 160))}${label(m).length > 160 ? "…" : ""}</button>`).join("");
    const muted = !admin && (mod.banned || ms(mod.muteUntil || 0) > Date.now());
    const closed = (!!ch.isrOnly && !admin) || RO;
    form.classList.toggle("hidden", closed);
    ta.disabled = muted; sendBtn.disabled = muted; photoIn.disabled = muted;
    q(".cig").classList.toggle("hidden", !canIg(cur)); q(".cig").disabled = muted; q("label.cphoto").classList.toggle("hidden", cur === "test");
    igChat?.show(canIg(cur) && !(admin && cur !== "test")); // ISR gets no suggestion in the Resident Chat, only the button
    const mutedText = t("You can't write in the community right now.");
    if (muted) setNote(mutedText); else if (note.textContent === mutedText) setNote("");
    // the newest message is read; the server time in communityMeta can be a moment later than the one seen here
    if (open && msgs.length && !ch.dm) { setSeen(cur, Math.max(mt(msgs[msgs.length - 1]), ms(last[cur] || 0))); badge(); }
    if (open && ch.dm) markRead();
  }
  // a conversation on screen is read: r.{me} = now (once per newest message)
  function markRead() {
    if (!reading() || !conv || !conv.exists || !unreadDm(conv) || readSent[conv.id] === ms(conv.lt)) return;
    readSent[conv.id] = ms(conv.lt);
    fsM.updateDoc(fsM.doc(db, conv.coll || "dms", conv.id), { ["r." + MY]: fsM.serverTimestamp() }).catch(() => { readSent[conv.id] = 0; });
  }

  // ---- unread marks: one small document with the newest time per channel ----
  function badge() {
    let n = 0;
    for (const c of CHS) {
      const v = ms(last[c.id] || 0), un = !!last[c.id] && v > getSeen(c.id) && !(open && cur === c.id);
      const el = root.querySelector(`[data-ch="${c.id}"] .n`); el.hidden = !un; el.textContent = "•";
      if (un) n++;
    }
    const news = c => unreadDm(c) && !(reading() && cur === chId(c));
    const dmN = convs.filter(news).length;
    const dmEl = root.querySelector('[data-ch="dms"] .n'); if (dmEl) { dmEl.hidden = !dmN; dmEl.textContent = "•"; }
    n += dmN;
    // blackboard: news in one of its group chats, or a new offer since the last look at the board
    const bdN = boards.filter(news).length, onBoard = open && !q(".cboard").classList.contains("hidden"), fresh = ms(last.board || 0) > getSeen("board");
    if (onBoard && fresh) setSeen("board", ms(last.board));
    const bdNew = bdN || (fresh && !onBoard ? 1 : 0);
    const bdEl = root.querySelector('[data-ch="board"] .n'); bdEl.hidden = !bdNew; bdEl.textContent = "•";
    n += bdNew;
    if (tab) tab.innerHTML = esc(t("Community / Chats")) + (n ? `<span class="n">${n}</span>` : "");
  }
  unsub.push(fsM.onSnapshot(fsM.doc(db, "communityMeta", "last"), d => { last = d.exists() ? d.data() : {}; badge(); }, () => {}));
  if (!admin) unsub.push(fsM.onSnapshot(fsM.doc(db, "communityMod", me.uid), d => { mod = d.exists() ? d.data() : {}; if (mod.banned) blocked(); else draw(); }, () => {}));
  function blocked() {
    stopChannel();
    for (const b of [root, resBox]) if (b) b.querySelector(".comm").innerHTML = `<p class="mute">${esc(t("You don't have access to the community."))}</p>`;
    pop.classList.add("hidden");
  }

  // ---- channel ----
  function stopChannel() { chUnsub.forEach(f => f()); chUnsub = []; }
  function watchChannel() {
    stopChannel();
    if (isDm(cur) && !(conv && conv.exists)) { msgs = []; pins = []; return draw(); } // new conversation: starts with the first message
    const col = msgCol(cur);
    chUnsub.push(fsM.onSnapshot(fsM.query(col, fsM.orderBy("t", "desc"), fsM.limit(limit)), s => {
      msgs = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(m => visible(m) && !hiddenMsg(m)).reverse(); draw();
    }, () => {
      list.innerHTML = `<p class="mute">${esc(t("The community could not be loaded right now."))}</p>`;
      if (isDm(cur) && !list.dataset.retry) { list.dataset.retry = "1"; setTimeout(() => { if (isDm(cur)) watchChannel(); }, 2000); } // a new conversation: once more
    }));
    if (!isDm(cur)) chUnsub.push(fsM.onSnapshot(fsM.query(col, fsM.where("pinned", "==", true)), s => {
      pins = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(m => visible(m) && !hiddenMsg(m)).sort((a, b) => mt(b) - mt(a)); draw();
    }, () => {}));
  }
  function pick(ch) {
    const dm = isDm(ch);
    if (dm) { // the conversation: a known one, or the new one just opened from a profile
      const c = allConvs().find(x => chId(x) === ch); if (c) conv = c;
      if (!conv || chId(conv) !== ch) return pick(isBd(ch) ? "board" : "dms");
    }
    root.querySelectorAll("[data-ch]").forEach(b => b.setAttribute("aria-selected", b.dataset.ch === ch || (dm && b.dataset.ch === (isBd(ch) ? "board" : "dms"))));
    const onBoard = ch === "board", listView = ch === "dms" || onBoard;
    q(".cbody").classList.toggle("hidden", listView); q(".cpins").classList.toggle("hidden", listView || dm || !pins.length);
    q(".cpeople").classList.toggle("hidden", !listView || onBoard);
    q(".cboard").classList.toggle("hidden", !onBoard);
    q(".cdmhead").classList.toggle("hidden", !dm);
    if (onBoard) {
      q(".cinfo").textContent = t("Looking for DJs for a festival, a party or a line-up? Post your offer here. As soon as someone is interested, a group chat for your offer opens automatically.");
      badge(); return board.show();
    }
    if (listView) {
      q(".cinfo").textContent = admin ? "Alle Residents. Tippe auf einen Namen, um als Ibiza Stardust Radio zu schreiben, und auf das Foto für das Profil."
        : t("Tap a name to write to a resident. Tap the photo to see the profile.");
      badge(); return drawPeople();
    }
    if (isBd(ch)) {
      const head = q(".cdmhead .cname");
      head.textContent = "📌 " + board.title(conv); head.dataset.who = head.dataset.slug = ""; head.disabled = true;
    } else if (dm) {
      const head = q(".cdmhead .cname"), o = otherOf(conv);
      head.textContent = convName(conv); head.dataset.who = o === "isr" ? "" : o; head.dataset.slug = conv.s?.[o] || ""; head.disabled = o === "isr";
    }
    if (ch !== cur || !chUnsub.length) { cur = ch; limit = PAGE; msgs = []; pins = []; list.dataset.drawn = ""; list.dataset.retry = ""; list.innerHTML = `<p class="mute">${esc(t("Loading…"))}</p>`; clearBar(); watchChannel(); }
    else if (list.dataset.drawn) draw(); // back on screen: its news count as read now
    q(".cinfo").textContent = isBd(ch) ? "👥 " + board.members(conv) : dm ? "" : t(chOf(ch).info);
    badge();
  }
  // ---- direct messages ----
  q(".cdmhead").addEventListener("click", e => {
    if (e.target.closest("[data-back]")) return pick(isBd(cur) ? "board" : "dms");
    const w = e.target.closest(".cname"); if (w && w.dataset.who) card(w.dataset.who, w.dataset.slug);
  });
  // open (or begin) the conversation with one resident; its document is only made with the first message
  function openDm(uid, name, slug) {
    if (!uid || uid === MY || RO) return;
    const m = [MY, uid].sort(), id = m.join("_");
    conv = convs.find(c => c.id === id) || { id, m, exists: false,
      n: { [MY]: admin ? ISR_NAME : acc.name, [uid]: name || "" }, s: { [MY]: admin ? "" : acc.slug, [uid]: slug || "" } };
    pop.classList.add("hidden");
    if (!open) opts.toChat?.(); // from the tab "Residents"
    pick("dm_" + id); ta.focus();
  }
  // all conversations of this login (one live query): unread marks and the list
  function watchConvs() {
    unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "dms"), fsM.where("m", "array-contains", MY)), s => {
      // a conversation only just started here is still on its way to the server: it counts once the server has it
      convs = s.docs.filter(d => !d.metadata.hasPendingWrites || d.data().lt).map(d => ({ id: d.id, exists: true, ...d.data() }));
      if (conv && conv.coll !== "board") {
        const c = convs.find(x => x.id === conv.id);
        if (c) { const was = conv.exists; conv = c; if (cur === "dm_" + c.id) { if (!was) watchChannel(); else markRead(); } }
      }
      if (wantDm && convs.some(c => c.id === wantDm)) { const w = wantDm; wantDm = ""; if (started) pick("dm_" + w); }
      if (!q(".cpeople").classList.contains("hidden")) drawPeople();
      badge();
    }, () => {}));
  }
  if (!RO) watchConvs();
  if (!RO && !admin) safety = startSafety({ me, acc, LANG: L, unsub, onChange: () => { if (chUnsub.length) watchChannel(); } });
  // the group chats of the blackboard this login is in: own offers and the ones they are interested in
  function watchBoards() {
    unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "board"), fsM.where("m", "array-contains", MY)), s => {
      boards = s.docs.filter(d => !d.metadata.hasPendingWrites || d.data().t).map(d => ({ id: d.id, coll: "board", exists: true, ...d.data() }));
      const c = conv && conv.coll === "board" && boards.find(x => x.id === conv.id);
      if (c) { conv = c; if (cur === "bd_" + c.id && reading()) { q(".cinfo").textContent = "👥 " + board.members(c); markRead(); } }
      if (wantBd && boards.some(x => x.id === wantBd)) { const w = wantBd; wantBd = ""; if (started) pick("bd_" + w); }
      badge(); board.draw();
    }, () => {}));
  }
  board = startBoard({ box: q(".cboard"), me, acc, admin, RO, MY, ISR_NAME, t, LOC, tz, ms, trOf, fmt, avatar, ruleHit, unread: unreadDm,
    person: o => byUid[o.uid] || bySlug[o.slug], load: loadPeople, profile: (uid, slug) => card(uid, slug),
    canWrite: () => admin || !(mod.banned || ms(mod.muteUntil || 0) > Date.now()),
    chat: o => { conv = { ...o, coll: "board", exists: true }; pick("bd_" + o.id); ta.focus(); } });
  unsub.push(() => board.stop());
  if (!RO) watchBoards();
  root.querySelector(".ctabs").addEventListener("click", e => { const b = e.target.closest("[data-ch]"); if (b) pick(b.dataset.ch); });

  // ---- "Direct messages": conversations first (newest on top), then all other residents (Dragan 22.12.2026).
  // Name = write, photo = profile card. ----
  const whoAttr = (slug, uid) => `data-slug="${esc(slug || "")}" data-who="${esc(uid || "")}"`;
  const finder = v => { const f = v.trim().toLowerCase(); return n => !f || String(n).toLowerCase().includes(f); };
  const whenOf = c => { const at = ms(c.lt); return day(at) === day(Date.now()) ? hm(at) : new Date(at).toLocaleDateString(LOC, { ...tz, day: "numeric", month: "short" }); };
  async function drawPeople() {
    const ul = q(".cpeople ul");
    if (!people) ul.innerHTML = `<li class="mute">${esc(t("Loading…"))}</li>`;
    await loadPeople().catch(() => {});
    // residents: "Chat with ISR" always comes first, above the search (Dragan 22.12.2026); it opens or begins that conversation
    const top = q(".cisr"), ic = top && convs.find(c => c.lt && otherOf(c) === "isr");
    if (top) {
      top.classList.toggle("un", !!ic && unreadDm(ic));
      top.innerHTML = `<img class="cav" src="../img/favicon-64.png" alt=""><span class="cname">${esc(t("Chat with ISR"))}${ic && unreadDm(ic) ? '<span class="cdot" aria-hidden="true"></span>' : ""}${ic ? `<time>✉️ ${esc(whenOf(ic))}</time>` : ""}</span><span class="arr" aria-hidden="true">→</span>`;
    }
    const hit = finder(q(".cpeople input").value);
    const rows = convs.filter(c => c.lt && c !== ic).sort((a, b) => ms(b.lt) - ms(a.lt)).map(c => {
      const o = otherOf(c); return { c, o, isr: o === "isr", name: convName(c), p: o === "isr" ? null : (byUid[o] || bySlug[c.s?.[o]] || { slug: c.s?.[o] || "", uid: o }) };
    });
    const have = new Set(rows.map(r => r.p?.slug).filter(Boolean));
    for (const p of pageList) if (!have.has(p.slug)) rows.push({ c: null, o: p.uid || "", isr: false, name: p.name, p });
    ul.innerHTML = rows.filter(r => hit(r.name)).map(({ c, o, isr, name, p }) => {
      const un = !!c && unreadDm(c), who = whoAttr(p?.slug, o);
      return `<li class="cperson${un ? " un" : ""}">${isr ? '<img class="cav" src="../img/favicon-64.png" alt="">' : `<button type="button" class="cavb" ${who}>${avatar(p, name)}</button>`}
        <button type="button" class="cname" ${who}${c ? ` data-dm="${esc(c.id)}"` : ""}>${esc(name)}${un ? '<span class="cdot" aria-hidden="true"></span>' : ""}${c ? `<time>✉️ ${esc(whenOf(c))}</time>` : ""}</button></li>`;
    }).join("") || `<li class="mute">–</li>`;
  }
  q(".cpeople input").addEventListener("input", drawPeople);
  q(".cisr")?.addEventListener("click", () => openDm("isr", ISR_NAME, ""));
  q(".cpeople ul").addEventListener("click", e => {
    const w = e.target.closest(".cname,.cavb"); if (!w) return;
    const { dm, who, slug } = w.dataset;
    if (dm) return pick("dm_" + dm);
    // residents who never opened the chat have no login known here yet: only their profile
    if (w.classList.contains("cavb") || !who || who === MY || who === me.uid) return card(who, slug);
    openDm(who, bySlug[slug]?.name, slug);
  });

  // ---- Mission Control tab "Residents" (Dragan 22.12.2026, opts.residents = its box): all residents with a visible page, only
  // photo and name, both open the profile card (no Instagram button in the list) ----
  const resBox = opts.residents || null;
  if (resBox) {
    resBox.innerHTML = `<div class="card comm"><p class="mute small cinfo">${esc(t("All residents. Tap a name to see their links and follow each other."))}</p>
      <div class="cpeople cres"><input type="search" placeholder="${esc(t("Search residents"))}"><ul class="list"></ul></div></div>`;
    resBox.querySelector("input").addEventListener("input", drawResidents);
    resBox.querySelector("ul").addEventListener("click", e => { const w = e.target.closest(".cname,.cavb"); if (w) card(w.dataset.who, w.dataset.slug); });
    document.body.appendChild(pop); // the profile card opens over both tabs
    unsub.push(() => { pop.remove(); resBox.innerHTML = ""; });
  }
  async function drawResidents() {
    const ul = resBox?.querySelector("ul"); if (!ul) return;
    if (!people) ul.innerHTML = `<li class="mute">${esc(t("Loading…"))}</li>`;
    await loadPeople().catch(() => {});
    const hit = finder(resBox.querySelector("input")?.value || "");
    ul.innerHTML = pageList.filter(p => hit(p.name)).map(p => {
      const who = whoAttr(p.slug, p.uid);
      return `<li class="cperson"><button type="button" class="cavb" ${who}>${avatar(p, p.name)}</button>
        <button type="button" class="cname" ${who}>${esc(p.name)}</button></li>`;
    }).join("") || `<li class="mute">–</li>`;
  }

  // ---- profile card ----
  async function card(uid, slug) {
    await loadPeople();
    const p = byUid[uid] || bySlug[slug] || { slug, name: (msgs.find(m => m.uid === uid) || {}).name || slug, links: {} };
    const links = { ...(p.links || {}) }; const ig = instagram(p); if (ig && !links.instagram) links.instagram = ig;
    // Instagram only for following (Dragan 22.12.2026): no second, plain profile icon next to "Follow on Instagram"
    if (!RO) delete links.instagram;
    // preview (former residents, invited guests): the residents' accounts are shown, but not clickable (Dragan 20.12.2026)
    const icons = !window.ISR_LINKS ? "" : RO ? window.ISR_LINKS.html(links).replace(/<a class="slink" href="[^"]*" target="_blank" rel="noopener"/g, '<span class="slink off"').replace(/<\/a>/g, "</span>") : window.ISR_LINKS.html(links);
    const m = uid && mods[uid] || {};
    pop.querySelector(".card").innerHTML = `<div class="cprof">${p.photo ? `<img src="${esc(p.photo)}" alt="">` : avatar(p, p.name)}<div><h3>${esc(p.name)}</h3>
      ${p.page ? `<p class="small"><a href="../#dj-${encodeURIComponent(p.slug)}" target="_blank" rel="noopener">${esc(t("Resident page"))} →</a></p>` : ""}
      ${icons || !ig ? `<div class="slinks">${icons || `<span class="mute small">${esc(t("No links yet."))}</span>`}</div>` : ""}
      ${ig ? RO ? `<p class="mute small">${window.ISR_LINKS?.icon("instagram") || ""} ${esc(igName(ig))}</p>` : `<div class="actions"><a class="btn" href="${esc(ig)}" target="_blank" rel="noopener">${esc(t("Follow on Instagram"))}</a></div>` : ""}</div></div>
      ${!RO && uid && uid !== me.uid ? `<div class="actions"><button type="button" class="btn${ig ? " ghost" : ""}" data-dm-start>✉️ ${esc(admin ? "Nachricht schreiben" : t("Send a message"))}</button>${safety ? `<button type="button" class="btn ghost" data-block>${esc(safety.T[safety.blocked(uid) ? 4 : 3])}</button>` : ""}</div>` : ""}
      ${admin && uid ? `<div class="cmod"><p class="small mute">${m.banned ? "Gesperrt" : ms(m.muteUntil || 0) > Date.now() ? "Stumm bis " + esc(new Date(ms(m.muteUntil)).toLocaleString("de-DE", { ...tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) + " Ibiza" : "Kann schreiben"}</p>
        <div class="actions"><button class="btn ghost" data-mod="mute1">24 Std. stumm</button><button class="btn ghost" data-mod="mute7">7 Tage stumm</button><button class="btn bad" data-mod="ban">Sperren</button>${m.banned || m.muteUntil ? '<button class="btn ghost" data-mod="free">Freigeben</button>' : ""}</div></div>` : ""}
      <div class="actions"><button type="button" class="btn ghost" data-close>${esc(t("Close"))}</button></div>`;
    pop.dataset.uid = uid || ""; pop.dataset.name = p.name; pop.dataset.slug = p.slug;
    pop.classList.remove("hidden");
  }
  // Dragan 21.12.2026: after an announcement ISR is asked whether it also goes out by email to every resident (each in their
  // Mission Control language, from residents@) and/or into the Instagram resident group chat (Claude posts it there).
  // announceOut/{msg id}, sent by scripts/community_announce.py in the sync loop once the translations are there.
  function askAlsoSend(id) {
    pop.querySelector(".card").innerHTML = `<h3>Ankündigung zusätzlich verschicken?</h3>
      <p class="small">Sie steht jetzt im Chat. Soll sie auch per E-Mail an alle Residents (jeweils in ihrer Sprache) oder in den Instagram-Resident-Chat gehen?</p>
      <div class="actions" style="flex-wrap:wrap">
        <button type="button" class="btn" data-out="email">Per E-Mail</button>
        <button type="button" class="btn" data-out="ig">Per Instagram</button>
        <button type="button" class="btn" data-out="both">Beides</button>
        <button type="button" class="btn ghost" data-close>Nur im Chat</button></div>`;
    pop.dataset.out = id; pop.dataset.uid = "";
    pop.classList.remove("hidden");
  }
  pop.addEventListener("click", async e => {
    const out = e.target.closest("[data-out]");
    if (out && admin && pop.dataset.out) {
      const k = out.dataset.out;
      try {
        await fsM.setDoc(fsM.doc(db, "announceOut", pop.dataset.out), { ch: "announcements", email: k !== "ig", ig: k !== "email",
          by: me.email || "", t: fsM.serverTimestamp() });
        pop.querySelector(".card").innerHTML = `<p class="msg ok">${k === "email" ? "Die E-Mails gehen" : k === "ig" ? "Der Instagram-Post geht" : "E-Mails und Instagram-Post gehen"} in den nächsten Minuten raus.</p>
          <div class="actions"><button type="button" class="btn ghost" data-close>OK</button></div>`;
        pop.dataset.out = "";
      } catch (err) { alert(err.message || err); }
      return;
    }
    if (e.target === pop || e.target.closest("[data-close]")) { pop.dataset.out = ""; return pop.classList.add("hidden"); }
    if (e.target.closest("[data-dm-start]")) return openDm(pop.dataset.uid, pop.dataset.name, pop.dataset.slug);
    if (e.target.closest("[data-block]") && safety) {
      const uid = pop.dataset.uid, on = !safety.blocked(uid);
      if (on && !confirm(safety.blockText(pop.dataset.name))) return;
      try { await safety.set(uid, pop.dataset.name, on); pop.classList.add("hidden"); } catch (err) { alert(err.message || err); }
      return;
    }
    const b = e.target.closest("[data-mod]"); if (!b || !admin) return;
    const uid = pop.dataset.uid, ref = fsM.doc(db, "communityMod", uid), base = { name: pop.dataset.name, slug: pop.dataset.slug, by: me.email || "", t: fsM.serverTimestamp() };
    const v = { mute1: { muteUntil: fsM.Timestamp.fromMillis(Date.now() + 864e5), banned: false }, mute7: { muteUntil: fsM.Timestamp.fromMillis(Date.now() + 7 * 864e5), banned: false },
      ban: { banned: true }, free: { banned: false, muteUntil: null } }[b.dataset.mod];
    if (b.dataset.mod === "ban" && !confirm(`${pop.dataset.name} aus der Community sperren? Lesen und Schreiben sind dann nicht mehr möglich.`)) return;
    try { await fsM.setDoc(ref, { ...base, ...v }, { merge: true }); pop.classList.add("hidden"); } catch (err) { alert(err.message || err); }
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape") pop.classList.add("hidden"); });

  // ---- Instagram posts (portal/ig-chat.js) ----
  {
    igChat = startIg({ box: q(".igask"), key: MY, uid: me.uid, t, pop, canWrite: () => admin || !RO && !(mod.banned || ms(mod.muteUntil || 0) > Date.now()),
      share: async (ig, text) => {
        const d = admin ? { uid: me.uid, slug: "", name: ISR_NAME, isr: true, text, t: fsM.serverTimestamp() }
          : { uid: me.uid, slug: acc.slug, name: acc.name, text, t: fsM.serverTimestamp(), chk: true };
        if (ig) d.ig = ig;
        const ch = cur; if (!canIg(ch)) return false;
        try {
          await fsM.addDoc(msgCol(ch), d);
          const lr = fsM.doc(db, "communityMeta", "last"); // unread mark, wakes the server's check
          if (ch !== "test") (admin ? fsM.setDoc(lr, { [ch]: fsM.serverTimestamp() }, { merge: true }) : fsM.updateDoc(lr, { [ch]: fsM.serverTimestamp() })).catch(() => {});
          list.scrollTop = list.scrollHeight; return true;
        }
        catch (err) { setNote(err.message || String(err)); return false; }
      } });
    unsub.push(() => igChat.stop());
    q(".cig").addEventListener("click", () => igChat.pick());
  }

  // ---- message actions ----
  list.addEventListener("click", async e => {
    const wide = e.target.closest("[data-ig-wide]"); if (wide) { igChat.toggle(wide.dataset.igWide); return draw(); }
    const more = e.target.closest(".cmore button"); if (more) { limit += PAGE; list.dataset.drawn = "1"; return watchChannel(); }
    const who = e.target.closest("[data-who],[data-slug]"); if (who && (who.classList.contains("cname") || who.classList.contains("cavb"))) return card(who.dataset.who, who.dataset.slug);
    const jump = e.target.closest("[data-jump]"); if (jump) return jumpTo(jump.dataset.jump);
    const big = e.target.closest("[data-img]"); if (big) return bigImg(big.dataset.img);
    const row = e.target.closest(".cm"); if (!row) return;
    const m = msgs.find(x => x.id === row.dataset.id); if (!m) return;
    if (RO) { if (!e.target.closest("a,button")) row.classList.toggle("open"); return; } // reading only
    const ref = msgRef(cur, m.id);
    const r = e.target.closest("[data-react]");
    if (r) {
      const mine = (m.react || {})[me.uid] === r.dataset.react;
      row.querySelector(".cpick")?.classList.add("hidden");
      return fsM.updateDoc(ref, { ["react." + me.uid]: mine ? fsM.deleteField() : r.dataset.react }).catch(err => setNote(err.message || String(err)));
    }
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (a === "react") return row.querySelector(".cpick").classList.toggle("hidden");
    if (a === "reply") { editing = null; reply = { id: m.id, name: m.isr ? "Ibiza Stardust Radio" : m.name, text: m.text.slice(0, 140) }; showBar(t("Replying to {name}", { name: reply.name })); return ta.focus(); }
    if (a === "edit") { reply = null; dropPhoto(); editing = m.id; ta.value = m.text; showBar(t("Editing your message")); grow(); return ta.focus(); }
    if (a === "del") {
      if (confirm(t("Delete this message?"))) fsM.deleteDoc(ref).then(() => {
        if (m.img?.path) stM.deleteObject(stM.ref(st, m.img.path)).catch(() => {}); // the photo goes with it
      }).catch(err => setNote(err.message || String(err)));
      return;
    }
    if (a === "report" && safety) {
      if (confirm(safety.T[1])) safety.report(m, cur).then(() => setNote(safety.T[2], "ok")).catch(err => setNote(err.message || String(err)));
      return;
    }
    if (a === "approve" && admin) return approve(cur, m.id).catch(err => setNote(err.message || String(err)));
    if (a === "pin" && admin && !isDm(cur)) return fsM.updateDoc(ref, { pinned: !m.pinned }).catch(err => setNote(err.message || String(err)));
    if (!e.target.closest("a,button")) row.classList.toggle("open"); // phones: tap a message to show its buttons
  });
  q(".cpins").addEventListener("click", e => { const j = e.target.closest("[data-jump]"); if (j) jumpTo(j.dataset.jump); });
  function jumpTo(id) {
    const el = list.querySelector(`.cm[data-id="${CSS.escape(id)}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600);
  }
  function showBar(s) { bar.querySelector("span").textContent = s; bar.classList.remove("hidden"); }
  function clearBar() { reply = null; if (editing) ta.value = ""; editing = null; bar.classList.add("hidden"); grow(); }
  bar.querySelector("button").addEventListener("click", clearBar);

  // ---- writing ----
  const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 200) + "px"; };
  ta.addEventListener("input", () => { grow(); mention(); setNote(""); });
  ta.addEventListener("keydown", e => {
    const box = q(".cmention");
    if (!box.classList.contains("hidden") && (e.key === "Enter" || e.key === "Tab")) { const b = box.querySelector("button"); if (b) { e.preventDefault(); b.click(); return; } }
    if (e.key === "Enter" && !e.shiftKey && !matchMedia("(pointer:coarse)").matches) { e.preventDefault(); form.requestSubmit(); }
  });
  // @ + letters: suggest residents
  async function mention() {
    const box = q(".cmention"), m = ta.value.slice(0, ta.selectionStart).match(/(?:^|\s)@([^\s@]{1,20})$/);
    if (!m) return box.classList.add("hidden");
    const all = await loadPeople(), f = m[1].toLowerCase();
    const hits = all.filter(p => p.name.toLowerCase().replace(/\s+/g, "").includes(f)).slice(0, 6);
    box.innerHTML = hits.map(p => `<button type="button" data-name="${esc(p.name)}">${avatar(p, p.name)} ${esc(p.name)}</button>`).join("");
    box.classList.toggle("hidden", !hits.length);
  }
  q(".cmention").addEventListener("click", e => {
    const b = e.target.closest("[data-name]"); if (!b) return;
    const pos = ta.selectionStart, before = ta.value.slice(0, pos).replace(/@[^\s@]*$/, "@" + b.dataset.name + " ");
    ta.value = before + ta.value.slice(pos); ta.setSelectionRange(before.length, before.length); ta.focus();
    q(".cmention").classList.add("hidden");
  });

  // ---- photos: made smaller in the browser before the upload ----
  let photo = null; // {blob, w, h, url}
  function dropPhoto() { if (photo) URL.revokeObjectURL(photo.url); photo = null; pre.classList.add("hidden"); photoIn.value = ""; }
  pre.querySelector("button").addEventListener("click", dropPhoto);
  async function shrink(orig) {
    const file = await toJpeg(orig); // HEIC from an iPhone becomes a JPEG first
    let src;
    try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
    catch (e) { // older Safari: through an <img>
      const u = URL.createObjectURL(file);
      try { src = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; }); }
      finally { URL.revokeObjectURL(u); }
    }
    const W = src.width || src.naturalWidth, H = src.height || src.naturalHeight;
    if (!W || !H) throw new Error("no image");
    const k = Math.min(1, IMG_MAX / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.drawImage(src, 0, 0, w, h);
    if (src.close) src.close();
    let blob = null;
    for (const qy of [0.85, 0.72, 0.6]) {
      blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", qy));
      if (blob && blob.size <= IMG_BYTES) break;
    }
    if (!blob || blob.size > IMG_BYTES) throw new Error("too big");
    return { blob, w, h, url: URL.createObjectURL(blob) };
  }
  photoIn.addEventListener("change", async () => {
    const f = photoIn.files && photoIn.files[0]; if (!f) return;
    if (editing) clearBar();
    setNote(t("Loading…"), "");
    try {
      const p = await shrink(f);
      dropPhoto(); photo = p;
      pre.querySelector("img").src = p.url; pre.classList.remove("hidden"); setNote(""); ta.focus();
    } catch (err) {
      console.error(err); dropPhoto(); setNote(t("This file can't be used as a photo. Please choose a JPG or PNG."));
    }
  });

  let sending = false;
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const text = ta.value.replace(/\s+$/, "").replace(/^\s*\n/, "");
    if ((!text.trim() && !(photo && !editing)) || sending) return;
    const ch = cur;
    // quick word check (portal/rules.js): a new message that breaks it is stored already blocked, so ISR can still
    // release it on the admin page; an edit that breaks it is not saved
    const why = admin ? "" : ruleHit(text);
    const dm = isDm(ch) ? conv : null, where = dm ? { ch: isBd(ch) ? "board" : "dm", cid: dm.id } : { ch };
    if (isDm(ch) && !dm) return;
    if (why && editing) {
      fsM.addDoc(fsM.collection(db, "communityBlocked"), { uid: me.uid, slug: acc.slug, name: acc.name, ...where, text: text.slice(0, MAXLEN), why, t: fsM.serverTimestamp() }).catch(() => {});
      return setNote(t("This message can't be posted in the community."));
    }
    sending = true; sendBtn.disabled = true;
    try {
      const cref = dm ? fsM.doc(db, collOf(ch), dm.id) : null;
      if (dm && !dm.exists && !editing) { // first message: the conversation starts now (before a photo: storage.rules look at it)
        await fsM.setDoc(cref, { m: dm.m, n: dm.n, s: dm.s, r: {}, t: fsM.serverTimestamp(), a: fsM.serverTimestamp() });
        dm.exists = true;
        if (cur === ch) watchChannel(); // now the messages can be read
      }
      let img = null;
      if (photo && !editing) {
        setNote(t("Uploading photo…"), "");
        const path = `${dm ? collOf(ch) + "/" + dm.id : "community/" + ch}/${me.uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`, r = stM.ref(st, path);
        await stM.uploadBytes(r, photo.blob, { contentType: "image/jpeg" });
        img = { path, url: await stM.getDownloadURL(r), w: photo.w, h: photo.h };
      }
      if (editing) {
        // an edited message is checked again (ISR's own messages are never checked)
        await fsM.updateDoc(msgRef(ch, editing), admin ? { text, edited: fsM.serverTimestamp() }
          : { text, edited: fsM.serverTimestamp(), chk: true, ok: fsM.deleteField(), why: fsM.deleteField() });
        if (cref) fsM.updateDoc(cref, { a: fsM.serverTimestamp() }).catch(() => {});
      } else {
        const d = admin ? { uid: me.uid, slug: "", name: "Ibiza Stardust Radio", isr: true, text, t: fsM.serverTimestamp() }
          : { uid: me.uid, slug: acc.slug, name: acc.name, text, t: fsM.serverTimestamp() };
        if (reply) d.reply = reply;
        if (img) d.img = img;
        if (!admin) d.chk = true; // checked by the server before the others see it
        if (why) { d.ok = false; d.why = why; }
        const nr = await fsM.addDoc(msgCol(ch), d);
        if (why) fsM.addDoc(fsM.collection(db, "communityBlocked"), { uid: me.uid, slug: acc.slug, name: acc.name, ...where, text: text.slice(0, MAXLEN), why,
          msg: nr.id, ...(img ? { img: img.url } : {}), t: fsM.serverTimestamp() }).catch(() => {});
        if (cref) // newest message of the conversation (unread mark of the other one), read for the sender
          await fsM.updateDoc(cref, { lt: fsM.serverTimestamp(), lu: MY, a: fsM.serverTimestamp(), ["r." + MY]: fsM.serverTimestamp() }).catch(() => {});
        const key = dm ? "dm" : ch, lr = fsM.doc(db, "communityMeta", "last"); // also wakes the server's check right away
        if (ch !== "test") (admin ? fsM.setDoc(lr, { [key]: fsM.serverTimestamp() }, { merge: true }) : fsM.updateDoc(lr, { [key]: fsM.serverTimestamp() })).catch(() => {});
        if (admin && ch === "announcements") askAlsoSend(nr.id);
      }
      ta.value = ""; editing = null; clearBar(); setNote(""); if (img) dropPhoto();
      list.scrollTop = list.scrollHeight;
    } catch (err) {
      setNote(err.code === "permission-denied" ? t("You can't write in the community right now.") : (err.message || String(err)));
    }
    sending = false; sendBtn.disabled = false;
  });


  // ---- the bell opens "Settings" of Mission Control (portal/community-push.js, Dragan 22.12.2026) ----
  if (!admin && !RO) {
    q(".cbell").addEventListener("click", () => opts.onBell?.());
  }

  // ---- admin: blocked messages and who is muted or blocked ----
  if (admin) {
    // residents may only update the unread-mark document, so ISR's admin page creates it once
    fsM.getDoc(fsM.doc(db, "communityMeta", "last")).then(d => d.exists() || fsM.setDoc(d.ref, { general: fsM.serverTimestamp() })).catch(() => {});
    const box = q(".cadmin");
    let blockedList = [], follow = {};
    // "Claude soll klären" (Dragan 19.12.2026): the case goes to communityFollowup, the sync job puts it into the
    // Google Sheet "ISR Chat – zu klären", Claude writes to the DJ on Instagram and reports back (status, result)
    unsub.push(fsM.onSnapshot(fsM.collection(db, "communityFollowup"), s => { follow = {}; s.forEach(d => { follow[d.id] = d.data(); }); drawAdmin(); }, () => {}));
    const followHtml = b => {
      const f = follow[b.id]; if (!f) return "";
      const done = /erledigt|geklärt/i.test(f.status || "");
      return `<p class="small"><span class="pill ${done ? "done" : "new"}">${done ? "Geklärt" : "Mario klärt per Instagram"}</span>${f.result ? " " + esc(f.result) : ""}</p>`;
    };
    // blocked messages in German for ISR (Dragan 19.12.2026): the translation the server made for the message
    // (tr.de, scripts/community_translate.py, a few seconds after sending), original text underneath
    const trMsg = {}, trWatch = {};
    const bch = b => b.ch === "dm" ? "dm_" + (b.cid || "") : b.ch === "board" ? "bd_" + (b.cid || "") : b.ch; // a blocked direct message: its conversation
    const bwhere = b => b.ch === "boardpost" ? "Blackboard-Angebot" : b.ch === "board" ? "Blackboard-Gruppenchat" : b.ch === "dm" ? "Direktnachricht" + (b.cid ? " an " + esc(convNameOf(b)) : "") : "#" + esc(b.ch);
    const convNameOf = b => { const o = String(b.cid || "").split("_").find(x => x !== b.uid) || ""; return o === "isr" ? ISR_NAME : (byUid[o]?.name || "?"); };
    const watchTr = () => {
      for (const b of blockedList) if (b.msg && b.ch && !trWatch[b.msg]) {
        trWatch[b.msg] = fsM.onSnapshot(msgRef(bch(b), b.msg), d => { trMsg[b.msg] = d.exists() ? d.data() : null; drawAdmin(); }, () => {});
        unsub.push(trWatch[b.msg]);
      }
    };
    const blockedText = b => {
      if (!b.text) return "";
      // German from the server (scripts/community_moderate.py adds de to every blocked entry, old ones too)
      if (typeof b.de === "string") return b.de && b.de.trim() !== b.text.trim() ? `<p class="pre">${esc(b.de)}</p><p class="mute small pre">Original: ${esc(b.text)}</p>` : `<p class="pre">${esc(b.text)}</p>`;
      const m = b.msg ? trMsg[b.msg] : null;
      const de = m && m.trSrc === b.text && m.tr && typeof m.tr.de === "string" ? m.tr.de : "";
      if (m && m.trSrc === b.text && (m.trLang === "de" || m.trLang === "")) return `<p class="pre">${esc(b.text)}</p>`;
      if (de && de !== b.text) return `<p class="pre">${esc(de)}</p><p class="mute small pre">Original: ${esc(b.text)}</p>`;
      if (m && m.trSrc !== b.text && m.text === b.text) return `<p class="pre">${esc(b.text)}</p><p class="mute small">Übersetzung kommt in ein paar Sekunden …</p>`;
      return `<p class="pre">${esc(b.text)}</p><p class="mute small">Übersetzung kommt in ein paar Sekunden …</p>`;
    };
    // release a blocked message (Dragan 19.12.2026): everyone sees it, its entry in the blocked list goes away
    approve = async (ch, id) => {
      try { await fsM.updateDoc(msgRef(ch, id), { ok: true, why: fsM.deleteField() }); }
      catch (err) { if (err.code !== "not-found") throw err; } // deleted in the meantime
      await Promise.all(blockedList.filter(b => b.msg === id && bch(b) === ch).map(b => fsM.deleteDoc(fsM.doc(db, "communityBlocked", b.id))));
    };
    let reports = []; // messages residents reported (portal/safety.js)
    const drawAdmin = () => {
      const active = Object.entries(mods).filter(([, m]) => m.banned || ms(m.muteUntil || 0) > Date.now());
      // blocked messages first, right at the top of the tab (Dragan 19.12.2026: "damit ich das direkt sehe")
      box.innerHTML = `<h3 style="margin-top:0">Blockierte Nachrichten (Chat-Regeln)${blockedList.length ? ` <span class="pill late">${blockedList.length}</span>` : ""}</h3><p class="mute small">Die KI-Prüfung und der Wortfilter halten alles zurück, was nicht positiv ist oder gegen die Regeln verstößt. Die anderen sehen diese Beiträge nicht, der DJ sieht nur „kann nicht gepostet werden“. „Freigeben“ zeigt den Beitrag allen.</p>
        <ul class="list">${blockedList.map(b => `<li><b>${esc(b.name)}</b> · ${bwhere(b)} · ${esc(new Date(mt(b)).toLocaleString("de-DE", { ...tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))} <span class="pill late">${esc(b.why)}</span>
          ${blockedText(b)}${followHtml(b)}${fbPhoto(b.img) ? `<button type="button" class="cimg" data-img="${esc(b.img)}"><img src="${esc(b.img)}" alt="" loading="lazy"></button>` : ""}<div class="actions">${follow[b.id] ? "" : `<button type="button" class="btn ghost" data-follow="${esc(b.id)}">Mario soll klären</button>`}<button type="button" class="btn ghost" data-who="${esc(b.uid)}" data-slug="${esc(b.slug)}" data-prof>Profil / stummschalten</button>${b.msg ? `<button type="button" class="btn" data-release="${esc(b.id)}">Freigeben</button>` : ""}<button type="button" class="btn ghost" data-unblock="${esc(b.id)}">${b.msg ? "Blockiert lassen" : "Erledigt"}</button></div></li>`).join("") || '<li class="mute small">Keine.</li>'}</ul>
        ${reports.length ? `<h3 style="margin-top:24px">Gemeldete Nachrichten <span class="pill late">${reports.length}</span></h3><p class="mute small">Von Residents oder Hörern gemeldet. „Erledigt“ entfernt nur die Meldung, nicht die Nachricht.</p>
        <ul class="list">${reports.map(r => `<li><b>${esc(r.name)}</b> · ${r.ch.startsWith("live:") ? "Live-Chat auf der Startseite" : r.ch.startsWith("dm_") ? "Direktnachricht" : r.ch.startsWith("bd_") ? "Blackboard-Gruppenchat" : "#" + esc(r.ch)} · gemeldet von ${esc(r.byName || "einem Hörer")}
          <p class="pre">${esc(r.text)}</p>${fbPhoto(r.img) ? `<button type="button" class="cimg" data-img="${esc(r.img)}"><img src="${esc(r.img)}" alt="" loading="lazy"></button>` : ""}<div class="actions"><button type="button" class="btn bad" data-repdel="${esc(r.id)}">Nachricht löschen</button>${r.ch.startsWith("live:") ? `<button type="button" class="btn bad" data-repban="${esc(r.id)}">Person im Live-Chat sperren</button>` : `<button type="button" class="btn ghost" data-who="${esc(r.uid)}" data-slug="${esc(r.slug)}">Profil / stummschalten</button>`}<button type="button" class="btn ghost" data-repdone="${esc(r.id)}">Erledigt</button></div></li>`).join("")}</ul>` : ""}
        <h3 style="margin-top:24px">Gesperrt / stumm</h3><ul class="list">${active.map(([uid, m]) => `<li><button type="button" class="cname" data-who="${esc(uid)}" data-slug="${esc(m.slug || "")}">${esc(m.name || uid)}</button> <span class="pill ${m.banned ? "late" : ""}">${m.banned ? "gesperrt" : "stumm bis " + esc(new Date(ms(m.muteUntil)).toLocaleString("de-DE", { ...tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}</span></li>`).join("") || '<li class="mute small">Niemand.</li>'}</ul>
`;
    };
    unsub.push(fsM.onSnapshot(fsM.collection(db, "communityMod"), s => { mods = {}; s.forEach(d => { mods[d.id] = d.data(); }); drawAdmin(); }, () => {}));
    unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "communityBlocked"), fsM.orderBy("t", "desc"), fsM.limit(50)), s => {
      blockedList = s.docs.map(d => ({ id: d.id, ...d.data() })); watchTr(); drawAdmin();
      if (opts.onBlocked) opts.onBlocked(blockedList.length);
    }, () => {}));
    unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "communityReports"), fsM.orderBy("t", "desc"), fsM.limit(50)), s => {
      reports = s.docs.map(d => ({ id: d.id, ...d.data() })); drawAdmin();
    }, () => {}));
    box.addEventListener("click", e => {
      const rd = e.target.closest("[data-repdone],[data-repdel],[data-repban]");
      if (rd) {
        const r = reports.find(x => x.id === (rd.dataset.repdone || rd.dataset.repdel || rd.dataset.repban)); if (!r) return;
        if (rd.dataset.repdel && !confirm("Diese Nachricht für alle löschen?")) return;
        if (rd.dataset.repban && !confirm(`Alle Nachrichten von ${r.name} im Live-Chat ausblenden?`)) return;
        // live chat on the home page (chat.js): hidden for everybody through liveMod/hidden
        const hide = o => fsM.setDoc(fsM.doc(db, "liveMod", "hidden"), o, { merge: true });
        return (rd.dataset.repban ? hide({ uids: { [r.uid]: r.name } }) : rd.dataset.repdel && r.ch.startsWith("live:") ? hide({ ids: { [r.msg]: true } }) : rd.dataset.repdel ? fsM.deleteDoc(msgRef(r.ch, r.msg)) : Promise.resolve())
          .then(() => fsM.deleteDoc(fsM.doc(db, "communityReports", r.id))).catch(err => alert(err.message || err));
      }
      const u = e.target.closest("[data-unblock]"); if (u) return fsM.deleteDoc(fsM.doc(db, "communityBlocked", u.dataset.unblock)).catch(err => alert(err.message || err));
      const fo = e.target.closest("[data-follow]");
      if (fo) {
        const b = blockedList.find(x => x.id === fo.dataset.follow); if (!b) return;
        fo.disabled = true;
        fsM.setDoc(fsM.doc(db, "communityFollowup", b.id), { uid: b.uid || "", slug: b.slug || "", name: b.name || "", ch: b.ch || "",
          text: b.text || "", de: b.de || "", why: b.why || "", msg: b.msg || "", ...(b.cid ? { cid: b.cid } : {}), by: me.email || "", status: "neu", t: fsM.serverTimestamp() })
          .catch(err => { fo.disabled = false; alert(err.message || err); });
        return;
      }
      const rel = e.target.closest("[data-release]");
      if (rel) { const b = blockedList.find(x => x.id === rel.dataset.release); if (b) approve(bch(b), b.msg).catch(err => alert(err.message || err)); return; }
      const big = e.target.closest("[data-img]"); if (big) return bigImg(big.dataset.img);
      const w = e.target.closest("[data-who]"); if (w) card(w.dataset.who, w.dataset.slug);
    });
  }

  // small one-time tip on the first visit of the chat (Dragan 19.12.2026): the chat is in your language, write in any language.
  // Once per account (communityMembers/{uid}.chatTip, set when "Got it" is tapped); test login: this browser only.
  const TIP_LS = `isr-comm-chattip-${me.uid}-${acc?.testReset || 0}`; // testReset: set by the server to show it again
  function chatTip() {
    const box = q(".ctip"); box.classList.remove("hidden");
    box.querySelector("button").onclick = () => {
      box.classList.add("hidden");
      if (acc.test || RO) { try { localStorage.setItem(TIP_LS, "1"); } catch (e) {} return; }
      fsM.setDoc(fsM.doc(db, "communityMembers", me.uid), { slug: acc.slug, name: acc.name, chatTip: true, t: fsM.serverTimestamp() }, { merge: true }).catch(() => {});
    };
  }

  // the messages are only loaded once the tab is opened (Firestore reads), the unread mark costs one read per login
  return {
    show() {
      open = true;
      if (!started) {
        started = true; pick(first);
        if (wantBd && boards.some(c => c.id === wantBd)) { const w = wantBd; wantBd = ""; pick("bd_" + w); }
        if (wantDm && convs.some(c => c.id === wantDm)) { const w = wantDm; wantDm = ""; pick("dm_" + w); }
        loadPeople().then(() => draw()).catch(() => {});
        if (!admin && !acc.test && !RO) {
          const ref = fsM.doc(db, "communityMembers", me.uid);
          fsM.getDoc(ref).then(d => { if (!(d.exists() && d.data().chatTip === true)) chatTip(); }, () => {});
          fsM.setDoc(ref, { slug: acc.slug, name: acc.name, t: fsM.serverTimestamp() }, { merge: true }).catch(() => {});
        } else if (acc?.test || RO) { try { if (!localStorage.getItem(TIP_LS)) chatTip(); } catch (e) {} }
      }
      if (!q(".cbody").classList.contains("hidden")) { draw(); list.scrollTop = list.scrollHeight; }
      badge();
    },
    hide() { open = false; badge(); },
    showResidents: drawResidents,
    // open a channel, e.g. from a push notification (/resident/#community-general)
    // a direct message: /resident/#community-dm_{conversation}
    go(ch) {
      // the blackboard: /resident/#community-board, the group chat of an offer: /resident/#community-bd_{offer}
      if (isBd(ch)) { const id = ch.slice(3); if (boards.some(c => c.id === id)) wantBd = ""; else { wantBd = RO ? "" : id; ch = "board"; } }
      else if (isDm(ch) && !RO) { wantDm = ch.slice(3); ch = "dms"; if (convs.some(c => c.id === wantDm)) { ch = "dm_" + wantDm; wantDm = ""; } }
      else if (ch === "board") ch = "board";
      else if (!CHS.some(c => c.id === ch)) ch = "general";
      if (started) pick(ch); else first = ch;
    },
    stop() { stopChannel(); unsub.forEach(f => f()); },
  };
}

// One-time note about the languages (Dragan 19.12.2026): shown in Mission Control right after the DJ picked their language
// (or, for DJs who picked it before, the next time Mission Control opens), in that language: the chat and all of Mission
// Control speak it, they can write in any language, announcements too. Once per account: communityMembers/{uid}.langNote
// (the member doc is written with merge everywhere, so the flag stays); the test login keeps it in this browser only.
export async function languageNote({ me, acc, t, LANG }) {
  const L = LANG || "en", key = `isr-comm-langnote-${me.uid}-${acc.testReset || 0}`;
  const ref = fsM.doc(db, "communityMembers", me.uid);
  if (acc.test) { try { if (localStorage.getItem(key)) return false; } catch (e) {} }
  else {
    const seen = await fsM.getDoc(ref).then(d => d.exists() && d.data().langNote === true, () => true); // can't read: don't nag
    if (seen) return false;
  }
  const box = document.createElement("div");
  box.className = "cpop"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true");
  box.innerHTML = `<div class="card"><div class="clang"><h3>${esc(t("Your chat and all of Mission Control now speak your language"))} 🌍</h3>
      <p>${esc(t("Every message here is shown in the language you chose in Mission Control: {lang}.", { lang: LANGS[L] || L }))}</p>
      <p>${esc(t("And here's the best part: you can write in any language you like, including your chosen one. Everyone else reads your messages in theirs."))}</p>
      <p>${esc(t("This takes communication among residents, and between residents and our team, to the absolute highest level and reduces misunderstandings to zero."))}</p>
      <p>${esc(t("We don't know of any other platform worldwide that communicates like this. That makes us truly unique and absolutely state of the art."))}</p>
      <p>${esc(t("From now on, all our communication with you runs in your language, including every announcement in the Announcements channel."))}</p>
      <div class="actions"><button type="button" class="btn" data-close>${esc(t("Got it"))}</button></div></div></div>`;
  box.addEventListener("click", e => { if (e.target === box || e.target.closest("[data-close]")) box.remove(); });
  document.body.appendChild(box);
  if (acc.test) { try { localStorage.setItem(key, "1"); } catch (e) {} return true; }
  fsM.setDoc(ref, { slug: acc.slug, name: acc.name, langNote: true, t: fsM.serverTimestamp() }, { merge: true }).catch(() => {});
  return true; // shown now: the "New in Mission Control" window waits for the next visit
}
