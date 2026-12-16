// Resident photos under "Your page" (Dragan 16.12.2026): up to 5 per resident. Each is checked on upload
// (portal/photocheck.js) and again by scripts/photo_quality.py (photo-quality.json: "ok" | "check" | "no").
// ISR's own choice in the admin tab "Fotos" (photoPicks/{slug}.v) always wins. The DJ picks one as page photo;
// the posters rotate between all approved photos (scripts/archive_drive.py).
import { db, fsM } from "./fb.js";
export const MAX_PHOTOS = 5;
// stable id of a photo: its file name in Firebase Storage without the extension (photos/{uid}/{time}.jpg → "{time}")
export const photoId = url => { try { return decodeURIComponent(String(url).split("/o/")[1].split("?")[0]).split("/").pop().replace(/\.\w+$/, ""); } catch (e) { return ""; } };
// "ok" (approved), "check" (ISR decides), "no" (blocked), "new" (not looked at yet)
export const photoStatus = (url, picks, quality) => (picks?.v || {})[photoId(url)] || quality?.[url]?.v || "new";
export const loadQuality = () => fetch("../photo-quality.json", { cache: "no-store" }).then(r => r.json()).catch(() => ({}));
export const loadPicks = slug => fsM.getDoc(fsM.doc(db, "photoPicks", slug)).then(d => d.exists() ? d.data() : {}).catch(() => ({}));
export const allPicks = () => fsM.getDocs(fsM.collection(db, "photoPicks")).then(s => Object.fromEntries(s.docs.map(d => [d.id, d.data()]))).catch(() => ({}));
// photos of a page: the list, or the single older page photo
export const pagePhotos = p => { const l = Array.isArray(p?.photos) ? p.photos.filter(Boolean) : []; return l.length ? l : p?.photoUrl ? [p.photoUrl] : []; };
