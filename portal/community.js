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
import { db, fsM, $, esc, fbPhoto, residents } from "./fb.js";
import { ruleHit } from "./rules.js?v=1";
import { LANGS } from "./i18n.js?v=12";

export const CHANNELS = [
  { id: "announcements", label: "Announcements", info: "Only Ibiza Stardust Radio posts here. News and important info for all residents.", isrOnly: true },
  { id: "general", label: "Resident Chat", info: "Talk with the other residents: music, gear, gigs, ideas." },
  { id: "collabs", label: "Collab Chat", info: "Looking for a B2B partner, a remix, a vocalist or a gig swap? Post it here." },
];
const REACT = ["🔥", "🙌", "❤️", "😂", "👏", "🎧"];
const PAGE = 60, MAXLEN = 2000;
const tz = { timeZone: "Europe/Madrid" };
const IG_BASE = "https://instagram.com/";

// opts: { root, tab, me (Firebase user), acc ({slug, name}, null for ISR), admin (bool), t, tn, LOC, unsub (array) }
export function startCommunity(opts) {
  const { root, tab, me, acc, admin, t, LOC } = opts, L = opts.LANG || "en";
  const GROUP = { hr: "hbs", bs: "hbs", sr: "hbs" }; // Croatian, Bosnian, Serbian readers understand each other's posts
  const g = l => GROUP[l] || l;
  // translation of a message for this reader ("" = show the original)
  const trOf = m => (m && m.uid !== me.uid && m.tr && m.trSrc === m.text && m.trLang && g(m.trLang) !== g(L) && typeof m.tr[L] === "string") ? m.tr[L] : "";
  const shown = m => trOf(m) || m.text;
  const unsub = [];
  const seenKey = ch => `isr-comm-seen-${me.uid}-${ch}`;
  const getSeen = ch => { try { return +localStorage.getItem(seenKey(ch)) || 0; } catch (e) { return 0; } };
  const setSeen = (ch, v) => { try { if (v > getSeen(ch)) localStorage.setItem(seenKey(ch), String(v)); } catch (e) {} };
  const ms = (x, d = 0) => x?.toMillis ? x.toMillis() : (typeof x === "number" ? x : d);
  const mt = m => ms(m.t, Date.now()); // a message still on its way has no server time yet
  const day = v => new Date(v).toLocaleDateString(LOC, { ...tz, weekday: "long", day: "numeric", month: "long" });
  const hm = v => new Date(v).toLocaleTimeString(LOC, { ...tz, hour: "2-digit", minute: "2-digit" });

  let cur = "general", first = "general", msgs = [], pins = [], limit = PAGE, last = {}, open = false, mod = {}, mods = {};
  let started = false, people = null, byUid = {}, bySlug = {}, igMap = {}, reply = null, editing = null, chUnsub = [];

  root.innerHTML = `<div class="card comm">
    <div class="ctabs" role="tablist">${CHANNELS.map(c => `<button type="button" data-ch="${c.id}"># ${esc(t(c.label))}<span class="n" hidden></span></button>`).join("")}<button type="button" data-ch="people">${esc(t("Residents"))}</button>${admin ? "" : `<button type="button" class="cbell" aria-label="${esc(t("Notifications"))}" title="${esc(t("Notifications"))}">🔔</button>`}</div>
    <div class="cpushbar hidden"></div>
    <p class="mute small cinfo"></p>
    <div class="ctip hidden"><span>🌍 ${esc(t("The whole chat appears in your chosen language. You can write in any language you like, including your chosen language. The other chat members see what you write in their own language."))}</span><button type="button" class="btn ghost">${esc(t("Got it"))}</button></div>
    <div class="cpins hidden"></div>
    <div class="cbody">
      <div class="cmsgs" aria-live="polite"></div>
      <div class="cbar hidden"><span></span><button type="button" class="linkbtn" aria-label="${esc(t("Close"))}" title="${esc(t("Close"))}">✕</button></div>
      <form class="cform"><textarea rows="1" maxlength="${MAXLEN}" placeholder="${esc(t("Write a message…"))}"></textarea><button class="btn">${esc(t("Send"))}</button></form>
      <div class="cmention hidden"></div>
      <p class="msg cnote"></p>
    </div>
    <div class="cpeople hidden"><input type="search" placeholder="${esc(t("Search residents"))}"><ul class="list"></ul></div>
    ${admin ? '<div class="cadmin"></div>' : `<p class="mute small">${esc(t("Only paying residents can see this community. Please keep it friendly and respectful."))}</p>`}
  </div>
  <div class="cpop hidden" role="dialog" aria-modal="true"><div class="card"></div></div>`;
  const q = s => root.querySelector(s);
  const list = q(".cmsgs"), form = q(".cform"), ta = form.querySelector("textarea"), note = q(".cnote"), bar = q(".cbar"), pop = q(".cpop");
  const setNote = (s, k = "err") => { note.textContent = s; note.className = "msg cnote " + (s ? k : ""); };

  // ---- people: public resident pages + everyone who opened the community (residents without a page too) ----
  async function loadPeople() {
    if (people) return people;
    const [rs, mem, ig, jd] = await Promise.all([
      residents().catch(() => []),
      fsM.getDocs(fsM.collection(db, "communityMembers")).then(s => s.docs.map(d => ({ uid: d.id, ...d.data() }))).catch(() => []),
      fetch("../residents-instagram.json", { cache: "no-store" }).then(r => r.ok ? r.json() : {}).catch(() => ({})),
      // day each paying resident joined on Patreon, also those without a page (scripts/patreon_logins.py)
      fsM.getDoc(fsM.doc(db, "public", "joined")).then(d => d.exists() ? JSON.parse(d.data().data || "{}") : {}).catch(() => ({})),
    ]);
    igMap = ig || {};
    const out = new Map();
    for (const r of rs) if (r.active !== false && r.slug) out.set(r.slug, { slug: r.slug, name: r.name, links: r.links || {}, photo: fbPhoto(r.photoUrl) || (r.photo ? "../" + r.photo : ""), page: !r.new || !!r.bio, since: r.since || "" });
    for (const m of mem) {
      const p = out.get(m.slug) || { slug: m.slug, name: m.name, links: {}, photo: "", page: false };
      p.uid = m.uid; p.seen = mt(m); out.set(m.slug, p); byUid[m.uid] = p;
    }
    // without a page and not seen in 90 days: probably not a resident any more
    // newest residents first (Dragan 16.12.2026): by the day they joined on Patreon, else the month from residents.json;
    // residents without any date at the end, A–Z
    const day = p => (jd || {})[p.slug] || (p.since ? p.since + "-01" : "");
    people = [...out.values()].filter(p => p.page || p.seen > Date.now() - 90 * 864e5)
      .sort((a, b) => day(b).localeCompare(day(a)) || String(a.name || "").localeCompare(String(b.name || "")));
    people.forEach(p => { bySlug[p.slug] = p; });
    return people;
  }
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
    const at = mt(m), p = m.isr ? null : (byUid[m.uid] || bySlug[m.slug]);
    const mine = m.uid === me.uid, newDay = !prev || day(mt(prev)) !== day(at);
    const same = !newDay && prev && prev.uid === m.uid && at - mt(prev) < 5 * 60000 && !m.reply;
    const counts = {}; for (const e of Object.values(m.react || {})) counts[e] = (counts[e] || 0) + 1;
    const myR = (m.react || {})[me.uid];
    const name = m.isr ? "Ibiza Stardust Radio" : m.name;
    const canWrite = !(CHANNELS.find(c => c.id === cur).isrOnly && !admin);
    return `${newDay ? `<div class="cday">${esc(day(at))}</div>` : ""}<div class="cm${same ? " same" : ""}${m.isr ? " isr" : ""}${m.pinned ? " pinned" : ""}" data-id="${esc(m.id)}">
      ${same ? '<span class="cav sp"></span>' : m.isr ? '<img class="cav" src="../img/favicon-64.png" alt="">' : `<button type="button" class="cavb" data-who="${esc(m.uid)}" data-slug="${esc(m.slug)}">${avatar(p, m.name)}</button>`}
      <div class="cmain">
        ${same ? "" : `<div class="chead">${m.isr ? `<b>${esc(name)}</b> <span class="pill done">ISR</span>` : `<button type="button" class="cname" data-who="${esc(m.uid)}" data-slug="${esc(m.slug)}">${esc(name)}</button>`} <time>${esc(hm(at))}</time>${m.pinned ? ` <span class="pill new">📌 ${esc(t("Pinned"))}</span>` : ""}</div>`}
        ${m.reply ? `<button type="button" class="cquote" data-jump="${esc(m.reply.id || "")}"><b>${esc(m.reply.name || "")}</b> ${esc(String(quoted(m.reply)).slice(0, 140))}</button>` : ""}
        <div class="ctext">${fmt(shown(m))}${m.edited ? ` <span class="mute small">(${esc(t("edited"))})</span>` : ""}</div>
        ${Object.keys(counts).length ? `<div class="creact">${Object.entries(counts).map(([e, n]) => `<button type="button" data-react="${e}"${myR === e ? ' class="on"' : ""}>${e} ${n}</button>`).join("")}</div>` : ""}
        <div class="cact">
          <span class="cpick hidden">${REACT.map(e => `<button type="button" data-react="${e}">${e}</button>`).join("")}</span>
          <button type="button" data-a="react" aria-label="${esc(t("React"))}" title="${esc(t("React"))}">☺︎+</button>
          ${canWrite ? `<button type="button" data-a="reply">${esc(t("Reply"))}</button>` : ""}
          ${mine ? `<button type="button" data-a="edit">${esc(t("Edit"))}</button>` : ""}
          ${mine || admin ? `<button type="button" data-a="del">${esc(t("Delete"))}</button>` : ""}
          ${admin ? `<button type="button" data-a="pin">${m.pinned ? "Lösen" : "Anpinnen"}</button>` : ""}
        </div>
      </div></div>`;
  }

  // the quoted text of a reply, in the reader's language when the quoted message is loaded and translated
  function quoted(rp) {
    const o = msgs.find(x => x.id === rp.id) || pins.find(x => x.id === rp.id);
    return (o && trOf(o)) || rp.text || "";
  }
  function draw() {
    if (!started) return;
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 120;
    const ch = CHANNELS.find(c => c.id === cur);
    list.innerHTML = (msgs.length >= limit ? `<div class="cmore"><button type="button" class="btn ghost">${esc(t("Load older messages"))}</button></div>` : "")
      + (msgs.map((m, i) => msgHtml(m, msgs[i - 1])).join("") || `<p class="mute cempty">${esc(t("No messages yet. Say hi!"))}</p>`);
    if (nearBottom || !list.dataset.drawn) list.scrollTop = list.scrollHeight;
    list.dataset.drawn = "1";
    const pb = q(".cpins");
    pb.classList.toggle("hidden", !pins.length);
    pb.innerHTML = pins.map(m => `<button type="button" data-jump="${esc(m.id)}">📌 <b>${esc(m.isr ? "Ibiza Stardust Radio" : m.name)}</b> ${esc(shown(m).slice(0, 160))}${shown(m).length > 160 ? "…" : ""}</button>`).join("");
    const muted = !admin && (mod.banned || ms(mod.muteUntil || 0) > Date.now());
    const closed = !!ch.isrOnly && !admin;
    form.classList.toggle("hidden", closed);
    ta.disabled = muted; form.querySelector("button").disabled = muted;
    const mutedText = t("You can't write in the community right now.");
    if (muted) setNote(mutedText); else if (note.textContent === mutedText) setNote("");
    // the newest message is read; the server time in communityMeta can be a moment later than the one seen here
    if (open && msgs.length) { setSeen(cur, Math.max(mt(msgs[msgs.length - 1]), ms(last[cur] || 0))); badge(); }
  }

  // ---- unread marks: one small document with the newest time per channel ----
  function badge() {
    let n = 0;
    for (const c of CHANNELS) {
      const v = ms(last[c.id] || 0), un = !!last[c.id] && v > getSeen(c.id) && !(open && cur === c.id);
      const el = root.querySelector(`[data-ch="${c.id}"] .n`); el.hidden = !un; el.textContent = "•";
      if (un) n++;
    }
    if (tab) tab.innerHTML = esc(t("Community / Chats")) + (n ? `<span class="n">${n}</span>` : "");
  }
  unsub.push(fsM.onSnapshot(fsM.doc(db, "communityMeta", "last"), d => { last = d.exists() ? d.data() : {}; badge(); }, () => {}));
  if (!admin) unsub.push(fsM.onSnapshot(fsM.doc(db, "communityMod", me.uid), d => { mod = d.exists() ? d.data() : {}; if (mod.banned) blocked(); else draw(); }, () => {}));
  function blocked() {
    stopChannel();
    root.querySelector(".comm").innerHTML = `<p class="mute">${esc(t("You don't have access to the community."))}</p>`;
  }

  // ---- channel ----
  function stopChannel() { chUnsub.forEach(f => f()); chUnsub = []; }
  function watchChannel() {
    stopChannel();
    const col = fsM.collection(db, "community", cur, "msgs");
    chUnsub.push(fsM.onSnapshot(fsM.query(col, fsM.orderBy("t", "desc"), fsM.limit(limit)), s => {
      msgs = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(m => typeof m.text === "string").reverse(); draw();
    }, () => { list.innerHTML = `<p class="mute">${esc(t("The community could not be loaded right now."))}</p>`; }));
    chUnsub.push(fsM.onSnapshot(fsM.query(col, fsM.where("pinned", "==", true)), s => {
      pins = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(m => typeof m.text === "string").sort((a, b) => mt(b) - mt(a)); draw();
    }, () => {}));
  }
  function pick(ch) {
    root.querySelectorAll("[data-ch]").forEach(b => b.setAttribute("aria-selected", b.dataset.ch === ch));
    const peopleView = ch === "people";
    q(".cbody").classList.toggle("hidden", peopleView); q(".cpins").classList.toggle("hidden", peopleView || !pins.length);
    q(".cpeople").classList.toggle("hidden", !peopleView);
    if (peopleView) { q(".cinfo").textContent = t("All residents. Tap a name to see their links and follow each other."); return drawPeople(); }
    if (ch !== cur || !chUnsub.length) { cur = ch; limit = PAGE; msgs = []; pins = []; list.dataset.drawn = ""; list.innerHTML = `<p class="mute">${esc(t("Loading…"))}</p>`; clearBar(); watchChannel(); }
    q(".cinfo").textContent = t(CHANNELS.find(c => c.id === ch).info);
    badge();
  }
  root.querySelector(".ctabs").addEventListener("click", e => { const b = e.target.closest("[data-ch]"); if (b) pick(b.dataset.ch); });

  // ---- residents list with Instagram buttons ----
  async function drawPeople() {
    const ul = q(".cpeople ul"); ul.innerHTML = `<li class="mute">${esc(t("Loading…"))}</li>`;
    const all = await loadPeople(), f = q(".cpeople input").value.trim().toLowerCase();
    ul.innerHTML = all.filter(p => !f || p.name.toLowerCase().includes(f)).map(p => {
      const ig = instagram(p);
      return `<li class="cperson"><button type="button" class="cavb" data-slug="${esc(p.slug)}" data-who="${esc(p.uid || "")}">${avatar(p, p.name)}</button>
        <button type="button" class="cname" data-slug="${esc(p.slug)}" data-who="${esc(p.uid || "")}">${esc(p.name)}</button>
        ${ig ? `<a class="btn ghost small" href="${esc(ig)}" target="_blank" rel="noopener">${window.ISR_LINKS?.icon("instagram") || ""} ${esc(t("Follow on Instagram"))}</a>` : ""}</li>`;
    }).join("") || `<li class="mute">–</li>`;
  }
  q(".cpeople input").addEventListener("input", drawPeople);
  q(".cpeople ul").addEventListener("click", e => { const w = e.target.closest(".cname,.cavb"); if (w) card(w.dataset.who, w.dataset.slug); });

  // ---- profile card ----
  async function card(uid, slug) {
    await loadPeople();
    const p = byUid[uid] || bySlug[slug] || { slug, name: (msgs.find(m => m.uid === uid) || {}).name || slug, links: {} };
    const links = { ...(p.links || {}) }; const ig = instagram(p); if (ig && !links.instagram) links.instagram = ig;
    const icons = window.ISR_LINKS ? window.ISR_LINKS.html(links) : "";
    const m = uid && mods[uid] || {};
    pop.querySelector(".card").innerHTML = `<div class="cprof">${p.photo ? `<img src="${esc(p.photo)}" alt="">` : avatar(p, p.name)}<div><h3>${esc(p.name)}</h3>
      ${p.page ? `<p class="small"><a href="../#dj-${encodeURIComponent(p.slug)}" target="_blank" rel="noopener">${esc(t("Resident page"))} →</a></p>` : ""}
      <div class="slinks">${icons || `<span class="mute small">${esc(t("No links yet."))}</span>`}</div>
      ${ig ? `<div class="actions"><a class="btn" href="${esc(ig)}" target="_blank" rel="noopener">${esc(t("Follow on Instagram"))}</a></div>` : ""}</div></div>
      ${admin && uid ? `<div class="cmod"><p class="small mute">${m.banned ? "Gesperrt" : ms(m.muteUntil || 0) > Date.now() ? "Stumm bis " + esc(new Date(ms(m.muteUntil)).toLocaleString("de-DE", { ...tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) + " Ibiza" : "Kann schreiben"}</p>
        <div class="actions"><button class="btn ghost" data-mod="mute1">24 Std. stumm</button><button class="btn ghost" data-mod="mute7">7 Tage stumm</button><button class="btn bad" data-mod="ban">Sperren</button>${m.banned || m.muteUntil ? '<button class="btn ghost" data-mod="free">Freigeben</button>' : ""}</div></div>` : ""}
      <div class="actions"><button type="button" class="btn ghost" data-close>${esc(t("Close"))}</button></div>`;
    pop.dataset.uid = uid || ""; pop.dataset.name = p.name; pop.dataset.slug = p.slug;
    pop.classList.remove("hidden");
  }
  pop.addEventListener("click", async e => {
    if (e.target === pop || e.target.closest("[data-close]")) return pop.classList.add("hidden");
    const b = e.target.closest("[data-mod]"); if (!b || !admin) return;
    const uid = pop.dataset.uid, ref = fsM.doc(db, "communityMod", uid), base = { name: pop.dataset.name, slug: pop.dataset.slug, by: me.email || "", t: fsM.serverTimestamp() };
    const v = { mute1: { muteUntil: fsM.Timestamp.fromMillis(Date.now() + 864e5), banned: false }, mute7: { muteUntil: fsM.Timestamp.fromMillis(Date.now() + 7 * 864e5), banned: false },
      ban: { banned: true }, free: { banned: false, muteUntil: null } }[b.dataset.mod];
    if (b.dataset.mod === "ban" && !confirm(`${pop.dataset.name} aus der Community sperren? Lesen und Schreiben sind dann nicht mehr möglich.`)) return;
    try { await fsM.setDoc(ref, { ...base, ...v }, { merge: true }); pop.classList.add("hidden"); } catch (err) { alert(err.message || err); }
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape") pop.classList.add("hidden"); });

  // ---- message actions ----
  list.addEventListener("click", async e => {
    const more = e.target.closest(".cmore button"); if (more) { limit += PAGE; list.dataset.drawn = "1"; return watchChannel(); }
    const who = e.target.closest("[data-who],[data-slug]"); if (who && (who.classList.contains("cname") || who.classList.contains("cavb"))) return card(who.dataset.who, who.dataset.slug);
    const jump = e.target.closest("[data-jump]"); if (jump) return jumpTo(jump.dataset.jump);
    const row = e.target.closest(".cm"); if (!row) return;
    const m = msgs.find(x => x.id === row.dataset.id); if (!m) return;
    const ref = fsM.doc(db, "community", cur, "msgs", m.id);
    const r = e.target.closest("[data-react]");
    if (r) {
      const mine = (m.react || {})[me.uid] === r.dataset.react;
      row.querySelector(".cpick")?.classList.add("hidden");
      return fsM.updateDoc(ref, { ["react." + me.uid]: mine ? fsM.deleteField() : r.dataset.react }).catch(err => setNote(err.message || String(err)));
    }
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (a === "react") return row.querySelector(".cpick").classList.toggle("hidden");
    if (a === "reply") { editing = null; reply = { id: m.id, name: m.isr ? "Ibiza Stardust Radio" : m.name, text: m.text.slice(0, 140) }; showBar(t("Replying to {name}", { name: reply.name })); return ta.focus(); }
    if (a === "edit") { reply = null; editing = m.id; ta.value = m.text; showBar(t("Editing your message")); grow(); return ta.focus(); }
    if (a === "del") { if (confirm(t("Delete this message?"))) fsM.deleteDoc(ref).catch(err => setNote(err.message || String(err))); return; }
    if (a === "pin" && admin) return fsM.updateDoc(ref, { pinned: !m.pinned }).catch(err => setNote(err.message || String(err)));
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

  let sending = false;
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const text = ta.value.replace(/\s+$/, "").replace(/^\s*\n/, "");
    if (!text.trim() || sending) return;
    const ch = cur;
    if (!admin) {
      const why = ruleHit(text);
      if (why) {
        fsM.addDoc(fsM.collection(db, "communityBlocked"), { uid: me.uid, slug: acc.slug, name: acc.name, ch, text: text.slice(0, MAXLEN), why, t: fsM.serverTimestamp() }).catch(() => {});
        return setNote(t("This message can't be posted in the community."));
      }
    }
    sending = true; form.querySelector("button").disabled = true;
    try {
      if (editing) {
        await fsM.updateDoc(fsM.doc(db, "community", ch, "msgs", editing), { text, edited: fsM.serverTimestamp() });
      } else {
        const d = admin ? { uid: me.uid, slug: "", name: "Ibiza Stardust Radio", isr: true, text, t: fsM.serverTimestamp() }
          : { uid: me.uid, slug: acc.slug, name: acc.name, text, t: fsM.serverTimestamp() };
        if (reply) d.reply = reply;
        await fsM.addDoc(fsM.collection(db, "community", ch, "msgs"), d);
        const lr = fsM.doc(db, "communityMeta", "last");
        (admin ? fsM.setDoc(lr, { [ch]: fsM.serverTimestamp() }, { merge: true }) : fsM.updateDoc(lr, { [ch]: fsM.serverTimestamp() })).catch(() => {});
      }
      ta.value = ""; editing = null; clearBar(); setNote("");
      list.scrollTop = list.scrollHeight;
    } catch (err) {
      setNote(err.code === "permission-denied" ? t("You can't write in the community right now.") : (err.message || String(err)));
    }
    sending = false; form.querySelector("button").disabled = false;
  });


  // ---- push notifications (portal/community-push.js, Dragan 17.12.2026); residents only, loaded with the tab ----
  if (!admin) {
    const bell = q(".cbell");
    import("./community-push.js?v=2").then(m => {
      const p = m.startCommunityPush({ me, t, LANG: opts.LANG, channels: CHANNELS, bar: q(".cpushbar"), pop: pop,
        onState: on => bell.classList.toggle("on", on) });
      bell.addEventListener("click", () => p.open());
    }).catch(err => { console.error(err); bell.hidden = true; });
  }

  // ---- admin: blocked messages and who is muted or blocked ----
  if (admin) {
    // residents may only update the unread-mark document, so ISR's admin page creates it once
    fsM.getDoc(fsM.doc(db, "communityMeta", "last")).then(d => d.exists() || fsM.setDoc(d.ref, { general: fsM.serverTimestamp() })).catch(() => {});
    const box = q(".cadmin");
    let blockedList = [];
    const drawAdmin = () => {
      const active = Object.entries(mods).filter(([, m]) => m.banned || ms(m.muteUntil || 0) > Date.now());
      box.innerHTML = `<h3 style="margin-top:24px">Gesperrt / stumm</h3><ul class="list">${active.map(([uid, m]) => `<li><button type="button" class="cname" data-who="${esc(uid)}" data-slug="${esc(m.slug || "")}">${esc(m.name || uid)}</button> <span class="pill ${m.banned ? "late" : ""}">${m.banned ? "gesperrt" : "stumm bis " + esc(new Date(ms(m.muteUntil)).toLocaleString("de-DE", { ...tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}</span></li>`).join("") || '<li class="mute small">Niemand.</li>'}</ul>
        <h3 style="margin-top:24px">Blockierte Nachrichten (Hausregeln)</h3><p class="mute small">Diese Nachrichten wurden nicht gepostet. Der DJ sah nur „kann nicht gepostet werden“.</p>
        <ul class="list">${blockedList.map(b => `<li><b>${esc(b.name)}</b> · #${esc(b.ch)} · ${esc(new Date(mt(b)).toLocaleString("de-DE", { ...tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))} <span class="pill late">${esc(b.why)}</span>
          <p class="pre">${esc(b.text)}</p><div class="actions"><button type="button" class="btn ghost" data-who="${esc(b.uid)}" data-slug="${esc(b.slug)}" data-prof>Profil / stummschalten</button><button type="button" class="btn ghost" data-unblock="${esc(b.id)}">Erledigt</button></div></li>`).join("") || '<li class="mute small">Keine.</li>'}</ul>`;
    };
    unsub.push(fsM.onSnapshot(fsM.collection(db, "communityMod"), s => { mods = {}; s.forEach(d => { mods[d.id] = d.data(); }); drawAdmin(); }, () => {}));
    unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "communityBlocked"), fsM.orderBy("t", "desc"), fsM.limit(50)), s => {
      blockedList = s.docs.map(d => ({ id: d.id, ...d.data() })); drawAdmin();
      if (opts.onBlocked) opts.onBlocked(blockedList.length);
    }, () => {}));
    box.addEventListener("click", e => {
      const u = e.target.closest("[data-unblock]"); if (u) return fsM.deleteDoc(fsM.doc(db, "communityBlocked", u.dataset.unblock)).catch(err => alert(err.message || err));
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
      if (acc.test) { try { localStorage.setItem(TIP_LS, "1"); } catch (e) {} return; }
      fsM.setDoc(fsM.doc(db, "communityMembers", me.uid), { slug: acc.slug, name: acc.name, chatTip: true, t: fsM.serverTimestamp() }, { merge: true }).catch(() => {});
    };
  }

  // the messages are only loaded once the tab is opened (Firestore reads), the unread mark costs one read per login
  return {
    show() {
      open = true;
      if (!started) {
        started = true; pick(first);
        loadPeople().then(() => draw()).catch(() => {});
        if (!admin && !acc.test) {
          const ref = fsM.doc(db, "communityMembers", me.uid);
          fsM.getDoc(ref).then(d => { if (!(d.exists() && d.data().chatTip === true)) chatTip(); }, () => {});
          fsM.setDoc(ref, { slug: acc.slug, name: acc.name, t: fsM.serverTimestamp() }, { merge: true }).catch(() => {});
        } else if (acc?.test) { try { if (!localStorage.getItem(TIP_LS)) chatTip(); } catch (e) {} }
      }
      if (cur !== "people") { draw(); list.scrollTop = list.scrollHeight; }
      badge();
    },
    hide() { open = false; badge(); },
    // open a channel, e.g. from a push notification (/resident/#community-general)
    go(ch) { if (!CHANNELS.some(c => c.id === ch)) ch = "general"; if (started) pick(ch); else first = ch; },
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
