// Live chat for the show that is on air: the last messages under the player mixing website chat (Firebase Realtime
// Database, one list per set) with the comments under the on-air DJ's Instagram poster (instagram.json, GitHub Action;
// the DJ's handle comes from residents-instagram.json).
// Hidden while no DJ show runs. The DJ reads each set's messages later in the resident area.
(() => {
  const box = document.getElementById("chat");
  if (!box) return;
  const FB_SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
  const MAX_LOG = 500, COOLDOWN = 5000;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = u => typeof u === "string" && /^https:\/\/(www\.)?instagram\.com\//.test(u) ? u : "";
  const getJSON = u => fetch(u, { cache: "no-store" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
  const store = { get: k => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
  const IG = '<svg class="ig" viewBox="0 0 24 24" aria-label="Instagram" role="img"><rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="6.5" r="1.3" fill="currentColor"/></svg>';
  const fmt = ts => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" }).format(new Date(ts));

  // moderation: word list shared with the Instagram fetcher (moderation.json), links and spam patterns
  let BAD = [];
  const norm = s => String(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[0@]/g, "o").replace(/[1!|]/g, "i").replace(/3/g, "e").replace(/4/g, "a").replace(/[5$]/g, "s").replace(/7/g, "t");
  const isBad = s => { const n = norm(s), flat = n.replace(/[^a-z]/g, ""); return BAD.some(w => w.length > 4 ? flat.includes(w) : new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(n)); };
  const hasLink = s => /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|de|io|ly|me|ru|xyz|top|info|biz|link|click)\b)/i.test(s);
  const tidy = s => String(s).replace(/[\u0000-\u001f​-‏‪-‮]/g, "").replace(/\s+/g, " ").replace(/(.)\1{5,}/g, "$1$1$1").trim();
  function check(nick, msg) {
    if (nick.length < 2 || nick.length > 24) return "Please pick a nickname with 2 to 24 characters.";
    if (!msg) return "Type a message first.";
    if (msg.length > 200) return "Please keep it under 200 characters.";
    if (hasLink(msg) || hasLink(nick)) return "Links aren't allowed in the chat.";
    if (isBad(msg) || isBad(nick)) return "Let's keep it friendly. That message wasn't sent.";
    if (msg.replace(/[^A-Z]/g, "").length > 12 && msg === msg.toUpperCase()) return "No need to shout.";
    return "";
  }

  // the chat only exists while a DJ show is on air (index.html announces it with an "isr:live" event).
  // Every set gets its own message list, which the DJ reads later in the resident area.
  const GRACE = 15 * 60000; // keep the chat open a little after the show for late listeners
  const slugify = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  const dayStart = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
  let live = null, chat = [], insta = [], igPosts = [], igHandles = {}, igLink = "https://www.instagram.com/ibizastardustradio", send = null, lastSent = 0;
  let fb = null, offSet = null, watchGone = () => {};

  box.className = "chat"; box.hidden = true;
  box.innerHTML = `<div class="bar"><span class="lbl">Live chat</span><button class="open" aria-expanded="false" aria-controls="chatPanel">Chat</button><div class="tk" aria-label="Latest chat messages"><div class="tr"></div></div></div>
  <div class="pn" id="chatPanel" hidden><p class="to"></p><ul class="log" aria-live="polite"></ul><form hidden><p class="as" hidden></p><input class="nick" maxlength="24" placeholder="Nickname" aria-label="Nickname" autocomplete="nickname"><input class="msg" maxlength="200" placeholder="Say something about the set" aria-label="Message" enterkeyhint="send"><button>Send</button></form><p class="note"></p></div>`;
  const tr = box.querySelector(".tr"), log = box.querySelector(".log"), form = box.querySelector("form"), pn = box.querySelector(".pn"), btn = box.querySelector(".open"), note = box.querySelector(".note"), lbl = box.querySelector(".lbl"), to = box.querySelector(".to");
  const nickIn = form.querySelector(".nick"), msgIn = form.querySelector(".msg"), asEl = form.querySelector(".as");
  nickIn.value = store.get("isr-nick");
  // DJs and guests logged in to Mission Control on this site chat under their DJ name, no nickname to pick (Dragan 19.12.2026)
  let me = null;
  const setMe = m => {
    me = m; nickIn.hidden = !!me; asEl.hidden = !me;
    if (me) asEl.textContent = `You're chatting as ${me.name}`;
  };

  btn.addEventListener("click", () => { const o = pn.hidden; pn.hidden = !o; btn.setAttribute("aria-expanded", o); btn.textContent = o ? "Close" : "Chat"; if (o) { log.scrollTop = log.scrollHeight; if (box.getBoundingClientRect().bottom > innerHeight - 90) box.scrollIntoView({ block: "end", behavior: "smooth" }); (canSend() ? (me || nickIn.value ? msgIn : nickIn) : btn).focus(); } });

  const canSend = () => !!(send && live && !live.preview);
  const inSet = t => live && (live.preview || t >= live.start - 5 * 60000 && (!live.end || t <= live.end + GRACE));
  // Instagram comments count only when they are under the poster of the DJ who is on air (Dragan, 12.12.2026)
  const djHandle = () => live && (igHandles[live.slug] || "").toLowerCase();
  const forDj = h => { const me = djHandle(); return Array.isArray(h) && (h.includes("*") || (!!me && h.includes(me))); };
  const djPost = () => { const p = igPosts.filter(p => forDj(p.h)).sort((a, b) => b.t - a.t); return (p.find(x => live && x.t <= live.start) || p[0] || {}).url || ""; };
  const merged = () => [...chat, ...insta.filter(c => forDj(c.h) && inSet(c.t))].filter(m => !gone.ids[m.id] && !gone.uids[m.u] && !blocked[m.u]).sort((a, b) => a.t - b.t);
  // Report a message, block a person (30.12.2026; Apple asks for both in apps with a chat, App Review Guidelines 1.2).
  // Blocking counts on this device only. Reports go to the admin page (Community), where ISR can hide a message or a
  // person for everybody (Firestore liveMod/hidden).
  let blocked = {}, gone = { ids: {}, uids: {} }, myId = "", flag = "", report = null;
  try { blocked = JSON.parse(store.get("isr-chat-blocked")) || {}; } catch (e) {}
  const flagBtns = m => !m.u || m.u === myId ? "" : flag !== m.id ? `<button type="button" class="fl" data-f="open" data-id="${esc(m.id)}" aria-label="Report or block">⋯</button>`
    : `<span class="fls"><button type="button" data-f="report" data-id="${esc(m.id)}">Report</button><button type="button" data-f="block" data-id="${esc(m.id)}">Block ${esc(m.n)}</button></span>`;
  const item = m => `<span class="it">${m.ig ? IG : ""}<b>${esc(m.n)}</b> ${esc(m.m)}</span>`;
  // what stands under the player: "list" = the last three messages, "still" = only the newest,
  // "rotate" = the recent messages one after another every few seconds. Try one with ?chat=list|still|rotate.
  const MODE = ["list", "still", "rotate"].find(x => x === new URLSearchParams(location.search).get("chat")) || "rotate";
  const line = (m, isNew) => `<p class="it${isNew ? " new" : ""}">${m.ig ? IG : ""}<b>${esc(m.n)}</b> <span class="tx">${esc(m.m)}</span></p>`;
  let shown = [], pool = [], at = 0, newest = "";
  function drawTicker() {
    const all = merged();
    if (!all.length) { shown = []; pool = []; newest = ""; tr.innerHTML = `<p class="empty">Say hi to ${esc(live ? live.name : "the DJ")}. Every message is saved for them.</p>`; return; }
    if (MODE === "rotate") {
      pool = all.slice(-10);
      const last = pool[pool.length - 1].id;
      if (last !== newest) { newest = last; at = pool.length - 1; showAt(); } // a new message is shown right away
      return;
    }
    const list = all.slice(MODE === "list" ? -3 : -1), ids = list.map(m => m.id);
    if (ids.join() === shown.join()) return;
    tr.innerHTML = list.map(m => line(m, !shown.includes(m.id))).join("");
    shown = ids;
  }
  function showAt() { if (pool[at]) tr.innerHTML = line(pool[at], true); }
  if (MODE === "rotate") setInterval(() => { if (live && pool.length > 1 && !document.hidden) { at = (at + 1) % pool.length; showAt(); } }, 5000);
  const refresh = (now) => {
    if (!live) return;
    const list = merged().slice(-MAX_LOG);
    log.innerHTML = list.map(m => `<li>${m.ig ? IG : ""}<b>${esc(m.n)}</b>${esc(m.m)}<time>${fmt(m.t)}</time>${flagBtns(m)}</li>`).join("") || '<li class="mute">No messages yet. Be the first!</li>';
    if (Object.keys(blocked).length) log.insertAdjacentHTML("beforeend", '<li class="mute"><button type="button" class="fl" data-f="unblock">Show blocked people again</button></li>');
    if (!pn.hidden && !flag) log.scrollTop = log.scrollHeight;
    drawTicker();
  };
  const setNote = () => {
    if (!live) return;
    const post = djPost(), ig = post ? `<a href="${esc(post)}" target="_blank" rel="noopener">${esc(live.name)}'s poster on Instagram</a>` : "";
    const over = live.end && Date.now() > live.end;
    form.hidden = !canSend();
    note.innerHTML = live.preview ? "Preview: sending is switched off." : !send ? (ig ? `Comment on ${ig} and your message shows up here.` : "")
      : `${over ? "The set just ended, the chat stays open a few more minutes. " : ""}Be nice, no links.${ig ? ` Comments on ${ig} count too.` : ""}`;
  };
  function show(L) {
    live = L; chat = [];
    lbl.textContent = "Live chat · " + L.name;
    to.textContent = `Your messages go to ${L.name}, who reads them after the set.`;
    box.hidden = false; setNote(); refresh(true); watchSet();
  }
  function hide() {
    if (offSet) { offSet(); offSet = null; }
    live = null; chat = []; shown = []; pool = []; newest = ""; box.hidden = true; pn.hidden = true; btn.textContent = "Chat"; btn.setAttribute("aria-expanded", "false");
  }
  addEventListener("isr:live", e => {
    const d = e.detail, now = Date.now();
    if (d && d.name) {
      const start = d.start || dayStart(), id = `${slugify(d.slug || d.name) || "dj"}__${start}`;
      if (!live || live.id !== id) show({ id, slug: slugify(d.slug || d.name), name: String(d.name).slice(0, 80), start, end: d.end || 0, preview: !!d.preview });
      else if (d.end && d.end !== live.end) { live.end = d.end; setNote(); }
    } else if (live && !(live.end && now < live.end + GRACE)) hide();
    else if (live) setNote();
  });
  log.addEventListener("click", async e => {
    const b = e.target.closest("[data-f]"); if (!b) return;
    const f = b.dataset.f, m = merged().find(x => x.id === b.dataset.id);
    if (f === "open") { flag = b.dataset.id; refresh(); return; }
    if (f === "unblock") { blocked = {}; store.set("isr-chat-blocked", "{}"); refresh(); return; }
    flag = "";
    if (m && f === "block") { blocked[m.u] = 1; store.set("isr-chat-blocked", JSON.stringify(blocked)); note.textContent = `You won't see messages from ${m.n} any more.`; }
    if (m && f === "report") { b.disabled = true; try { await report(m); note.textContent = "Thank you. We'll look at the message."; } catch (e2) { note.textContent = "Couldn't send right now. Please try again in a moment."; } }
    refresh();
  });
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const nick = me ? me.name : tidy(nickIn.value), msg = tidy(msgIn.value), err = check(nick, msg);
    if (err) { note.textContent = err; return; }
    if (!canSend()) return;
    if (Date.now() - lastSent < COOLDOWN) { note.textContent = "Slow down a little, one message every few seconds."; return; }
    const b = form.querySelector("button"); b.disabled = true;
    try {
      await send(nick, msg);
      lastSent = Date.now(); if (!me) store.set("isr-nick", nick); msgIn.value = ""; setNote();
    } catch (e2) { note.textContent = "Couldn't send right now. Please try again in a moment."; }
    b.disabled = false; msgIn.focus();
  });

  // Instagram comments, written by the scheduled GitHub Action
  async function loadInsta() {
    try {
      const d = await getJSON("instagram.json");
      if (d.profile && safeUrl(d.profile)) igLink = d.profile;
      const hs = h => Array.isArray(h) ? h.map(x => String(x).toLowerCase()) : [];
      igPosts = (d.posts || []).filter(p => p && safeUrl(p.url)).map(p => ({ url: p.url, h: hs(p.h), t: Date.parse(p.ts) || 0 }));
      insta = (d.items || []).filter(c => c && c.user && c.text && !isBad(c.text) && !isBad(c.user)).slice(0, 1000)
        .map(c => ({ id: "ig" + c.id, n: "@" + String(c.user).slice(0, 30), u: "ig:" + String(c.user).slice(0, 30).toLowerCase(), m: tidy(c.text).slice(0, 200), t: Date.parse(c.ts) || 0, ig: true, h: hs(c.h) }));
      setNote(); refresh();
    } catch (e) {}
  }

  // website chat over Firebase (anonymous sign-in, database rules enforce length and rate limit)
  async function startChat(cfg) {
    const [{ initializeApp }, { getAuth, signInAnonymously, onAuthStateChanged }, db] = await Promise.all(["firebase-app.js", "firebase-auth.js", "firebase-database.js"].map(f => import(FB_SDK + f)));
    const app = initializeApp(cfg), auth = getAuth(app), base = db.getDatabase(app);
    // same Firebase app as Mission Control (portal/fb.js), so a DJ or guest logged in there is logged in here too.
    // Wait for the saved login before an anonymous sign-in, or the chat would log them out of Mission Control.
    await auth.authStateReady();
    const user = async () => auth.currentUser || (await signInAnonymously(auth)).user;
    onAuthStateChanged(auth, async u => {
      myId = u ? u.uid : "";
      if (!u || u.isAnonymous) { setMe(null); return; }
      try {
        const fs = await import(FB_SDK + "firebase-firestore.js");
        const d = await fs.getDoc(fs.doc(fs.getFirestore(app), "access", u.uid)), a = d.exists() ? d.data() : null;
        const name = a && !a.disabled ? tidy(a.name || "").slice(0, 24) : "";
        if (auth.currentUser === u) setMe(name.length >= 2 ? { name, guest: a.role === "guest" } : null);
      } catch (e) { setMe(null); }
    });
    fb = { db, base, user };
    const store2 = async () => { const fs = await import(FB_SDK + "firebase-firestore.js"); return { fs, d: fs.getFirestore(app) }; };
    // one report per person and message (the id), so nobody can flood the admin page with the same one
    report = async m => {
      const u = await user(), { fs, d } = await store2(), id = m.id.slice(0, 40);
      await fs.setDoc(fs.doc(d, "communityReports", `live_${u.uid}_${id}`), { by: u.uid, byName: "", uid: m.u, slug: "", name: m.n, ch: "live:" + live.id, msg: id, text: m.m, img: "", t: fs.serverTimestamp() });
    };
    // what ISR has hidden for everybody; only looked up once there are messages to show
    watchGone = () => { watchGone = () => {}; store2().then(({ fs, d }) => fs.onSnapshot(fs.doc(d, "liveMod", "hidden"), s => { const v = s.data() || {}; gone = { ids: v.ids || {}, uids: v.uids || {} }; refresh(); }, () => {})).catch(() => {}); };
    if (chat.length) watchGone();
    send = async (n, m) => {
      const u = await user(), id = live.id;
      const key = db.push(db.ref(base, "chat/" + id)).key;
      await db.update(db.ref(base), { [`chat/${id}/${key}`]: { n, m, u: u.uid, t: db.serverTimestamp() }, ["last/" + u.uid]: db.serverTimestamp() });
      refresh(true);
    };
    if (live) { setNote(); watchSet(); }
  }
  // follow the messages of the running set, and note the set once so the DJ finds it in the resident area
  function watchSet() {
    if (offSet) { offSet(); offSet = null; }
    if (!fb || !live) return;
    const { db, base } = fb, id = live.id, q = db.query(db.ref(base, "chat/" + id), db.orderByChild("t"), db.limitToLast(MAX_LOG));
    const add = db.onChildAdded(q, s => {
      if (!live || live.id !== id) return;
      const v = s.val() || {}; if (typeof v.m !== "string" || typeof v.n !== "string" || chat.some(c => c.id === s.key)) return; if (isBad(v.m) || isBad(v.n) || hasLink(v.m)) return;
      chat.push({ id: s.key, n: v.n, m: v.m, u: String(v.u || ""), t: +v.t || Date.now() }); chat.sort((a, b) => a.t - b.t); chat = chat.slice(-MAX_LOG); watchGone(); refresh();
    });
    const rem = db.onChildRemoved(q, s => { chat = chat.filter(c => c.id !== s.key); refresh(true); });
    offSet = () => { add(); rem(); };
    if (!live.preview) {
      const meta = { slug: live.slug, name: live.name, start: live.start }; if (live.end) meta.end = live.end;
      fb.user().then(() => db.set(db.ref(base, "sets/" + id), meta)).catch(() => {}); // only the first visitor's write is accepted
    }
  }

  Promise.all([getJSON("chat-config.json").catch(() => ({})), getJSON("moderation.json").catch(() => ({}))]).then(([cfg, mod]) => {
    BAD = (mod.words || []).map(w => norm(w).replace(/[^a-z]/g, "")).filter(w => w.length > 2);
    if (cfg.instagram) igLink = "https://www.instagram.com/" + encodeURIComponent(cfg.instagram);
    setNote(); loadInsta(); setInterval(loadInsta, 120000);
    getJSON("residents-instagram.json").then(d => { igHandles = d || {}; setNote(); refresh(true); }).catch(() => {});
    if (cfg.firebase && cfg.firebase.apiKey && cfg.firebase.databaseURL) startChat(cfg.firebase).catch(() => {});
  });
})();
