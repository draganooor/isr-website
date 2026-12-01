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
  import("../portal/inbox.js").then(m => m.stopInbox()).catch(() => {});
  $("#logout").classList.toggle("hidden", !u); $("#who").textContent = u ? u.email : "";
  if (!u) return show("login");
  show("loading");
  try {
    const d = await fsM.getDoc(fsM.doc(db, "access", u.uid));
    acc = d.exists() && !d.data().disabled ? d.data() : null;
  } catch (e) { acc = null; }
  if (!acc) return show("nolink");
  $("#hello").textContent = "Hi " + acc.name;
  $("#sTitle").value ||= `${acc.name} · ISR Resident Show`;
  $("#sDate").value ||= today();
  show("portal"); watchLists(); loadPage();
  import("../portal/inbox.js").then(m => m.watchInbox(acc, u.uid)).catch(() => {});
  if (location.hash === "#inbox") $("[data-tab=inbox]").click(); // link from the daily email
}

// tabs
document.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => {
  document.querySelectorAll("[data-tab]").forEach(x => x.setAttribute("aria-selected", x === b));
  document.querySelectorAll("[data-panel]").forEach(p => p.classList.toggle("hidden", p.dataset.panel !== b.dataset.tab));
}));

// shows
$("#showForm").addEventListener("submit", async e => {
  e.preventDefault();
  const f = $("#sFile").files[0], msg = $("#sMsg"), btn = $("#sBtn");
  if (!f) return;
  const type = typeOf(f);
  if (!type.startsWith("audio/")) return setMsg(msg, "Please choose an audio file (MP3, WAV, AIFF, FLAC or M4A).", "err");
  if (f.size > 1.5e9) return setMsg(msg, "That file is bigger than 1.5 GB. Please export it as MP3 320 kbps.", "err");
  btn.disabled = true; setMsg(msg, `Uploading ${mb(f.size)}… keep this page open.`);
  try {
    const path = await upload(`shows/${me.uid}/${Date.now()}-${safeName(f.name)}`, f, $("#sBar"), type);
    await fsM.addDoc(fsM.collection(db, "shows"), {
      uid: me.uid, slug: acc.slug, name: acc.name, title: $("#sTitle").value.trim(), airDate: $("#sDate").value, freq: $("#sFreq").value,
      tracklist: $("#sTracks").value.trim(), notes: $("#sNotes").value.trim(), path, fileName: f.name, size: f.size, status: "new", t: fsM.serverTimestamp()
    });
    setMsg(msg, "Thanks! Your show arrived at ISR.", "ok");
    $("#sFile").value = ""; $("#sTracks").value = ""; $("#sNotes").value = ""; $("#sBar").hidden = true;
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
      <div class="mute small">${esc(fmtDate(x.airDate))} · ${esc(FREQ[x.freq] || "")} · ${esc(x.fileName)} · ${mb(x.size || 0)}</div>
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
