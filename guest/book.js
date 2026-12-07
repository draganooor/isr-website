// Booking page for accepted guest DJs and supporters (link with a personal key from the acceptance / supporter mail).
// Shows the free hours of their kind (portal/slots.js GUEST_KINDS), minus everything already in the station calendar
// (config/taken, written by the calendar sync). Booking = one slots/{date_HH} document plus guestBook/{key} marked
// as booked, in one batch; firestore.rules checks the key, the hours and that the hour is still free.
// The calendar sync then puts the show into the station calendar and the guest's air date on the admin page.
import { auth, db, authM, fsM, $, esc, setMsg, niceError } from "../portal/fb.js?v=4";
import { GUEST_KINDS, pad, slotId, hourLabel, ibizaNow, addDays, weekday } from "../portal/slots.js?v=2";

const key = new URLSearchParams(location.search).get("k") || "";
const msg = $("#bMsg");
const dayLabel = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
// the listener's own clock time for an Ibiza hour, to help guests abroad
function localTime(date, hour) {
  const guess = new Date(`${date}T${pad(hour)}:00:00Z`);
  const ibz = +new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", hourCycle: "h23" }).format(guess);
  const real = new Date(guess.getTime() - ((ibz - hour + 24) % 24) * 3600e3);
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (here === "Europe/Madrid") return "";
  return real.toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" }) + " your time";
}

let BOOK = null, TAKEN = new Set();

function draw() {
  const k = GUEST_KINDS[BOOK.kind] || GUEST_KINDS.guest;
  const now = ibizaNow(), out = [];
  for (let i = k.notice; i < k.ahead * 7; i++) {
    const date = addDays(now.date, i), hours = (k.hours[weekday(date)] || []).filter(h => !TAKEN.has(slotId(date, h)));
    if (hours.length) out.push(`<div class="bday"><h3>${esc(dayLabel(date))}</h3><div class="actions">${hours.map(h =>
      `<button class="btn ghost" data-slot="${esc(slotId(date, h))}" title="${esc(localTime(date, h))}">${esc(hourLabel(h))}</button>`).join("")}</div></div>`);
  }
  $("#bDays").innerHTML = out.join("") || '<p class="mute">Sorry, there are no free hours at the moment. Please reply to our email and we will find a slot for you.</p>';
}

function done(slot) {
  const [date, hour] = slot.split("_");
  const lt = localTime(date, +hour);
  $("#bWhen").innerHTML = `<b>${esc(dayLabel(date))}, ${esc(hourLabel(hour))}</b> (Ibiza time)${lt ? `<br><span class="mute small">${esc(lt)}</span>` : ""}`;
  $("#bPick").classList.add("hidden"); $("#bDone").classList.remove("hidden"); setMsg(msg, "");
}

async function start() {
  if (!/^[\w-]{20,}$/.test(key)) return setMsg(msg, "This booking link is not complete. Please use the button in our email.", "err");
  await authM.signInAnonymously(auth);
  const d = await fsM.getDoc(fsM.doc(db, "guestBook", key));
  if (!d.exists()) return setMsg(msg, "This booking link is not valid (any more). Please reply to our email.", "err");
  BOOK = d.data();
  const sup = BOOK.kind !== "guest";
  $("#bKind").textContent = sup ? "Supporters" : "Guest DJs";
  $("#bTitle").textContent = (sup ? "Book your Supporter slot, " : "Book your guest slot, ") + BOOK.name;
  if (BOOK.status === "booked") return done(BOOK.slot);
  $("#bDays").innerHTML = '<p class="mute">Loading free hours…</p>';
  $("#bPick").classList.remove("hidden");
  const show = t => { TAKEN = new Set(t && t.exists() ? t.data().hours || [] : []); try { draw(); } catch (err) { setMsg(msg, niceError(err), "err"); } };
  // a one-off read first (the live listener alone stayed silent on some iPhones), then live updates
  try { show(await fsM.getDoc(fsM.doc(db, "config", "taken"))); } catch { show(null); }
  fsM.onSnapshot(fsM.doc(db, "config", "taken"), show, () => {});
  setMsg(msg, sup ? `Thank you for your support! Pick the hour for "${BOOK.title || "your show"}".` : `Congratulations! Pick the hour for "${BOOK.title || "your mix"}".`);
}

document.addEventListener("click", async e => {
  const b = e.target.closest("[data-slot]"); if (!b) return;
  const slot = b.dataset.slot, [date, hour] = slot.split("_");
  if (!confirm(`Book ${dayLabel(date)}, ${hourLabel(hour)} (Ibiza time)? You can book only once.`)) return;
  for (const x of document.querySelectorAll("[data-slot]")) x.disabled = true;
  try {
    // one batch: if the hour is already taken, writing it counts as a change and the rules refuse the whole batch
    const batch = fsM.writeBatch(db);
    batch.set(fsM.doc(db, "slots", slot), { date, hour, name: BOOK.name, guestKey: key, kind: BOOK.kind, t: fsM.serverTimestamp() });
    batch.update(fsM.doc(db, "guestBook", key), { status: "booked", slot, bookedAt: fsM.serverTimestamp() });
    await batch.commit();
    done(slot);
  } catch (err) {
    for (const x of document.querySelectorAll("[data-slot]")) x.disabled = false;
    if (err.message === "taken" || err.code === "permission-denied") { TAKEN.add(slot); draw(); setMsg(msg, "Sorry, this hour was just taken. Please pick another one.", "err"); }
    else setMsg(msg, niceError(err), "err");
  }
});

start().catch(err => setMsg(msg, niceError(err), "err"));
