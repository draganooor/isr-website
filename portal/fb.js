// Shared Firebase setup for the resident area and the admin page.
// Uses the same Firebase project as the live chat (config in chat-config.json).
const SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
const [appM, authM, fsM, stM] = await Promise.all(["app", "auth", "firestore", "storage"].map(m => import(`${SDK}firebase-${m}.js`)));
export const cfg = (await fetch("../chat-config.json", { cache: "no-store" }).then(r => r.json())).firebase;
export const app = appM.initializeApp(cfg);
export const auth = authM.getAuth(app);
export const db = fsM.getFirestore(app);
export const st = stM.getStorage(app);
export { appM, authM, fsM, stM };

export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const mb = n => n > 1e9 ? (n / 1e9).toFixed(2) + " GB" : (n / 1e6).toFixed(1) + " MB";
export const safeName = s => String(s).normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/-+/g, "-").slice(-80);
export const fbPhoto = u => typeof u === "string" && u.startsWith("https://firebasestorage.googleapis.com/") ? u : "";
export const setMsg = (el, text, kind = "") => { el.textContent = text; el.className = "msg " + kind; };

// browsers sometimes leave file.type empty (e.g. .aiff, .flac): guess from the extension
const EXT = { mp3: "audio/mpeg", wav: "audio/wav", aif: "audio/aiff", aiff: "audio/aiff", flac: "audio/flac", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", gif: "image/gif", mp4: "video/mp4", mov: "video/quicktime", pdf: "application/pdf" };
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
    const img = await createImageBitmap(file);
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
