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
  $("#sDate").value ||= today();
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
// "" = ready MP3 192 kbps, "convert" = will be turned into one, otherwise an error text
async function checkAudio(f) {
  if (f.size > 4e9) return "This file is bigger than 4 GB. Please export a shorter or smaller file.";
  const info = /\.mp3$/i.test(f.name) ? await mp3Info(f).catch(() => null) : null;
  if (info && !info.vbr && info.kbps === 192) return f.size > 3e8 ? "This file is bigger than 300 MB, which is too long for the radio. Please check the export." : "";
  if (info || /\.(wav|aiff?|flac|m4a|aac|ogg|alac)$/i.test(f.name) || /^audio\//.test(f.type)) return "convert";
  return "Please choose an audio file (MP3, WAV, AIFF, FLAC or M4A).";
}
$("#sFile").addEventListener("change", async () => {
  const f = $("#sFile").files[0], msg = $("#sMsg");
  setMsg(msg, "");
  if (!f) return;
  const r = await checkAudio(f);
  if (r === "") setMsg(msg, `${f.name} · ${mb(f.size)} · MP3 192 kbps ✓`, "ok");
  else if (r === "convert") setMsg(msg, `${f.name} · ${mb(f.size)} · will be turned into MP3 192 kbps when you upload.`);
  else { setMsg(msg, r, "err"); $("#sFile").value = ""; }
});
$("#showForm").addEventListener("submit", async e => {
  e.preventDefault();
  let f = $("#sFile").files[0];
  const msg = $("#sMsg"), btn = $("#sBtn"), bar = $("#sBar");
  if (!f) return;
  const r = await checkAudio(f);
  if (r && r !== "convert") return setMsg(msg, r, "err");
  const c = updateCount();
  if (c.at > 20) return setMsg(msg, "Please tag at most 20 artists in your caption.", "err");
  if (c.hash > 5) return setMsg(msg, "Please use at most 5 hashtags in your caption.", "err");
  btn.disabled = true;
  const orig = f.name;
  try {
    if (r === "convert") {
      try {
        const { toMp3 } = await import("../portal/convert.js");
        f = await toMp3(f, {
          onStage: s => { setMsg(msg, s === "load" ? "Getting the converter ready (one-time download, about 30 MB)…" : "Turning your mix into MP3 192 kbps… keep this page open."); bar.hidden = false; bar.removeAttribute("value"); },
          onProgress: p => { bar.value = p; setMsg(msg, `Turning your mix into MP3 192 kbps… ${Math.round(p * 100)}%. Keep this page open.`); }
        });
      } catch (err) {
        console.error(err); bar.hidden = true; btn.disabled = false;
        return setMsg(msg, "Sorry, your browser couldn't convert this file. Please export it as MP3 with 192 kbps and upload that, or try Chrome on a computer.", "err");
      }
      if (f.size > 3e8) { bar.hidden = true; btn.disabled = false; return setMsg(msg, "Your mix is longer than the radio can take (over 300 MB as MP3). Please check the file.", "err"); }
    }
    setMsg(msg, `Uploading ${mb(f.size)}… keep this page open.`);
    const path = await upload(`shows/${me.uid}/${Date.now()}-${safeName(f.name)}`, f, bar, "audio/mpeg");
    await fsM.addDoc(fsM.collection(db, "shows"), {
      uid: me.uid, slug: acc.slug, name: acc.name, title: $("#sTitle").value.trim(), airDate: $("#sDate").value, airTime: $("#sTime").value,
      caption: $("#sCap").value.trim(), path, fileName: f.name, ...(orig !== f.name || r === "convert" ? { converted: true, origName: orig } : {}),
      size: f.size, status: "new", t: fsM.serverTimestamp()
    });
    setMsg(msg, "Thanks! Your show arrived at ISR.", "ok");
    $("#sFile").value = ""; $("#sTitle").value = ""; $("#sTime").value = ""; $("#sCap").value = ""; updateCount(); bar.hidden = true;
  } catch (err) { setMsg(msg, niceError(err), "err"); }
  btn.disabled = false;
});

// promo
$("#promoForm").addEventListener("submit", async e => {
  e.preventDefault();
  const files = [...$("#pFiles").files], msg = $("#pMsg"), btn = $("#pBtn");
  const bad = files.find(f => f.size > 3e8 || !/^(image|video)\/|application\/pdf/.test(typeOf(f)));
  if (bad) return setMsg(msg, `"${bad.name}" is too big or not a photo, video or PDF.`, "err");
  btn.disabled = true;
  try {
    const out = [];
    for (const [i, f0] of files.entries()) {
      setMsg(msg, `Uploading file ${i + 1} of ${files.length}…`);
      const big = typeOf(f0).startsWith("image/") && !/gif|heic/.test(typeOf(f0)) && f0.size > 2.5e6;
      const f = big ? await shrink(f0, 2400) : f0, name = big ? f0.name.replace(/\.\w+$/, "") + ".jpg" : f0.name, type = big ? "image/jpeg" : typeOf(f0);
      const path = await upload(`promo/${me.uid}/${Date.now()}-${safeName(name)}`, f, $("#pBar"), type);
      out.push({ path, name, type });
    }
    await fsM.addDoc(fsM.collection(db, "promo"), {
      uid: me.uid, slug: acc.slug, name: acc.name, caption: $("#pText").value.trim(), instagram: $("#pIg").value.trim(), showDate: $("#pDate").value,
      files: out, status: "new", t: fsM.serverTimestamp()
    });
    setMsg(msg, "Thanks! ISR got your promo.", "ok");
    $("#promoForm").reset(); $("#pBar").hidden = true;
  } catch (err) { setMsg(msg, niceError(err), "err"); }
  btn.disabled = false;
});

function watchLists() {
  const mine = c => fsM.query(fsM.collection(db, c), fsM.where("uid", "==", me.uid));
  const sorted = s => s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.t?.seconds || 9e9) - (a.t?.seconds || 9e9));
  unsub.push(fsM.onSnapshot(mine("shows"), s => {
    const l = sorted(s);
    $("#showList").innerHTML = l.map(x => `<li><h3>${esc(x.title)} <span class="pill ${STATUS[x.status]?.[1] || ""}">${esc(STATUS[x.status]?.[0] || x.status)}</span></h3>
      <div class="mute small">${esc(fmtDate(x.airDate))}${x.airTime ? " · " + esc(x.airTime) : ""}${x.freq ? " · " + esc(FREQ[x.freq] || "") : ""} · ${esc(x.fileName)} · ${mb(x.size || 0)}</div>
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
