// Live chat ticker under the player: website chat (Firebase Realtime Database) mixed with
// recent Instagram comments (instagram.json, refreshed by a GitHub Action).
// Setup lives in chat-config.json. Without a Firebase config the strip shows Instagram only.
(() => {
  const box = document.getElementById("chat");
  if (!box) return;
  const FB_SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
  const MAX_TICKER = 20, MAX_LOG = 40, COOLDOWN = 5000;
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

  // state
  let chat = [], insta = [], igLink = "https://www.instagram.com/ibizastardustradio", igPost = "", send = null, lastSent = 0, pending = false;

  box.className = "chat"; box.hidden = true;
  box.innerHTML = `<div class="bar"><span class="lbl">Live chat</span><div class="tk" tabindex="0" aria-label="Latest chat messages"><div class="tr"></div></div><button class="open" aria-expanded="false" aria-controls="chatPanel">Chat</button></div>
  <div class="pn" id="chatPanel" hidden><ul class="log" aria-live="polite"></ul><form hidden><input class="nick" maxlength="24" placeholder="Nickname" aria-label="Nickname" autocomplete="nickname"><input class="msg" maxlength="200" placeholder="Say something about the set" aria-label="Message" enterkeyhint="send"><button>Send</button></form><p class="note"></p></div>`;
  const tr = box.querySelector(".tr"), tk = box.querySelector(".tk"), log = box.querySelector(".log"), form = box.querySelector("form"), pn = box.querySelector(".pn"), btn = box.querySelector(".open"), note = box.querySelector(".note");
  const nickIn = form.querySelector(".nick"), msgIn = form.querySelector(".msg");
  nickIn.value = store.get("isr-nick");

  btn.addEventListener("click", () => { const o = pn.hidden; pn.hidden = !o; btn.setAttribute("aria-expanded", o); btn.textContent = o ? "Close" : "Chat"; if (o) { log.scrollTop = log.scrollHeight; if (box.getBoundingClientRect().bottom > innerHeight - 90) box.scrollIntoView({ block: "end", behavior: "smooth" }); (send ? (nickIn.value ? msgIn : nickIn) : btn).focus(); } });

  const merged = () => [...chat, ...insta].sort((a, b) => a.t - b.t);
  const item = m => `<span class="it">${m.ig ? IG : ""}<b>${esc(m.n)}</b> ${esc(m.m)}</span>`;
  function drawTicker() {
    pending = false;
    const list = merged().slice(-MAX_TICKER).reverse();
    if (!list.length) { tr.style.animation = "none"; tr.innerHTML = `<span class="empty">${send ? "Be the first to say hi to the DJ." : "Comment on our Instagram and you'll show up here."}</span>`; return; }
    const html = list.map(item).join("");
    tr.innerHTML = html + `<span class="dup" aria-hidden="true">${html}</span>`;
    tr.style.animation = "none"; void tr.offsetWidth; tr.style.animation = "";
    tr.style.setProperty("--dur", Math.max(20, tr.scrollWidth / 2 / 55) + "s");
  }
  // swap in new messages at the end of a loop so the strip doesn't jump mid-read
  tr.addEventListener("animationiteration", () => { if (pending) drawTicker(); });
  const refresh = (now) => {
    const list = merged().slice(-MAX_LOG);
    log.innerHTML = list.map(m => `<li>${m.ig ? IG : ""}<b>${esc(m.n)}</b>${esc(m.m)}<time>${fmt(m.t)}</time>${m.s ? `<span class="show">during ${esc(m.s)}</span>` : ""}</li>`).join("") || '<li class="mute">No messages yet.</li>';
    if (!pn.hidden) log.scrollTop = log.scrollHeight;
    if (now || !tr.querySelector(".it") || matchMedia("(prefers-reduced-motion: reduce)").matches) drawTicker(); else pending = true;
    box.hidden = false;
  };
  const setNote = () => {
    const ig = `<a href="${esc(igPost || igLink)}" target="_blank" rel="noopener">${igPost ? "our latest Instagram post" : "Instagram"}</a>`;
    note.innerHTML = send ? `Be nice, no links. Comments on ${ig} show up here too.` : `Comment on ${ig} and your message shows up here.`;
  };

  form.addEventListener("submit", async e => {
    e.preventDefault();
    const nick = tidy(nickIn.value), msg = tidy(msgIn.value), err = check(nick, msg);
    if (err) { note.textContent = err; return; }
    if (Date.now() - lastSent < COOLDOWN) { note.textContent = "Slow down a little, one message every few seconds."; return; }
    const b = form.querySelector("button"); b.disabled = true;
    try {
      const show = (document.getElementById("npArtist")?.textContent || "").trim();
      await send(nick, msg, /^live stream$/i.test(show) ? "" : show.slice(0, 80));
      lastSent = Date.now(); store.set("isr-nick", nick); msgIn.value = ""; setNote();
    } catch (e2) { note.textContent = "Couldn't send right now. Please try again in a moment."; }
    b.disabled = false; msgIn.focus();
  });

  // Instagram comments, written by the scheduled GitHub Action
  async function loadInsta() {
    try {
      const d = await getJSON("instagram.json");
      if (d.profile && safeUrl(d.profile)) igLink = d.profile;
      igPost = safeUrl(d.post) || "";
      insta = (d.items || []).filter(c => c && c.user && c.text && !isBad(c.text) && !isBad(c.user)).slice(0, 30)
        .map(c => ({ id: "ig" + c.id, n: "@" + String(c.user).slice(0, 30), m: tidy(c.text).slice(0, 200), t: Date.parse(c.ts) || 0, ig: true }));
      setNote(); refresh();
    } catch (e) {}
  }

  // website chat over Firebase (anonymous sign-in, database rules enforce length and rate limit)
  async function startChat(cfg) {
    const [{ initializeApp }, { getAuth, signInAnonymously }, db] = await Promise.all(["firebase-app.js", "firebase-auth.js", "firebase-database.js"].map(f => import(FB_SDK + f)));
    const app = initializeApp(cfg), auth = getAuth(app), base = db.getDatabase(app);
    const q = db.query(db.ref(base, "chat"), db.orderByChild("t"), db.limitToLast(MAX_LOG));
    db.onChildAdded(q, s => { const v = s.val() || {}; if (typeof v.m !== "string" || typeof v.n !== "string" || chat.some(c => c.id === s.key)) return; if (isBad(v.m) || isBad(v.n) || hasLink(v.m)) return; chat.push({ id: s.key, n: v.n, m: v.m, s: typeof v.s === "string" ? v.s : "", t: +v.t || Date.now() }); chat.sort((a, b) => a.t - b.t); chat = chat.slice(-MAX_LOG); refresh(); });
    db.onChildRemoved(q, s => { chat = chat.filter(c => c.id !== s.key); refresh(true); });
    send = async (n, m, show) => {
      const u = auth.currentUser || (await signInAnonymously(auth)).user;
      const key = db.push(db.ref(base, "chat")).key;
      const msg = { n, m, u: u.uid, t: db.serverTimestamp() }; if (show) msg.s = show;
      await db.update(db.ref(base), { ["chat/" + key]: msg, ["last/" + u.uid]: db.serverTimestamp() });
      refresh(true);
    };
    form.hidden = false; setNote(); refresh(true);
  }

  Promise.all([getJSON("chat-config.json").catch(() => ({})), getJSON("moderation.json").catch(() => ({}))]).then(([cfg, mod]) => {
    BAD = (mod.words || []).map(w => norm(w).replace(/[^a-z]/g, "")).filter(w => w.length > 2);
    if (cfg.instagram) igLink = "https://www.instagram.com/" + encodeURIComponent(cfg.instagram);
    setNote(); loadInsta(); setInterval(loadInsta, 120000);
    if (cfg.firebase && cfg.firebase.apiKey && cfg.firebase.databaseURL) startChat(cfg.firebase).catch(() => {});
  });
})();
