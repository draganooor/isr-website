// Resident area: log in, upload shows and promo, edit the resident page (goes to ISR for approval).
import { auth, db, st, authM, fsM, stM, $, esc, mb, safeName, fbPhoto, setMsg, upload, shrink, residents, niceError, typeOf } from "../portal/fb.js";

const show = id => ["loading", "welcome", "login", "nolink", "portal"].forEach(x => $("#" + x).classList.toggle("hidden", x !== id));
let me = null, acc = null, unsub = [];
const FREQ = { weekly: "weekly", biweekly: "every two weeks", monthly: "monthly", once: "one-off" };
const STATUS = { new: ["Received", "new"], done: ["In the schedule", "done"] };
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = s => s ? new Date(s + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "";

// login
$("#loginForm").addEventListener("submit", async e => {
  e.preventDefault(); setMsg($("#lMsg"), "");
  try { await authM.signInWithEmailAndPassword(auth, $("#lEmail").value.trim(), $("#lPass").value); }
  catch (err) { setMsg($("#lMsg"), niceError(err), "err"); }
});
$("#reset").addEventListener("click", async () => {
  const email = $("#lEmail").value.trim();
  if (!email) { setMsg($("#lMsg"), "Type your email above first, then tap the link again.", "err"); $("#lEmail").focus(); return; }
  try { await authM.sendPasswordResetEmail(auth, email, { url: location.href }); setMsg($("#lMsg"), "Done. Check your inbox (and spam) for a link to set your password.", "ok"); }
  catch (err) { setMsg($("#lMsg"), err.code === "auth/user-not-found" ? "This email isn't registered as a resident. Please ask ISR to add you." : niceError(err), "err"); }
});
$("#logout").addEventListener("click", () => authM.signOut(auth));

// welcome link (?invite=…): the admin created the login with a temporary password stored in invites/{token};
// the resident picks their own password here, then the invite is deleted
const INVITE = new URLSearchParams(location.search).get("invite");
let invite = null, activating = !!INVITE;
if (INVITE) {
  fsM.getDoc(fsM.doc(db, "invites", INVITE)).then(d => {
    if (!d.exists()) throw 0;
    invite = d.data();
    $("#wHello").textContent = `Welcome, ${invite.name}`; $("#wEmail").textContent = invite.email;
    show("welcome"); $("#wPass").focus();
  }).catch(() => {
    activating = false; history.replaceState(null, "", location.pathname);
    $("#lEmail").value = ""; setMsg($("#lMsg"), "This welcome link was already used or has expired. Log in below, or type your email and tap the link to get a new password.", "err");
    auth.authStateReady().then(() => onAuth(auth.currentUser));
  });
}
$("#welcomeForm").addEventListener("submit", async e => {
  e.preventDefault();
  const p = $("#wPass").value, msg = $("#wMsg"), btn = $("#wBtn");
  if (p.length < 8) return setMsg(msg, "Please use at least 8 characters.", "err");
  if (p !== $("#wPass2").value) return setMsg(msg, "The two passwords don't match.", "err");
  btn.disabled = true; setMsg(msg, "Saving…");
  try {
    const c = await authM.signInWithEmailAndPassword(auth, invite.email, invite.pw);
    await authM.updatePassword(c.user, p);
    await fsM.deleteDoc(fsM.doc(db, "invites", INVITE)).catch(() => {});
    await fsM.updateDoc(fsM.doc(db, "access", c.user.uid), { invite: fsM.deleteField() }).catch(() => {});
    history.replaceState(null, "", location.pathname);
    activating = false; onAuth(c.user);
  } catch (err) { setMsg(msg, niceError(err), "err"); btn.disabled = false; }
});

authM.onAuthStateChanged(auth, u => { if (!activating) onAuth(u); });
async function onAuth(u) {
  if (u && u.isAnonymous) u = null; // the live chat signs visitors in anonymously on the same site; that is not a login here
  unsub.forEach(f => f()); unsub = []; me = u; acc = null;
  import("../portal/chat.js").then(m => m.stopChat()).catch(() => {});
  $("#logout").classList.toggle("hidden", !u); $("#who").textContent = u ? u.email : "";
  if (!u) return show("login");
  show("loading");
  try {
    const d = await fsM.getDoc(fsM.doc(db, "access", u.uid));
    acc = d.exists() && !d.data().disabled ? d.data() : null;
  } catch (e) { acc = null; }
  if (!acc) return show("nolink");
  $("#hello").textContent = "Hi " + acc.name;
  $("#sDate").min = ibizaDay(); checkDeadline();
  show("portal"); watchLists(); loadPage();
  import("../portal/chat.js").then(m => m.watchChat(acc.slug)).catch(() => {});
}

// tabs
document.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => {
  document.querySelectorAll("[data-tab]").forEach(x => x.setAttribute("aria-selected", x === b));
  document.querySelectorAll("[data-panel]").forEach(p => p.classList.toggle("hidden", p.dataset.panel !== b.dataset.tab));
}));

// shows
// Reads the first MP3 frame: returns { kbps, vbr } or null when the file is not an MP3.
async function mp3Info(f) {
  const head = new Uint8Array(await f.slice(0, 10).arrayBuffer());
  let start = 0;
  if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) // "ID3" tag in front of the audio
    start = 10 + ((head[6] & 127) << 21 | (head[7] & 127) << 14 | (head[8] & 127) << 7 | (head[9] & 127)) + (head[5] & 16 ? 10 : 0);
  const b = new Uint8Array(await f.slice(start, start + 262144).arrayBuffer());
  const V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  const RATE = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
  const frame = i => {
    if (i + 4 > b.length || b[i] !== 0xFF || (b[i + 1] & 0xE0) !== 0xE0) return null;
    const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, bi = b[i + 2] >> 4, si = (b[i + 2] >> 2) & 3, pad = (b[i + 2] >> 1) & 1;
    if (ver === 1 || layer !== 1 || bi === 0 || bi === 15 || si === 3) return null; // layer bits 01 = Layer III
    const kbps = (ver === 3 ? V1 : V2)[bi], rate = RATE[ver][si];
    return { ver, kbps, mono: (b[i + 3] >> 6) === 3, len: Math.floor((ver === 3 ? 144 : 72) * kbps * 1000 / rate) + pad };
  };
  for (let i = 0; i < b.length - 4; i++) {
    const h = frame(i);
    if (!h || !frame(i + h.len)) continue; // the next frame must follow, otherwise it was a false match
    const side = h.ver === 3 ? (h.mono ? 17 : 32) : (h.mono ? 9 : 17);
    const tag = String.fromCharCode(...b.slice(i + 4 + side, i + 8 + side));
    const vbr = tag === "Xing" || String.fromCharCode(...b.slice(i + 36, i + 40)) === "VBRI";
    return { kbps: h.kbps, vbr };
  }
  return null;
}
const countTags = t => ({ at: (t.match(/(^|\s)@[\w.]+/g) || []).length, hash: (t.match(/(^|\s)#[^\s#]+/g) || []).length });
function updateCount() {
  const c = countTags($("#sCap").value), el = $("#sCount");
  el.innerHTML = `Artists tagged: <b class="${c.at > 20 ? "warn" : ""}">${c.at} / 20</b> · Hashtags: <b class="${c.hash > 5 ? "warn" : ""}">${c.hash} / 5</b>`;
  return c;
}
$("#sCap").addEventListener("input", updateCount); updateCount();
// Deadline: Sunday midnight (Ibiza time) before the week (Mon–Sun) in which the show airs.
const ibizaDay = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" }); // YYYY-MM-DD
function deadlineFor(air) {
  const d = new Date(air + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); // Monday of the air week
  const monday = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() - 1);
  return { monday, sunday: d.toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }) };
}
const isLate = air => !!air && ibizaDay() >= deadlineFor(air).monday;
function checkDeadline() {
  const air = $("#sDate").value, box = $("#sLate");
  if (!isLate(air)) return box.classList.add("hidden");
  box.innerHTML = `<b>The deadline for this show has passed.</b> Shows are due by Sunday midnight (Ibiza time) in the week before they air, so for this date the deadline was ${esc(deadlineFor(air).sunday)}. You can still submit it and we'll try to get it scheduled, but we can't promise. If it doesn't fit in, we'll play your last submission instead.`;
  box.classList.remove("hidden");
}
$("#sDate").addEventListener("change", checkDeadline);
const ibizaNow = () => { const el = $("#sIbiza"); if (el) el.textContent = "Right now it's " + new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" }) + " in Ibiza."; };
ibizaNow(); setInterval(ibizaNow, 30000);
// "" = ready MP3 192 kbps, "convert" = will be turned into one, otherwise an error text
async function checkAudio(f) {
  if (f.size > 1.6e9) return "This file is bigger than 1.5 GB. Please upload your show of about 60 minutes.";
  const info = /\.mp3$/i.test(f.name) ? await mp3Info(f).catch(() => null) : null;
  if (info && !info.vbr && info.kbps === 192) return f.size > 3e8 ? "This show is too long. Please upload about 60 minutes." : "";
  if (info || /\.(wav|aiff?|flac|m4a|aac|ogg|alac)$/i.test(f.name) || /^audio\//.test(f.type)) return "convert";
  return "Please choose an audio file (MP3, WAV, AIFF, FLAC or M4A).";
}
// The show starts uploading as soon as the file is picked, so it is done by the time the form is filled in.
let job = null;
function cancelJob() {
  if (!job) return;
  const j = job; job = null;
  j.cancelled = true; j.abort.abort(); try { j.task?.cancel(); } catch {}
  if (j.path) stM.deleteObject(stM.ref(st, j.path)).catch(() => {});
}
function startJob(f, convert) {
  const fmsg = $("#sFileMsg"), bar = $("#sBar");
  const j = { orig: f.name, converted: convert, cancelled: false, abort: new AbortController(), done: false };
  $("#sBtn").disabled = true;
  $("#sCancel").textContent = "Cancel upload"; $("#sCancel").classList.remove("hidden");
  const show = (text, p, kind = "") => { if (j.cancelled) return; setMsg(fmsg, text, kind); bar.hidden = false; if (p == null) bar.removeAttribute("value"); else bar.value = p; };
  j.promise = (async () => {
    let out = f;
    if (convert) {
      show("Uploading… 0%", 0);
      try {
        const { toMp3 } = await import("../portal/convert.js");
        out = await toMp3(f, { signal: j.abort.signal, onProgress: p => show(`Uploading… ${Math.round(p * 50)}%`, p / 2) });
      } catch (err) {
        if (j.cancelled) throw err;
        console.error(err);
        throw new Error("Sorry, this file couldn't be read. Please try an MP3 or WAV file, or use Chrome on a computer.");
      }
      if (j.cancelled) throw new Error("cancelled");
      if (out.size > 3e8) throw new Error("This show is too long. Please upload about 60 minutes.");
    }
    const path = `shows/${me.uid}/${Date.now()}-${safeName(out.name)}`;
    const base = convert ? 0.5 : 0, part = convert ? 0.5 : 1;
    show(`Uploading… ${Math.round(base * 100)}%`, base);
    j.task = stM.uploadBytesResumable(stM.ref(st, path), out, { contentType: "audio/mpeg" });
    await new Promise((ok, fail) => j.task.on("state_changed",
      s => { const p = base + part * (s.totalBytes ? s.bytesTransferred / s.totalBytes : 0); show(`Uploading… ${Math.round(p * 100)}%`, p); }, fail, ok));
    j.path = path; j.out = out; j.done = true;
    show("Upload complete ✓", 1, "ok");
    if (job === j) { $("#sBtn").disabled = false; $("#sCancel").textContent = "Remove this file"; }
    return j;
  })();
  j.promise.catch(err => { if (!j.cancelled) { $("#sCancel").classList.add("hidden"); setMsg(fmsg, err.message?.startsWith("Sorry") || err.message?.startsWith("This show") ? err.message : niceError(err), "err"); bar.hidden = true; } });
  return j;
}
$("#sFile").addEventListener("change", async () => {
  cancelJob();
  const f = $("#sFile").files[0], fmsg = $("#sFileMsg");
  setMsg(fmsg, ""); setMsg($("#sMsg"), ""); $("#sBar").hidden = true; $("#sBtn").disabled = true; $("#sCancel").classList.add("hidden");
  if (!f) return;
  const r = await checkAudio(f);
  if (r && r !== "convert") { setMsg(fmsg, r, "err"); $("#sFile").value = ""; return; }
  job = startJob(f, r === "convert");
});
$("#sCancel").addEventListener("click", () => {
  cancelJob();
  $("#sFile").value = ""; $("#sBar").hidden = true; $("#sBtn").disabled = true; $("#sCancel").classList.add("hidden");
  setMsg($("#sFileMsg"), "Upload cancelled. Choose the right file above."); setMsg($("#sMsg"), "");
});
addEventListener("beforeunload", e => { if (job && !job.done && !job.cancelled) { e.preventDefault(); e.returnValue = ""; } });
$("#showForm").addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#sMsg"), btn = $("#sBtn");
  if (!job) return setMsg(msg, "Please choose your audio file.", "err");
  btn.disabled = true;
  const j = job;
  try {
    if (!j.done) setMsg(msg, "Almost there… your show is still uploading, keep this page open.");
    try { await j.promise; } catch (err) { return setMsg(msg, "The audio upload didn't work. Please choose the file again.", "err"); }
    if (j !== job) { btn.disabled = false; return; }
    await fsM.addDoc(fsM.collection(db, "shows"), {
      uid: me.uid, slug: acc.slug, name: acc.name, title: $("#sTitle").value.trim(), airDate: $("#sDate").value, airTime: $("#sTime").value, ...(isLate($("#sDate").value) ? { late: true } : {}),
      path: j.path, fileName: j.out.name, ...(j.converted ? { converted: true, origName: j.orig } : {}),
      size: j.out.size, status: "new", t: fsM.serverTimestamp()
    });
    job = null;
    setMsg(msg, "Thanks! Your show arrived at ISR.", "ok");
    $("#sLate").classList.add("hidden"); $("#sDate").value = "";
    $("#sFile").value = ""; $("#sTitle").value = ""; $("#sTime").value = "";
    $("#sBar").hidden = true; setMsg($("#sFileMsg"), ""); $("#sCancel").classList.add("hidden");
    return; // stays disabled until the next file is uploaded
  } catch (err) { setMsg(msg, niceError(err), "err"); }
  btn.disabled = false;
});

// promo
// Instagram audio page link -> { id, url }; "" when empty, null when it isn't an audio link
function igAudio(v) {
  v = v.trim();
  if (!v) return "";
  const m = v.match(/^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/reels?\/audio\/(\d{6,25})/i);
  return m ? { id: m[1], url: `https://www.instagram.com/reels/audio/${m[1]}/` } : null;
}
$("#pMusic").addEventListener("input", () => {
  const a = igAudio($("#pMusic").value), el = $("#pMusicMsg");
  if (a === "") setMsg(el, "");
  else if (a) setMsg(el, "Track link recognised ✓", "ok");
  else setMsg(el, "This doesn't look like an Instagram audio link. It should start with instagram.com/reels/audio/", "err");
});
$("#promoForm").addEventListener("submit", async e => {
  e.preventDefault();
  const files = [...$("#pFiles").files], msg = $("#pMsg"), btn = $("#pBtn");
  const bad = files.find(f => f.size > 3e8 || !/^image\//.test(typeOf(f)));
  if (bad) return setMsg(msg, `"${bad.name}" is not a photo. Please choose a JPG, PNG or HEIC photo.`, "err");
  const c = updateCount();
  if (c.at > 20) return setMsg(msg, "Please tag at most 20 artists in your caption.", "err");
  if (c.hash > 5) return setMsg(msg, "Please use at most 5 hashtags in your caption.", "err");
  const music = igAudio($("#pMusic").value);
  if (music === null) return setMsg(msg, "Please paste the Instagram audio link (instagram.com/reels/audio/…) or leave the music field empty.", "err");
  btn.disabled = true;
  try {
    const out = [];
    for (const [i, f0] of files.entries()) {
      const pre = files.length > 1 ? `Uploading file ${i + 1} of ${files.length}` : "Uploading";
      setMsg(msg, `${pre}… 0%`);
      const big = false; // keep the photo in full resolution
      const f = big ? await shrink(f0, 2400) : f0, name = big ? f0.name.replace(/\.\w+$/, "") + ".jpg" : f0.name, type = big ? "image/jpeg" : typeOf(f0);
      const path = await upload(`promo/${me.uid}/${Date.now()}-${safeName(name)}`, f, $("#pBar"), type, p => setMsg(msg, `${pre}… ${Math.round(p * 100)}%`));
      out.push({ path, name, type });
    }
    await fsM.addDoc(fsM.collection(db, "promo"), {
      uid: me.uid, slug: acc.slug, name: acc.name, caption: $("#sCap").value.trim(), ...(music ? { music } : {}), instagram: $("#pIg").value.trim(), showDate: $("#pDate").value,
      files: out, status: "new", t: fsM.serverTimestamp()
    });
    setMsg(msg, "Thanks! ISR got your promo.", "ok");
    $("#promoForm").reset(); updateCount(); setMsg($("#pMusicMsg"), ""); $("#pBar").hidden = true;
  } catch (err) { setMsg(msg, niceError(err), "err"); }
  btn.disabled = false;
});

function watchLists() {
  const mine = c => fsM.query(fsM.collection(db, c), fsM.where("uid", "==", me.uid));
  const sorted = s => s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.t?.seconds || 9e9) - (a.t?.seconds || 9e9));
  unsub.push(fsM.onSnapshot(mine("shows"), s => {
    const l = sorted(s);
    $("#showList").innerHTML = l.map(x => `<li><h3>${esc(x.title)} <span class="pill ${STATUS[x.status]?.[1] || ""}">${esc(STATUS[x.status]?.[0] || x.status)}</span></h3>
      <div class="mute small">${esc(fmtDate(x.airDate))}${x.airTime ? " · " + esc(x.airTime) : ""}${x.freq ? " · " + esc(FREQ[x.freq] || "") : ""} · ${esc(x.origName || x.fileName)}</div>
      ${x.status === "new" ? `<button class="linkbtn" data-del-show="${esc(x.id)}">Delete this upload</button>` : ""}</li>`).join("") || '<li class="mute">No shows uploaded yet.</li>';
  }));
  unsub.push(fsM.onSnapshot(mine("promo"), s => {
    const l = sorted(s);
    $("#promoList").innerHTML = l.map(x => `<li><h3>${esc(x.showDate ? "For " + fmtDate(x.showDate) : "Promo")} <span class="pill ${x.status === "done" ? "done" : "new"}">${x.status === "done" ? "Posted" : "Received"}</span></h3>
      <div class="mute small">${(x.files || []).length} file(s)</div><div class="pre">${esc(x.caption)}</div></li>`).join("") || '<li class="mute">Nothing sent yet.</li>';
  }));
}
$("#showList").addEventListener("click", async e => {
  const id = e.target.dataset.delShow; if (!id || !confirm("Delete this upload?")) return;
  try {
    const d = await fsM.getDoc(fsM.doc(db, "shows", id));
    if (d.exists() && d.data().path) await stM.deleteObject(stM.ref(st, d.data().path)).catch(() => {});
    await fsM.deleteDoc(fsM.doc(db, "shows", id));
  } catch (err) { alert(niceError(err)); }
});

// resident page
let pending = null;
async function loadPage() {
  const all = await residents().catch(() => []);
  const r = all.find(x => x.slug === acc.slug) || { name: acc.name };
  const ed = await fsM.getDoc(fsM.doc(db, "edits", me.uid)).catch(() => null);
  pending = ed && ed.exists() && ed.data().status === "pending" ? ed.data() : null;
  const src = pending || r, links = src.links || {};
  $("#eBio").value = src.bio || ""; $("#eIg").value = links.instagram || ""; $("#eSc").value = links.soundcloud || ""; $("#eMc").value = links.mixcloud || ""; $("#eWeb").value = links.website || "";
  const ph = fbPhoto(src.photoUrl) || fbPhoto(r.photoUrl) || (r.photo ? "../" + r.photo : "");
  $("#curPhoto").src = ph; $("#curPhoto").classList.toggle("hidden", !ph);
  $("#pageLink").href = "../#dj-" + encodeURIComponent(acc.slug);
  setMsg($("#pendingNote"), pending ? "Your last changes are waiting for approval. You can still edit them." : (ed && ed.exists() && ed.data().status === "rejected" ? "ISR didn't publish your last change. Message us if you're unsure why." : ""));
}
const cleanUrl = v => { v = v.trim(); if (!v) return ""; if (!/^https?:\/\//i.test(v)) v = "https://" + v.replace(/^@/, "instagram.com/"); try { return new URL(v).href; } catch (e) { return ""; } };
$("#pageForm").addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#eMsg"), btn = $("#eBtn"), f = $("#eFile").files[0];
  btn.disabled = true; setMsg(msg, "Saving…");
  try {
    let photoUrl = pending?.photoUrl || "", photoPath = pending?.photoPath || "";
    if (f) {
      const blob = await shrink(f);
      photoPath = await upload(`photos/${me.uid}/${Date.now()}.jpg`, blob, $("#eBar"), "image/jpeg");
      photoUrl = await stM.getDownloadURL(stM.ref(st, photoPath));
    }
    const ig = $("#eIg").value.trim();
    await fsM.setDoc(fsM.doc(db, "edits", me.uid), {
      uid: me.uid, slug: acc.slug, name: acc.name, bio: $("#eBio").value.trim(), photoUrl, photoPath,
      links: { instagram: ig && !/[/.]/.test(ig) ? "https://instagram.com/" + ig.replace(/^@/, "") : cleanUrl(ig), soundcloud: cleanUrl($("#eSc").value), mixcloud: cleanUrl($("#eMc").value), website: cleanUrl($("#eWeb").value) },
      status: "pending", t: fsM.serverTimestamp()
    });
    setMsg(msg, "Sent! Your page updates as soon as ISR approves it.", "ok");
    $("#eFile").value = ""; $("#eBar").hidden = true; loadPage();
  } catch (err) { setMsg(msg, niceError(err), "err"); }
  btn.disabled = false;
});
