// Guest DJ submission: no account. The visitor is signed in anonymously (like the live chat), the mix and the
// portrait go to Firebase Storage under guests/{uid}/, and one document in "guests" waits for ISR on the admin page.
import { cfg, auth, db, st, authM, fsM, stM, $, safeName, setMsg, niceError, typeOf, upload, shrink } from "../portal/fb.js";
import { checkAudio } from "../portal/audio.js";

let me = null;
const ready = new Promise(ok => authM.onAuthStateChanged(auth, u => { if (u) { me = u; ok(u); } }));
authM.signInAnonymously(auth).catch(err => setMsg($("#gMsg"), niceError(err), "err"));

const countTags = t => ({ at: (t.match(/(^|\s)@[\w.]+/g) || []).length, hash: (t.match(/(^|\s)#[^\s#]+/g) || []).length });
function updateCount() {
  const c = countTags($("#gCap").value);
  $("#gCount").textContent = c.at || c.hash ? `${c.at} of 20 artists tagged · ${c.hash} of 5 hashtags` : "";
  $("#gCount").classList.toggle("warn", c.at > 20 || c.hash > 5);
  return c;
}
$("#gCap").addEventListener("input", updateCount);

// The mix starts uploading as soon as it is picked, so it is done by the time the form is filled in.
let job = null;
function cancelJob() {
  if (!job) return;
  const j = job; job = null;
  j.cancelled = true; j.abort.abort(); try { j.task?.cancel(); } catch {}
  if (j.path) stM.deleteObject(stM.ref(st, j.path)).catch(() => {});
}
function startJob(f, convert) {
  const fmsg = $("#gFileMsg"), bar = $("#gBar");
  const j = { orig: f.name, converted: convert, cancelled: false, abort: new AbortController(), done: false };
  $("#gBtn").disabled = true;
  $("#gCancel").textContent = "Cancel upload"; $("#gCancel").classList.remove("hidden");
  const show = (text, p, kind = "") => { if (j.cancelled) return; setMsg(fmsg, text, kind); bar.hidden = false; if (p == null) bar.removeAttribute("value"); else bar.value = p; };
  j.promise = (async () => {
    let out = f;
    if (convert) {
      show("Converting to MP3…", 0);
      try {
        const { toMp3 } = await import("../portal/convert.js");
        out = await toMp3(f, { signal: j.abort.signal, onProgress: p => show(`Converting to MP3… ${Math.round(p * 100)}%`, p / 2) });
      } catch (err) {
        if (j.cancelled) throw err;
        console.error(err);
        throw new Error("Sorry, this file couldn't be read. Please try an MP3 or WAV file, or use Chrome on a computer.");
      }
      if (j.cancelled) throw new Error("cancelled");
      if (out.size > 3e8) throw new Error("This mix is too long. Please upload about 60 minutes.");
    }
    const u = await ready;
    const path = `guests/${u.uid}/${Date.now()}-${safeName(out.name)}`;
    const base = convert ? 0.5 : 0, part = convert ? 0.5 : 1;
    show(`Uploading… ${Math.round(base * 100)}%`, base);
    // One plain upload request with live progress. Firebase's own chunked upload crawled in Safari
    // (a few MB in 15 minutes on a 20 Mbit line), a single request does not.
    const token = await u.getIdToken();
    const t0 = Date.now();
    await new Promise((ok, fail) => {
      const x = new XMLHttpRequest();
      j.task = { cancel: () => x.abort() };
      x.open("POST", `https://firebasestorage.googleapis.com/v0/b/${cfg.storageBucket}/o?name=${encodeURIComponent(path)}`);
      x.setRequestHeader("Authorization", "Bearer " + token);
      x.setRequestHeader("Content-Type", "audio/mpeg");
      x.upload.onprogress = e => {
        if (!e.lengthComputable) return;
        const done = e.loaded / e.total, p = base + part * done, secs = (Date.now() - t0) / 1000;
        const left = done > 0.02 && secs > 10 ? Math.ceil(secs * (1 - done) / done / 60) : 0;
        show(`Uploading… ${Math.round(p * 100)}%` + (left > 1 ? ` · about ${left} min left, keep this page open` : " · keep this page open"), p);
      };
      x.onload = () => x.status >= 200 && x.status < 300 ? ok()
        : fail(Object.assign(new Error("upload " + x.status), { code: x.status === 403 || x.status === 401 ? "storage/unauthorized" : "storage/unknown" }));
      x.onerror = () => fail(Object.assign(new Error("network"), { code: "auth/network-request-failed" }));
      x.onabort = () => fail(Object.assign(new Error("cancelled"), { code: "storage/canceled" }));
      x.send(out);
    });
    j.path = path; j.out = out; j.done = true;
    show("Upload complete ✓", 1, "ok");
    if (job === j) { $("#gBtn").disabled = false; $("#gCancel").textContent = "Remove this file"; }
    return j;
  })();
  j.promise.catch(err => { if (!j.cancelled) { $("#gCancel").classList.add("hidden"); setMsg(fmsg, /^(Sorry|This mix)/.test(err.message || "") ? err.message : niceError(err), "err"); bar.hidden = true; } });
  return j;
}
$("#gFile").addEventListener("change", async () => {
  cancelJob();
  const f = $("#gFile").files[0], fmsg = $("#gFileMsg");
  setMsg(fmsg, ""); setMsg($("#gMsg"), ""); $("#gBar").hidden = true; $("#gBtn").disabled = true; $("#gCancel").classList.add("hidden");
  if (!f) return;
  // MP3s are uploaded as they are (any bitrate); only other formats are turned into MP3 in the browser
  const r = /\.mp3$/i.test(f.name) || f.type === "audio/mpeg" ? (f.size > 1.6e9 ? "This file is bigger than 1.5 GB. Please upload a mix of about 60 minutes." : "") : await checkAudio(f);
  if (r && r !== "convert") { setMsg(fmsg, r, "err"); $("#gFile").value = ""; return; }
  job = startJob(f, r === "convert");
});
$("#gCancel").addEventListener("click", () => {
  cancelJob();
  $("#gFile").value = ""; $("#gBar").hidden = true; $("#gBtn").disabled = true; $("#gCancel").classList.add("hidden");
  setMsg($("#gFileMsg"), "Upload cancelled. Choose the right file above."); setMsg($("#gMsg"), "");
});
addEventListener("beforeunload", e => { if (job && !job.done && !job.cancelled) { e.preventDefault(); e.returnValue = ""; } });

const handle = s => { s = s.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/[/?].*$/, "").replace(/^@+/, ""); return s ? "@" + s : ""; };

$("#gForm").addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#gMsg"), btn = $("#gBtn");
  if (!job) return setMsg(msg, "Please choose your mix.", "err");
  const photo = $("#gPhoto").files[0], c = updateCount();
  if (!photo || photo.size > 3e8 || !/^image\//.test(typeOf(photo))) return setMsg(msg, "Please choose a portrait photo (JPG, PNG or HEIC).", "err");
  if (c.at > 20) return setMsg(msg, "Please tag at most 20 artists in your caption.", "err");
  if (c.hash > 5) return setMsg(msg, "Please use at most 5 hashtags in your caption.", "err");
  const insta = handle($("#gInsta").value);
  if (!/^@[\w.]{1,30}$/.test(insta)) return setMsg(msg, "Please enter your Instagram name, for example @yourname.", "err");
  btn.disabled = true;
  const j = job;
  try {
    if (!j.done) setMsg(msg, "Almost there… your mix is still uploading, keep this page open.");
    try { await j.promise; } catch (err) { btn.disabled = false; return setMsg(msg, "The mix upload didn't work. Please choose the file again.", "err"); }
    if (j !== job) { btn.disabled = false; return; }
    // HEIC can't be shown in most browsers, so photos are turned into JPEG here when the browser can read them
    const pic = /heic/i.test(typeOf(photo)) ? photo : await shrink(photo, 2400);
    const ptype = pic === photo ? typeOf(photo) : "image/jpeg";
    const pname = pic === photo ? photo.name : photo.name.replace(/\.[^.]+$/, "") + ".jpg";
    setMsg(msg, "Uploading your photo… 0%");
    const photoPath = await upload(`guests/${me.uid}/${Date.now()}-${safeName(pname)}`, pic, $("#gBar"), ptype, p => setMsg(msg, `Uploading your photo… ${Math.round(p * 100)}%`));
    const name = $("#gName").value.trim(), email = $("#gEmail").value.trim().toLowerCase();
    await fsM.addDoc(fsM.collection(db, "guests"), {
      uid: me.uid, name, email, instagram: insta, title: $("#gTitle").value.trim(), caption: $("#gCap").value.trim(),
      path: j.path, fileName: j.out.name, size: j.out.size, converted: !!j.converted, origName: j.orig,
      photoPath, photoName: pname, status: "new", t: fsM.serverTimestamp()
    });
    job = null;
    $("#gDoneName").textContent = name; $("#gDoneEmail").textContent = email;
    $("#gForm").classList.add("hidden"); $("#gDone").classList.remove("hidden");
    scrollTo({ top: 0, behavior: "smooth" });
  } catch (err) { btn.disabled = false; setMsg(msg, niceError(err), "err"); }
});
