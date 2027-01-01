// Guest DJ submission: no account needed. The visitor is signed in anonymously (like the live chat), the mix and the
// portrait go to Firebase Storage under guests/{uid}/, and one document in "guests" waits for ISR on the admin page.
// Right after sending, the DJ can choose a password (Dragan 23.12.2026): the anonymous visitor becomes a login with the same
// uid, and Mission Control (resident/app.js claimMix) opens as their own area with the status of the submission. Whoever is
// logged in as a guest already sends the next mix from that login.
// guest.ibizastardustradio.com (repo isr-guest) runs this same file with its own, older copy of index.html: the parts added later
// (#gSelf, #gHad, #gArea, #gAcc) are missing there. Code for anything new in the page must cope with that: an error while this
// file loads leaves the form without its submit handler, and "Send my mix" just reloads the page (23.12.2026 to 01.01.2027).
import { cfg, auth, db, st, authM, fsM, stM, $, safeName, setMsg, niceError, typeOf, upload, shrink } from "../portal/fb.js?v=4";
import { toJpeg, pickPhoto } from "../portal/photojpeg.js?v=1";
import { checkAudio } from "../portal/audio.js?v=4";
import { mp3Scan, present, damaged, DAMAGED } from "../portal/mp3scan.js?v=1";
import { bigUpload } from "../portal/bigupload.js?v=4";
import { t, LOC, translatePage, languageMenu } from "./i18n.js?v=9";

// the page in the visitor's language (guest/i18n.js); messages go through t() as well
// option values are fixed in English first (they go to ISR), only the visible text is translated
for (const o of document.querySelectorAll("option")) o.setAttribute("value", o.value);
// the menu goes in front of "Resident login", or at the end of the header where there is no such link (guest.ibizastardustradio.com)
translatePage(); languageMenu(document.querySelector("header a"), document.querySelector("header"));
const say = (el, text, kind) => setMsg(el, t(text), kind);
const nice = err => { const s = niceError(err), w = "Something went wrong:"; return s.startsWith(w) ? t(w) + s.slice(w.length) : t(s); };

let me = null;
const ready = new Promise(ok => authM.onAuthStateChanged(auth, u => { if (u) { me = u; ok(u); } }));
// country list: fixed English names, so the sheet can be grouped by country
const COUNTRIES = ["Afghanistan", "Åland Islands", "Albania", "Algeria", "American Samoa", "Andorra", "Angola", "Anguilla", "Antigua & Barbuda", "Argentina", "Armenia", "Aruba", "Australia", "Austria", "Azerbaijan", "Bahamas", "Bahrain", "Bangladesh", "Barbados", "Belarus", "Belgium", "Belize", "Benin", "Bermuda", "Bhutan", "Bolivia", "Bosnia & Herzegovina", "Botswana", "Brazil", "British Virgin Islands", "Brunei", "Bulgaria", "Burkina Faso", "Burundi", "Cambodia", "Cameroon", "Canada", "Cape Verde", "Cayman Islands", "Central African Republic", "Chad", "Chile", "China", "Colombia", "Comoros", "Cook Islands", "Costa Rica", "Croatia", "Cuba", "Curaçao", "Cyprus", "Czechia", "DR Congo", "Denmark", "Djibouti", "Dominica", "Dominican Republic", "Ecuador", "Egypt", "El Salvador", "Equatorial Guinea", "Eritrea", "Estonia", "Eswatini", "Ethiopia", "Faroe Islands", "Fiji", "Finland", "France", "French Guiana", "French Polynesia", "Gabon", "Gambia", "Georgia", "Germany", "Ghana", "Gibraltar", "Greece", "Greenland", "Grenada", "Guadeloupe", "Guam", "Guatemala", "Guernsey", "Guinea", "Guinea-Bissau", "Guyana", "Haiti", "Honduras", "Hong Kong", "Hungary", "Iceland", "India", "Indonesia", "Iran", "Iraq", "Ireland", "Isle of Man", "Israel", "Italy", "Ivory Coast", "Jamaica", "Japan", "Jersey", "Jordan", "Kazakhstan", "Kenya", "Kiribati", "Kosovo", "Kuwait", "Kyrgyzstan", "Laos", "Latvia", "Lebanon", "Lesotho", "Liberia", "Libya", "Liechtenstein", "Lithuania", "Luxembourg", "Macao", "Madagascar", "Malawi", "Malaysia", "Maldives", "Mali", "Malta", "Marshall Islands", "Martinique", "Mauritania", "Mauritius", "Mayotte", "Mexico", "Micronesia", "Moldova", "Monaco", "Mongolia", "Montenegro", "Montserrat", "Morocco", "Mozambique", "Myanmar", "Namibia", "Nauru", "Nepal", "Netherlands", "New Caledonia", "New Zealand", "Nicaragua", "Niger", "Nigeria", "North Macedonia", "Norway", "Oman", "Pakistan", "Palau", "Palestine", "Panama", "Papua New Guinea", "Paraguay", "Peru", "Philippines", "Poland", "Portugal", "Puerto Rico", "Qatar", "Republic of the Congo", "Romania", "Russia", "Rwanda", "Réunion", "Samoa", "San Marino", "Saudi Arabia", "Senegal", "Serbia", "Seychelles", "Sierra Leone", "Singapore", "Sint Maarten", "Slovakia", "Slovenia", "Solomon Islands", "Somalia", "South Africa", "South Korea", "South Sudan", "Spain", "Sri Lanka", "St. Kitts & Nevis", "St. Lucia", "St. Martin", "St. Pierre & Miquelon", "St. Vincent & Grenadines", "Sudan", "Suriname", "Sweden", "Switzerland", "Syria", "São Tomé & Príncipe", "Taiwan", "Tajikistan", "Tanzania", "Thailand", "Timor-Leste", "Togo", "Tonga", "Trinidad & Tobago", "Tunisia", "Turkmenistan", "Turks & Caicos Islands", "Tuvalu", "Türkiye", "U.S. Virgin Islands", "Uganda", "Ukraine", "United Arab Emirates", "United Kingdom", "United States", "Uruguay", "Uzbekistan", "Vanuatu", "Vatican City", "Venezuela", "Vietnam", "Yemen", "Zambia", "Zimbabwe"];
// shown in the visitor's language (the browser's own country names), the value stays the English name
const REGION = (() => { const m = {}; try { const en = new Intl.DisplayNames(["en"], { type: "region" });
  for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) { const c = String.fromCharCode(a, b); try { const n = en.of(c); if (n && n !== c) m[n] = c; } catch (e) {} } } catch (e) {} return m; })();
const ALIAS = { "Bosnia & Herzegovina": "BA", "Czechia": "CZ", "DR Congo": "CD", "Republic of the Congo": "CG", "Ivory Coast": "CI", "Türkiye": "TR", "Macao": "MO", "Kosovo": "XK", "Palestine": "PS", "Myanmar": "MM", "Eswatini": "SZ", "Cape Verde": "CV", "Vatican City": "VA", "Micronesia": "FM", "Hong Kong": "HK", "Timor-Leste": "TL", "North Macedonia": "MK", "Réunion": "RE", "Curaçao": "CW", "São Tomé & Príncipe": "ST", "Åland Islands": "AX" };
const countryName = (() => { try { const d = new Intl.DisplayNames([LOC], { type: "region" }); return n => { const c = ALIAS[n] || REGION[n]; try { return (c && d.of(c)) || n; } catch (e) { return n; } }; } catch (e) { return n => n; } })();
$("#gCountry").append(...COUNTRIES.map(n => new Option(countryName(n), n)).sort((a, b) => a.text.localeCompare(b.text, LOC)));
// a DJ who is logged in stays logged in (signing in anonymously would throw them out of Mission Control)
auth.authStateReady().then(() => auth.currentUser || authM.signInAnonymously(auth)).catch(err => setMsg($("#gMsg"), nice(err), "err"));

// logged in: "guest" = a guest login (or one without an area yet), "resident" = anyone else with a Mission Control login
let ROLE = "";
const ACCEPTED = ["approved", "booked", "done", "expired", "resident"];
const whoami = ready.then(async u => {
  if (u.isAnonymous) return;
  try {
    const d = await fsM.getDoc(fsM.doc(db, "access", u.uid)), a = d.exists() ? d.data() : null;
    ROLE = !a || a.role === "guest" ? "guest" : "resident";
    if (ROLE !== "guest") return;
    const mine = (await fsM.getDocs(fsM.query(fsM.collection(db, "guests"), fsM.where("uid", "==", u.uid)))).docs.map(x => ({ id: x.id, ...x.data() }));
    if (a?.gid && !mine.some(x => x.id === a.gid)) { const g = await fsM.getDoc(fsM.doc(db, "guests", a.gid)); if (g.exists()) mine.push({ id: g.id, ...g.data() }); }
    if ($("#gHad") && (a?.bookKey || mine.some(x => ACCEPTED.includes(x.status)))) { cancelJob(); $("#gForm").classList.add("hidden"); $("#gHad").classList.remove("hidden"); return; }
    // the next mix goes in with the email of this login; what we know from the last one is filled in, never over typed text
    $("#gEmail").value = u.email; $("#gEmail").readOnly = true;
    const last = mine.sort((x, y) => (y.t?.seconds || 0) - (x.t?.seconds || 0))[0];
    if (last) for (const [id, k] of [["gFirst", "firstName"], ["gLast", "lastName"], ["gName", "name"], ["gInsta", "instagram"], ["gGenre", "genre"], ["gCountry", "country"], ["gExp", "experience"]])
      if (!$("#" + id).value && last[k]) $("#" + id).value = last[k];
  } catch (e) { console.warn("login check", e); }
});

const countTags = s => ({ at: (s.match(/(^|\s)@[\w.]+/g) || []).length, hash: (s.match(/(^|\s)#[^\s#]+/g) || []).length });
function updateCount() {
  const c = countTags($("#gCap").value);
  const n = $("#gCap").value.length;
  $("#gCount").textContent = t("{n} of 2200 characters", { n }) + (c.at || c.hash ? " · " + t("{at} of 20 artists tagged", { at: c.at }) + " · " + t("{hash} of 5 hashtags", { hash: c.hash }) : "");
  $("#gCount").classList.toggle("warn", c.at > 20 || c.hash > 5 || n > 2200);
  return c;
}
$("#gCap").addEventListener("input", updateCount); updateCount();

// The mix starts uploading as soon as it is picked, so it is done by the time the form is filled in.
let job = null;
function cancelJob() {
  if (!job) return;
  const j = job; job = null;
  j.cancelled = true; j.abort.abort(); try { j.task?.cancel(); } catch {}
  if (j.path) stM.deleteObject(stM.ref(st, j.path)).catch(() => {});
}
function startJob(f, convert, heard0) { // heard0: minutes found in an MP3 that looks damaged
  const fmsg = $("#gFileMsg"), bar = $("#gBar");
  const j = { orig: f.name, converted: convert, cancelled: false, abort: new AbortController(), done: false };
  $("#gBtn").disabled = true;
  $("#gCancel").textContent = t("Cancel upload"); $("#gCancel").classList.remove("hidden");
  const show = (text, p, kind = "") => { if (j.cancelled) return; setMsg(fmsg, text, kind); bar.hidden = false; if (p == null) bar.removeAttribute("value"); else bar.value = p; };
  j.promise = (async () => {
    let out = f;
    if (convert) {
      show(t("Converting to MP3… {p}%", { p: 0 }), 0);
      try {
        const { toMp3 } = await import("../portal/convert.js?v=4");
        out = await toMp3(f, { signal: j.abort.signal, onProgress: p => show(t("Converting to MP3… {p}%", { p: Math.round(p * 100) }), p / 2) });
      } catch (err) {
        if (j.cancelled) throw err;
        console.error(err);
        if (heard0 != null) throw Object.assign(new Error("damaged"), { say: t(DAMAGED, { min: Math.floor(heard0) }) });
        throw new Error("Sorry, this file couldn't be read. Please try an MP3 or WAV file, or use Chrome on a computer.");
      }
      if (j.cancelled) throw new Error("cancelled");
      if (out.size > 3e8) throw new Error("This mix is too long. Please upload about 60 minutes.");
    }
    const heard = await mp3Scan(out), sound = { min: heard.min, claim: Math.max(heard.claim, out.claim || 0, heard.min / (convert ? await present(f).catch(() => 1) || 1 : 1)) };
    if (j.cancelled) throw new Error("cancelled");
    if (damaged(sound)) throw Object.assign(new Error("damaged"), { say: t(DAMAGED, { min: Math.floor(sound.min) }) });
    const u = await ready;
    const path = `guests/${u.uid}/${Date.now()}-${safeName(out.name)}`;
    const base = convert ? 0.5 : 0, part = convert ? 0.5 : 1;
    show(t("Uploading… {p}%", { p: Math.round(base * 100) }), base);
    // Own chunked upload (portal/bigupload.js): the Firebase SDK's uploader and a single big request both stalled in Safari.
    const t0 = Date.now(), ac = new AbortController();
    j.task = { cancel: () => ac.abort() };
    await bigUpload({
      bucket: cfg.storageBucket, path, file: out, type: "audio/mpeg", signal: ac.signal, getToken: () => u.getIdToken(),
      onProgress: (sent, total) => {
        const done = total ? sent / total : 0, p = base + part * done, secs = (Date.now() - t0) / 1000;
        const left = done > 0.02 && secs > 10 ? Math.ceil(secs * (1 - done) / done / 60) : 0;
        show(left > 1 ? t("Uploading… {p}%", { p: Math.round(p * 100) }) + " · " + t("about {left} min left, keep this page open", { left }) : t("Uploading… {p}% · keep this page open", { p: Math.round(p * 100) }), p);
      }
    });
    j.path = path; j.out = out; j.done = true;
    show(t("Upload complete ✓"), 1, "ok");
    if (job === j) { $("#gBtn").disabled = false; $("#gCancel").textContent = t("Remove this file"); }
    return j;
  })();
  j.promise.catch(err => { if (!j.cancelled) { $("#gCancel").classList.add("hidden"); setMsg(fmsg, err.say ? err.say : /^(Sorry|This mix)/.test(err.message || "") ? t(err.message) : nice(err), "err"); bar.hidden = true; } });
  return j;
}
$("#gFile").addEventListener("change", async () => {
  cancelJob();
  const f = $("#gFile").files[0], fmsg = $("#gFileMsg");
  setMsg(fmsg, ""); setMsg($("#gMsg"), ""); $("#gBar").hidden = true; $("#gBtn").disabled = true; $("#gCancel").classList.add("hidden");
  if (!f) return;
  // MP3s are uploaded as they are (any bitrate); only other formats are turned into MP3 in the browser
  const r = /\.mp3$/i.test(f.name) || f.type === "audio/mpeg" ? (f.size > 1.6e9 ? "This file is bigger than 1.5 GB. Please upload a mix of about 60 minutes." : "") : await checkAudio(f);
  if (r && r !== "convert") { say(fmsg, r, "err"); $("#gFile").value = ""; return; }
  // an MP3 that looks damaged goes through the converter: it can read more than mp3scan.js, and decides what is really in it
  const mp3 = /\.mp3$/i.test(f.name) ? await mp3Scan(f).catch(() => ({ min: 0 })) : null, bad = !!mp3 && damaged(mp3);
  if (f !== $("#gFile").files[0]) return; // another file was picked meanwhile
  job = startJob(f, bad || r === "convert", bad ? mp3.min : null);
});
$("#gCancel").addEventListener("click", () => {
  cancelJob();
  $("#gFile").value = ""; $("#gBar").hidden = true; $("#gBtn").disabled = true; $("#gCancel").classList.add("hidden");
  say($("#gFileMsg"), "Upload cancelled. Choose the right file above."); setMsg($("#gMsg"), "");
});
addEventListener("beforeunload", e => { if (job && !job.done && !job.cancelled) { e.preventDefault(); e.returnValue = ""; } });

// Fast-Track (Dragan 20.12.2026): a resident's personal link /guest/?ref=<code> (refCodes, resident/referral.js). The mix
// goes in with ref + fastTrack, ISR decides about a residency within 3 days and the resident who sent the link gets €25
// credit once the friend is a resident and has paid 3 times (scripts/referrals.py). The code is kept for this visit.
let REF = null;
(async () => {
  const q = new URLSearchParams(location.search).get("ref") || sessionStorage.getItem("isrRef") || "";
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(q)) return;
  try {
    await ready;
    const d = await fsM.getDoc(fsM.doc(db, "refCodes", q));
    if (!d.exists()) return;
    REF = q; sessionStorage.setItem("isrRef", q);
    const box = document.createElement("div");
    box.className = "card"; box.id = "gFast"; box.style.background = "#fbeee7";
    box.innerHTML = `<h2>⚡ ${t("Fast-Track invitation from {name}", { name: "<span></span>" })}</h2><p>${t("You were invited by a Resident DJ of Ibiza Stardust Radio. Send us your mix below: you get our decision about a residency within 3 days.")}</p>`;
    box.querySelector("h2 span").textContent = d.data().name || "";
    $("#gForm").before(box);
    const p = $("#gDone p"); if (p) p.textContent = t("Your Fast-Track mix is with us. You get our decision about a residency by email within 3 days. Please also check your spam folder.");
  } catch (e) { REF = null; }
})();

// Phones only: most mixes are on a computer, so the DJ can send the page to themselves (Dragan 23.12.2026, Instagram ads).
// The link keeps the campaign (utm_*) and the Fast-Track code; utm_content=self-link marks the visit in Plausible.
if ($("#gSelf") && matchMedia("(pointer: coarse) and (max-width: 820px)").matches) {
  const from = new URLSearchParams(location.search), url = new URL(location.origin + location.pathname);
  for (const [k, v] of from) if (/^utm_/.test(k) || k === "ref") url.searchParams.set(k, v);
  url.searchParams.set("utm_content", "self-link");
  const link = url.href, msg = $("#gSelfMsg"), sent = () => window.plausible?.("Guest link sent");
  $("#gSelf").classList.remove("hidden");
  $("#gSend").addEventListener("click", async () => {
    // the in-app browsers of Instagram and Facebook have no share menu on some phones: open an email instead
    if (!navigator.share) { sent(); location.href = `mailto:?subject=${encodeURIComponent(t("Submit your mix") + " · Ibiza Stardust Radio")}&body=${encodeURIComponent(link)}`; return; }
    try { await navigator.share({ title: t("Submit your mix") + " · Ibiza Stardust Radio", url: link }); sent(); }
    catch (err) { if (err.name !== "AbortError") setMsg(msg, link); }
  });
  $("#gCopy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(link); setMsg(msg, t("Link copied ✓"), "ok"); sent(); }
    catch (err) { setMsg(msg, link); }
  });
}

const handle = s => { s = s.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/[/?].*$/, "").replace(/^@+/, ""); return s ? "@" + s : ""; };

// checked and turned into JPEG as soon as it is picked (portal/photojpeg.js)
const BADPHOTO = "This file can't be used as a photo. Please choose a JPG or PNG.";
$("#gPhoto").addEventListener("change", e => pickPhoto(e.target, t, BADPHOTO));
$("#gForm").addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#gMsg"), btn = $("#gBtn");
  if (!job) return say(msg, "Please choose your mix.", "err");
  const photo = $("#gPhoto").files[0], c = updateCount();
  if (!photo || photo.size > 3e8 || !/^image\//.test(typeOf(photo))) return say(msg, "Please choose a portrait photo (JPG, PNG or HEIC).", "err");
  if (c.at > 20) return say(msg, "Please tag at most 20 artists in your caption.", "err");
  if (c.hash > 5) return say(msg, "Please use at most 5 hashtags in your caption.", "err");
  const insta = handle($("#gInsta").value);
  if (!/^@[\w.]{1,30}$/.test(insta)) return say(msg, "Please enter your Instagram name, for example @yourname.", "err");
  const genre = $("#gGenre").value.trim(), country = $("#gCountry").value, experience = $("#gExp").value;
  if (!genre || !country || !experience) return say(msg, "Please fill in genre, country and your experience as a DJ.", "err");
  btn.disabled = true;
  const j = job;
  let pic0;
  try { pic0 = await toJpeg(photo); } catch (err) { btn.disabled = false; return say(msg, BADPHOTO, "err"); }
  try {
    await whoami;
    if (!j.done) say(msg, "Almost there… your mix is still uploading, keep this page open.");
    try { await j.promise; } catch (err) { btn.disabled = false; return say(msg, "The mix upload didn't work. Please choose the file again.", "err"); }
    if (j !== job) { btn.disabled = false; return; }
    const pic = await shrink(pic0, 2400);
    const ptype = pic === pic0 ? pic0.type : "image/jpeg";
    const pname = pic === pic0 ? pic0.name : pic0.name.replace(/\.[^.]+$/, "") + ".jpg";
    setMsg(msg, t("Uploading your photo… {p}%", { p: 0 }));
    const photoPath = await upload(`guests/${me.uid}/${Date.now()}-${safeName(pname)}`, pic, $("#gBar"), ptype, p => setMsg(msg, t("Uploading your photo… {p}%", { p: Math.round(p * 100) })));
    const firstName = $("#gFirst").value.trim(), lastName = $("#gLast").value.trim();
    const name = $("#gName").value.trim(), email = $("#gEmail").value.trim().toLowerCase();
    const ref = await fsM.addDoc(fsM.collection(db, "guests"), {
      uid: me.uid, firstName, lastName, name, email, instagram: insta, title: $("#gTitle").value.trim(), caption: $("#gCap").value.trim(), genre, country, experience,
      path: j.path, fileName: j.out.name, size: j.out.size, converted: !!j.converted, origName: j.orig,
      photoPath, photoName: pname, status: "new", t: fsM.serverTimestamp(), ...(REF ? { ref: REF, fastTrack: true } : {})
    });
    job = null;
    $("#gDoneName").textContent = name;
    $("#gForm").classList.add("hidden"); $("#gDone").classList.remove("hidden"); window.plausible?.("Guest submission");
    offerArea(ref.id, email);
    scrollTo({ top: 0, behavior: "smooth" });
  } catch (err) { btn.disabled = false; setMsg(msg, nice(err), "err"); }
});

// After sending: the DJ's own area. The mix id is kept in this browser (isrMix), Mission Control adds the mix to the login.
let MIX = "", HAS_LOGIN = false;
function offerArea(gid, email) {
  MIX = gid;
  if (ROLE === "resident" || !$("#gAcc")) return; // residents have their Mission Control, the answer comes by email
  if (ROLE === "guest") {
    $("#gDoneP").textContent = t("Your mix is with us. You find our decision in your area.") + " " + t("If your mix is accepted, we also send you an email.");
    $("#gArea").classList.remove("hidden");
    return;
  }
  $("#gAccEmail").value = email; $("#gAcc").classList.remove("hidden");
}
// this email has a login already (an earlier submission): its password instead of a new one
function askLogin() {
  HAS_LOGIN = true;
  $("#gAccP").textContent = t("This email already has a login. Enter your password and we add this mix to your area.");
  $("#gPassL").textContent = t("Password"); $("#gPass").autocomplete = "current-password"; $("#gPass").value = "";
  $("#gPass2Box").classList.add("hidden"); $("#gReset").classList.remove("hidden"); $("#gPass").focus();
}
$("#gAcc")?.addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#gAccMsg"), btn = $("#gAccBtn"), p = $("#gPass").value, email = $("#gAccEmail").value;
  setMsg(msg, "");
  if (!HAS_LOGIN && p.length < 8) return say(msg, "Please use at least 8 characters.", "err");
  if (!HAS_LOGIN && p !== $("#gPass2").value) return say(msg, "The two passwords don't match.", "err");
  btn.disabled = true;
  try {
    if (HAS_LOGIN) await authM.signInWithEmailAndPassword(auth, email, p);
    else await authM.linkWithCredential(auth.currentUser, authM.EmailAuthProvider.credential(email, p));
    try { localStorage.setItem("isrMix", MIX); } catch (err) {}
    window.plausible?.("Guest area");
    location.href = "../resident/";
  } catch (err) {
    btn.disabled = false;
    if (!HAS_LOGIN && /email-already-in-use|credential-already-in-use/.test(err.code || "")) return askLogin();
    setMsg(msg, nice(err), "err");
  }
});
// same way as in Mission Control: the link comes from ISR's own address (scripts/password_links.py)
$("#gReset")?.addEventListener("click", async () => {
  try {
    await fsM.addDoc(fsM.collection(db, "pwreq"), { email: $("#gAccEmail").value, t: fsM.serverTimestamp() });
    try { localStorage.setItem("isrMix", MIX); } catch (err) {} // logging in later in this browser still adds the mix
    say($("#gAccMsg"), "A link to set your password arrives by email within a few minutes. Please also check your spam folder.", "ok");
  } catch (err) { setMsg($("#gAccMsg"), nice(err), "err"); }
});
