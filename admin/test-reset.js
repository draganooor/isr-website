// "Resident-Test zurücksetzen" (Dragan 29.12.2026, admin tab Residents, card "Test-Login"): the resident side of the one
// test login (scripts/test_login.py) starts from scratch again. Only ever touches documents of that login's uid / slug.
// Left alone on purpose: everything paid with real money (paid pushes, push credits, vouchers and credit, show archive
// subscription), chat messages, uploads already handed to Mixcloud / SoundCloud, and rows already in the Google sheets.
import { db, st, fsM, stM } from "../portal/fb.js";

const SLUG = "isr-test";
export async function resetResident(acc) {
  // never a real resident, whatever is passed in: the login is read again and must be the marked test login
  const aref = fsM.doc(db, "access", acc.id), a = (await fsM.getDoc(aref)).data();
  if (!a || a.test !== true || a.slug !== SLUG) throw new Error("Das ist nicht der Test-Login.");
  const uid = acc.id, del = (c, id) => fsM.deleteDoc(fsM.doc(db, c, id));
  const own = async c => (await fsM.getDocs(fsM.query(fsM.collection(db, c), fsM.where("uid", "==", uid)))).docs.map(d => ({ id: d.id, ...d.data() }));
  const file = p => p ? stM.deleteObject(stM.ref(st, p)).catch(e => { if (e.code !== "storage/object-not-found") throw e; }) : null;
  const n = { slots: 0, uploads: 0 };

  // bookings (the calendar sync removes their events) and the month counts; the guest booking has its own button
  for (const x of await own("slots")) if (!x.guestKey) { await del("slots", x.id); await del("bookcount", `${uid}_${x.date.slice(0, 7)}`); n.slots++; }
  for (const c of ["shows", "promo", "publish", "tracks"]) for (const x of await own(c)) {
    if (c === "publish" && x.status !== "new") continue;
    for (const p of [x.path, x.coverPath, ...(x.files || []).map(f => f.path)]) await file(p);
    await del(c, x.id); n.uploads++;
  }
  for (const x of await own("pushes")) if (x.status === "new" && !x.order) await del("pushes", x.id);
  // prize wheel: a spin can be turned again, unless its prize was already used or claimed
  for (const x of await own("spins")) if (x.spun && x.status === "open" && !x.claim && !x.ship && !x.pushId && !x.notified && x.until?.toMillis() > Date.now())
    await fsM.updateDoc(fsM.doc(db, "spins", x.id), { spun: false, spunAt: fsM.deleteField() });
  // "Your page": text, links and photos
  for (const f of (await stM.listAll(stM.ref(st, "photos/" + uid))).items) await file(f.fullPath);
  await del("pages", SLUG); await del("photoPicks", SLUG);
  await del("deleteRequests", uid); await del("residentPhone", uid); await del("communityMembers", uid);
  // first visit again: language question, hints, 14 days of the preview
  await fsM.updateDoc(aref, { testReset: (a.testReset || 0) + 1, lang: fsM.deleteField(), previewStart: fsM.deleteField(), previewSeen: fsM.deleteField() });
  return n;
}
