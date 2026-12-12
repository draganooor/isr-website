// Guest DJ submission: no account. The visitor is signed in anonymously (like the live chat), the mix and the
// portrait go to Firebase Storage under guests/{uid}/, and one document in "guests" waits for ISR on the admin page.
import { cfg, auth, db, st, authM, fsM, stM, $, safeName, setMsg, niceError, typeOf, upload, shrink } from "../portal/fb.js?v=4";
import { checkAudio } from "../portal/audio.js?v=4";
import { bigUpload } from "../portal/bigupload.js?v=4";

let me = null;
const ready = new Promise(ok => authM.onAuthStateChanged(auth, u => { if (u) { me = u; ok(u); } }));
// country list: fixed English names, so the sheet can be grouped by country
const COUNTRIES = ["Afghanistan", "Åland Islands", "Albania", "Algeria", "American Samoa", "Andorra", "Angola", "Anguilla", "Antigua & Barbuda", "Argentina", "Armenia", "Aruba", "Australia", "Austria", "Azerbaijan", "Bahamas", "Bahrain", "Bangladesh", "Barbados", "Belarus", "Belgium", "Belize", "Benin", "Bermuda", "Bhutan", "Bolivia", "Bosnia & Herzegovina", "Botswana", "Brazil", "British Virgin Islands", "Brunei", "Bulgaria", "Burkina Faso", "Burundi", "Cambodia", "Cameroon", "Canada", "Cape Verde", "Cayman Islands", "Central African Republic", "Chad", "Chile", "China", "Colombia", "Comoros", "Cook Islands", "Costa Rica", "Croatia", "Cuba", "Curaçao", "Cyprus", "Czechia", "DR Congo", "Denmark", "Djibouti", "Dominica", "Dominican Republic", "Ecuador", "Egypt", "El Salvador", "Equatorial Guinea", "Eritrea", "Estonia", "Eswatini", "Ethiopia", "Faroe Islands", "Fiji", "Finland", "France", "French Guiana", "French Polynesia", "Gabon", "Gambia", "Georgia", "Germany", "Ghana", "Gibraltar", "Greece", "Greenland", "Grenada", "Guadeloupe", "Guam", "Guatemala", "Guernsey", "Guinea", "Guinea-Bissau", "Guyana", "Haiti", "Honduras", "Hong Kong", "Hungary", "Iceland", "India", "Indonesia", "Iran", "Iraq", "Ireland", "Isle of Man", "Israel", "Italy", "Ivory Coast", "Jamaica", "Japan", "Jersey", "Jordan", "Kazakhstan", "Kenya", "Kiribati", "Kosovo", "Kuwait", "Kyrgyzstan", "Laos", "Latvia", "Lebanon", "Lesotho", "Liberia", "Libya", "Liechtenstein", "Lithuania", "Luxembourg", "Macao", "Madagascar", "Malawi", "Malaysia", "Maldives", "Mali", "Malta", "Marshall Islands", "Martinique", "Mauritania", "Mauritius", "Mayotte", "Mexico", "Micronesia", "Moldova", "Monaco", "Mongolia", "Montenegro", "Montserrat", "Morocco", "Mozambique", "Myanmar", "Namibia", "Nauru", "Nepal", "Netherlands", "New Caledonia", "New Zealand", "Nicaragua", "Niger", "Nigeria", "North Macedonia", "Norway", "Oman", "Pakistan", "Palau", "Palestine", "Panama", "Papua New Guinea", "Paraguay", "Peru", "Philippines", "Poland", "Portugal", "Puerto Rico", "Qatar", "Republic of the Congo", "Romania", "Russia", "Rwanda", "Réunion", "Samoa", "San Marino", "Saudi Arabia", "Senegal", "Serbia", "Seychelles", "Sierra Leone", "Singapore", "Sint Maarten", "Slovakia", "Slovenia", "Solomon Islands", "Somalia", "South Africa", "South Korea", "South Sudan", "Spain", "Sri Lanka", "St. Kitts & Nevis", "St. Lucia", "St. Martin", "St. Pierre & Miquelon", "St. Vincent & Grenadines", "Sudan", "Suriname", "Sweden", "Switzerland", "Syria", "São Tomé & Príncipe", "Taiwan", "Tajikistan", "Tanzania", "Thailand", "Timor-Leste", "Togo", "Tonga", "Trinidad & Tobago", "Tunisia", "Turkmenistan", "Turks & Caicos Islands", "Tuvalu", "Türkiye", "U.S. Virgin Islands", "Uganda", "Ukraine", "United Arab Emirates", "United Kingdom", "United States", "Uruguay", "Uzbekistan", "Vanuatu", "Vatican City", "Venezuela", "Vietnam", "Yemen", "Zambia", "Zimbabwe"];
$("#gCountry").append(...COUNTRIES.map(n => new Option(n)));
authM.signInAnonymously(auth).catch(err => setMsg($("#gMsg"), niceError(err), "err"));

const countTags = t => ({ at: (t.match(/(^|\s)@[\w.]+/g) || []).length, hash: (t.match(/(^|\s)#[^\s#]+/g) || []).length });
function updateCount() {
  const c = countTags($("#gCap").value);
  const n = $("#gCap").value.length;
  $("#gCount").textContent = `${n} of 2200 characters` + (c.at || c.hash ? ` · ${c.at} of 20 artists tagged · ${c.hash} of 5 hashtags` : "");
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
    // Own chunked upload (portal/bigupload.js): the Firebase SDK's uploader and a single big request both stalled in Safari.
    const t0 = Date.now(), ac = new AbortController();
    j.task = { cancel: () => ac.abort() };
    await bigUpload({
      bucket: cfg.storageBucket, path, file: out, type: "audio/mpeg", signal: ac.signal, getToken: () => u.getIdToken(),
      onProgress: (sent, total) => {
        const done = total ? sent / total : 0, p = base + part * done, secs = (Date.now() - t0) / 1000;
        const left = done > 0.02 && secs > 10 ? Math.ceil(secs * (1 - done) / done / 60) : 0;
        show(`Uploading… ${Math.round(p * 100)}%` + (left > 1 ? ` · about ${left} min left, keep this page open` : " · keep this page open"), p);
      }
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
  const genre = $("#gGenre").value.trim(), country = $("#gCountry").value, experience = $("#gExp").value;
  if (!genre || !country || !experience) return setMsg(msg, "Please fill in genre, country and your experience as a DJ.", "err");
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
    const firstName = $("#gFirst").value.trim(), lastName = $("#gLast").value.trim();
    const name = $("#gName").value.trim(), email = $("#gEmail").value.trim().toLowerCase();
    await fsM.addDoc(fsM.collection(db, "guests"), {
      uid: me.uid, firstName, lastName, name, email, instagram: insta, title: $("#gTitle").value.trim(), caption: $("#gCap").value.trim(), genre, country, experience,
      path: j.path, fileName: j.out.name, size: j.out.size, converted: !!j.converted, origName: j.orig,
      photoPath, photoName: pname, status: "new", t: fsM.serverTimestamp()
    });
    job = null;
    $("#gDoneName").textContent = name;
    $("#gForm").classList.add("hidden"); $("#gDone").classList.remove("hidden"); window.plausible?.("Guest submission");
    scrollTo({ top: 0, behavior: "smooth" });
  } catch (err) { btn.disabled = false; setMsg(msg, niceError(err), "err"); }
});
