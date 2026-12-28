// Shared Firebase setup for the resident area and the admin page.
// Uses the same Firebase project as the live chat (config in chat-config.json).
const SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
const [appM, authM, fsRaw, stM] = await Promise.all(["app", "auth", "firestore", "storage"].map(m => import(`${SDK}firebase-${m}.js`)));
// Activity log (Dragan 17.12.2026, portal/activity.js): every successful write of Mission Control and the admin page is
// reported to onWrite's listener, which turns the ones that matter into an entry of activity/. fsM is the Firestore SDK
// with setDoc/addDoc/updateDoc/deleteDoc, batches and transactions wrapped for that; fsRaw is the plain SDK.
let WRITE_HOOK = null;
export const onWrite = f => { WRITE_HOOK = f; };
const report = ops => { if (WRITE_HOOK) for (const o of ops) try { WRITE_HOOK(o); } catch (e) { console.error(e); } };
const pathOf = r => r && r.path || "";
const fieldsOf = a => { // updateDoc(ref, {…}) or updateDoc(ref, "field", value, …)
  if (a.length < 2) return a[0];
  const o = {}; for (let i = 0; i + 1 < a.length; i += 2) o[String(a[i])] = a[i + 1]; return o;
};
const fsM = {
  ...fsRaw,
  setDoc: (ref, data, o) => fsRaw.setDoc(ref, data, o).then(r => (report([{ op: "set", path: pathOf(ref), data, merge: !!o?.merge }]), r)),
  addDoc: (col, data) => fsRaw.addDoc(col, data).then(r => (report([{ op: "add", path: pathOf(r), data }]), r)),
  updateDoc: (ref, ...a) => fsRaw.updateDoc(ref, ...a).then(r => (report([{ op: "update", path: pathOf(ref), data: fieldsOf(a) }]), r)),
  deleteDoc: ref => fsRaw.deleteDoc(ref).then(r => (report([{ op: "delete", path: pathOf(ref), data: null }]), r)),
  writeBatch: d => {
    const b = fsRaw.writeBatch(d), ops = [];
    const w = {
      set: (ref, data, o) => (b.set(ref, data, o), ops.push({ op: "set", path: pathOf(ref), data, merge: !!o?.merge }), w),
      update: (ref, ...a) => (b.update(ref, ...a), ops.push({ op: "update", path: pathOf(ref), data: fieldsOf(a) }), w),
      delete: ref => (b.delete(ref), ops.push({ op: "delete", path: pathOf(ref), data: null }), w),
      commit: () => b.commit().then(r => (report(ops), r)),
    };
    return w;
  },
  runTransaction: (d, fn, o) => {
    let ops = [];
    return fsRaw.runTransaction(d, tx => {
      ops = [];  // a transaction can run more than once; only the last try counts
      const w = {
        get: ref => tx.get(ref),
        set: (ref, data, op) => (tx.set(ref, data, op), ops.push({ op: "set", path: pathOf(ref), data, merge: !!op?.merge }), w),
        update: (ref, ...a) => (tx.update(ref, ...a), ops.push({ op: "update", path: pathOf(ref), data: fieldsOf(a) }), w),
        delete: ref => (tx.delete(ref), ops.push({ op: "delete", path: pathOf(ref), data: null }), w),
      };
      return fn(w);
    }, o).then(r => (report(ops), r));
  },
};
export const cfg = (await fetch("../chat-config.json", { cache: "no-store" }).then(r => r.json())).firebase;
// the admin keeps its own login (Dragan 18.12.): a Mission Control, guest or anonymous login on the same site no longer logs the admin out
export const app = /\/admin\//.test(location.pathname) ? appM.initializeApp(cfg, "isr-admin") : appM.initializeApp(cfg);
export const auth = authM.getAuth(app);
export const db = fsM.getFirestore(app);
export const st = stM.getStorage(app);
export { appM, authM, fsM, fsRaw, stM };

export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const mb = n => n > 1e9 ? (n / 1e9).toFixed(2) + " GB" : (n / 1e6).toFixed(1) + " MB";
export const safeName = s => String(s).normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/-+/g, "-").slice(-80);
export const fbPhoto = u => typeof u === "string" && u.startsWith("https://firebasestorage.googleapis.com/") ? u : "";
export const setMsg = (el, text, kind = "") => { el.textContent = text; el.className = "msg " + kind; };

// browsers sometimes leave file.type empty (e.g. .aiff, .flac): guess from the extension
const EXT = { mp3: "audio/mpeg", wav: "audio/wav", aif: "audio/aiff", aiff: "audio/aiff", flac: "audio/flac", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif", hif: "image/heif", avif: "image/avif", tif: "image/tiff", tiff: "image/tiff", bmp: "image/bmp", gif: "image/gif", mp4: "video/mp4", mov: "video/quicktime", pdf: "application/pdf" };
export const typeOf = f => f.type || EXT[(f.name.split(".").pop() || "").toLowerCase()] || "application/octet-stream";

// resumable upload with a progress bar; resolves with the storage path
export function upload(path, file, bar, contentType = typeOf(file), onProgress) {
  return new Promise((ok, fail) => {
    const task = stM.uploadBytesResumable(stM.ref(st, path), file, { contentType });
    if (bar) { bar.hidden = false; bar.value = 0; }
    task.on("state_changed", s => {
      const p = s.totalBytes ? s.bytesTransferred / s.totalBytes : 0;
      if (bar) bar.value = p;
      if (onProgress) onProgress(p, s.bytesTransferred, s.totalBytes);
    }, fail, () => ok(path));
  });
}

// shrink a photo in the browser so uploads stay small (max 1600 px, JPEG)
export async function shrink(file, max = 1600) {
  try {
    const img = await createImageBitmap(file).catch(async () => { // some iPhones open HEIC photos only as a picture element
      const i = new Image(), u = URL.createObjectURL(file); i.src = u;
      try { await i.decode(); } finally { URL.revokeObjectURL(u); }
      return i;
    });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), "image/jpeg", .88));
  } catch (e) { return file; }
}

// residents list from the site, with approved profile edits laid on top
export async function residents() {
  const list = await fetch("../residents.json", { cache: "no-store" }).then(r => r.json());
  const over = await overrides();
  const known = new Set(list.map(r => r.slug));
  return list.map(r => over[r.slug] ? { ...r, ...over[r.slug] } : r)
    .concat(Object.entries(over).filter(([k]) => !known.has(k)).map(([slug, o]) => ({ slug, new: true, ...o })));
}
export async function overrides() {
  let over = {};
  try {
    const d = await fsM.getDoc(fsM.doc(db, "public", "residents"));
    over = d.exists() ? JSON.parse(d.data().data || "{}") : {};
  } catch (e) {}
  // pages the residents published themselves (pages/{slug}) win over older approved changes
  try {
    (await fsM.getDocs(fsM.collection(db, "pages"))).forEach(d => { const p = d.data(); over[d.id] = { ...(over[d.id] || {}), name: p.name, bio: p.bio, links: p.links || {}, ...(p.photoUrl ? { photoUrl: p.photoUrl } : {}) }; });
  } catch (e) {}
  return over;
}

// plain-language error messages
export function niceError(e, de = false) {
  const c = (e && e.code) || "";
  const m = {
    "auth/invalid-credential": ["Email or password is wrong.", "E-Mail oder Passwort ist falsch."],
    "auth/wrong-password": ["Email or password is wrong.", "E-Mail oder Passwort ist falsch."],
    "auth/user-not-found": ["There is no account for this email yet.", "Für diese E-Mail gibt es noch kein Konto."],
    "auth/invalid-email": ["Please check the email address.", "Bitte die E-Mail-Adresse prüfen."],
    "auth/too-many-requests": ["Too many tries. Please wait a few minutes.", "Zu viele Versuche. Bitte ein paar Minuten warten."],
    "auth/email-already-in-use": ["This email already has an account.", "Diese E-Mail hat schon ein Konto."],
    "auth/weak-password": ["Please choose a password with at least 6 characters.", "Bitte ein Passwort mit mindestens 6 Zeichen wählen."],
    "auth/network-request-failed": ["No connection. Please try again.", "Keine Verbindung. Bitte nochmal versuchen."],
    "storage/unauthorized": ["Upload not allowed. Is the file type right and not too big?", "Upload nicht erlaubt (Dateityp oder Größe?)."],
    "storage/canceled": ["Upload cancelled.", "Upload abgebrochen."],
    "auth/operation-not-allowed": ["Logins are not switched on yet. Please try again later.", "E-Mail-Login ist in Firebase noch nicht eingeschaltet (Authentication → Anmeldemethode → E-Mail/Passwort)."],
    "permission-denied": ["Not allowed. Please log in again.", "Keine Berechtigung."],
  }[c];
  return m ? m[de ? 1 : 0] : (de ? "Etwas ist schiefgelaufen: " : "Something went wrong: ") + (e && e.message || e);
}
