// Booking of accepted guest DJs and supporters, used by the booking page (guest/book.html, link from the mail) and by
// the guest version of Mission Control (resident/guest.js). mountBooking(els, key, opts): els = {root, msg, pick, days, done,
// when, title?, kind?} (elements), key = guestBook key, opts = {anon: sign in anonymously first, onLoad(book), onBooked(slot, book),
// beforeBook(slot, when) → Promise<bool> instead of the browser's confirm(), beforeDone(slot) → awaited once the slot is
// booked, before the confirmation shows}.
// Original note: booking page for accepted guest DJs and supporters (link with a personal key from the acceptance / supporter mail).
// Shows the free hours of their kind (portal/slots.js GUEST_KINDS), minus everything already in the station calendar
// (config/taken, written by the calendar sync). Booking = one slots/{date_HH} document plus guestBook/{key} marked
// as booked, in one batch; firestore.rules checks the key, the hours and that the hour is still free.
// The calendar sync then puts the show into the station calendar and the guest's air date on the admin page.
// fb.js without a version: Mission Control loads it like that, and a second copy would start Firebase twice
import { auth, db, authM, fsM, esc, setMsg, niceError } from "../portal/fb.js";
import { GUEST_KINDS, pad, slotId, hourLabel, ibizaNow, addDays, weekday, firstBookable } from "../portal/slots.js?v=9";
import { t, LANG, LOC } from "./i18n.js?v=9";

const say = (el, text, kind) => setMsg(el, t(text), kind);
const nice = err => { const s = niceError(err), w = "Something went wrong:"; return s.startsWith(w) ? t(w) + s.slice(w.length) : t(s); };

const dayLabel = d => new Date(d + "T12:00:00Z").toLocaleDateString(LOC, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
// the listener's own clock time for an Ibiza hour, to help guests abroad
function localTime(date, hour) {
  const guess = new Date(`${date}T${pad(hour)}:00:00Z`);
  const ibz = +new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", hourCycle: "h23" }).format(guess);
  const real = new Date(guess.getTime() - ((ibz - hour + 24) % 24) * 3600e3);
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (here === "Europe/Madrid" || real.getHours() === +hour) return "";  // same clock as Ibiza: no hint
  return t("{time} your time", { time: real.toLocaleString(LOC, { weekday: "short", hour: "2-digit", minute: "2-digit" }) });
}

// weekday heads of the month calendar, Monday first, in the visitor's language
const DOW = LANG === "en" ? ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
  : [1, 2, 3, 4, 5, 6, 7].map(d => { const s = new Date(Date.UTC(2024, 0, d, 12)).toLocaleDateString(LOC, { timeZone: "UTC", weekday: "short" }).replace(/\./g, ""); return s.charAt(0).toUpperCase() + s.slice(1, 3); });

let BOOK = null, E = {}, OPT = {}, key = "", msg = null, TAKEN = new Set(), MONTH = null, SEL = null;

// month calendar (like the old Koalendar page): days with free hours highlighted, tap a day for its hours
const monthEnd = m => addDays(addDays(m + "-01", 31).slice(0, 7) + "-01", -1);
const kind = () => GUEST_KINDS[BOOK.kind] || GUEST_KINDS.guest;
// never in the current week: at the earliest Tuesday of next week (portal/slots.js firstBookable)
const firstDay = () => { const d = [addDays(ibizaNow().date, kind().notice), firstBookable(), kind().from || ""].sort().pop(); return d; };
const lastDay = () => addDays(ibizaNow().date, kind().ahead * 7 - 1);
const freeHours = date => date < firstDay() || date > lastDay() ? [] : (kind().hours[weekday(date)] || []).filter(h => !TAKEN.has(slotId(date, h)));

function draw() {
  if (!MONTH) {  // start in the first month that has a free hour
    MONTH = firstDay().slice(0, 7);
    for (let d = firstDay(); d <= lastDay(); d = addDays(d, 1)) if (freeHours(d).length) { MONTH = d.slice(0, 7); break; }
  }
  const from = MONTH + "-01", to = monthEnd(MONTH), lead = (weekday(from) + 6) % 7;
  let cal = DOW.map(d => `<div class="dow">${d}</div>`).join("") + "<div></div>".repeat(lead);
  let any = false;
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const open = freeHours(date).length > 0; any = any || open;
    cal += `<button type="button" class="d${open ? " open" : ""}${date === SEL ? " sel" : ""}" ${open ? `data-day="${date}"` : "disabled"} aria-label="${esc(dayLabel(date))}${open ? "" : esc(t(", not bookable"))}">${+date.slice(8)}</button>`;
  }
  const month = new Date(from + "T12:00:00Z").toLocaleDateString(LOC, { timeZone: "UTC", month: "long", year: "numeric" });
  const prevOk = MONTH > firstDay().slice(0, 7), nextOk = to < lastDay();
  let times;
  if (SEL && SEL.slice(0, 7) === MONTH && freeHours(SEL).length) {
    times = `<div class="day"><h3>${esc(dayLabel(SEL))}</h3><div class="slotpick">${freeHours(SEL).map(h => {
      const lt = localTime(SEL, h);
      return `<button type="button" class="slot" data-slot="${esc(slotId(SEL, h))}">${esc(hourLabel(h))}${lt ? `<br><span class="mute small">${esc(lt)}</span>` : ""}</button>`; }).join("")}</div></div>`;
  } else times = `<p class="mute small">${t(any ? "Pick one of the highlighted days." : nextOk ? "No free days this month. Try the next month." : "Sorry, there are no free hours at the moment. Please reply to our email and we will find a slot for you.")}</p>`;
  E.days.innerHTML = `<div class="weeknav"><button type="button" class="btn ghost" data-month="-1" aria-label="${esc(t("Previous month"))}" ${prevOk ? "" : "disabled"}>‹</button><b>${esc(month)}</b><button type="button" class="btn ghost" data-month="1" aria-label="${esc(t("Next month"))}" ${nextOk ? "" : "disabled"}>›</button></div>
    <div class="cal" role="grid">${cal}</div><div>${times}</div>`;
}

function onNav(e) {
  const m = e.target.closest("[data-month]"), d = e.target.closest("[data-day]");
  if (m) { MONTH = +m.dataset.month < 0 ? addDays(MONTH + "-01", -1).slice(0, 7) : addDays(monthEnd(MONTH), 1).slice(0, 7); SEL = null; draw(); }
  else if (d) { SEL = d.dataset.day; draw(); }
}

function done(slot) {
  const [date, hour] = slot.split("_");
  const lt = localTime(date, +hour);
  E.when.innerHTML = `<b>${esc(dayLabel(date))}, ${esc(hourLabel(hour))}</b> (${esc(t("Ibiza time"))})${lt ? `<br><span class="mute small">${esc(lt)}</span>` : ""}`;
  E.pick.classList.add("hidden"); E.done.classList.remove("hidden"); setMsg(msg, "");
}

async function start() {
  if (!/^[\w-]{20,}$/.test(key)) return say(msg, "This booking link is not complete. Please use the button in our email.", "err");
  if (OPT.anon) await authM.signInAnonymously(auth);
  const d = await fsM.getDoc(fsM.doc(db, "guestBook", key));
  if (!d.exists()) return say(msg, "This booking link is not valid (any more). Please reply to our email.", "err");
  BOOK = d.data();
  const sup = BOOK.kind !== "guest";
  if (E.kind) E.kind.textContent = t(sup ? "Supporters" : "Guest DJs");
  if (E.title) E.title.textContent = t(sup ? "Book your Supporter slot, {name}" : "Book your guest slot, {name}", { name: BOOK.name });
  OPT.onLoad?.(BOOK);
  if (BOOK.status === "booked") return done(BOOK.slot);
  if (BOOK.status === "expired") return say(msg, "This booking link is not valid (any more). Please reply to our email.", "err"); // 3 mails, no booking (scripts/guest_reminders.py)
  E.days.innerHTML = `<p class="mute">${esc(t("Loading free hours…"))}</p>`;
  E.pick.classList.remove("hidden");
  const show = x => { TAKEN = new Set(x && x.exists() ? x.data().hours || [] : []); try { draw(); } catch (err) { setMsg(msg, nice(err), "err"); } };
  // a one-off read first (the live listener alone stayed silent on some iPhones), then live updates
  try { show(await fsM.getDoc(fsM.doc(db, "config", "taken"))); } catch { show(null); }
  fsM.onSnapshot(fsM.doc(db, "config", "taken"), show, () => {});
  setMsg(msg, sup ? t("Thank you for your support! Pick the hour for \"{title}\". If you have already booked a guest slot, your new Supporter slot replaces it.", { title: BOOK.title || t("your show") }) : t("Congratulations! Pick the hour for \"{title}\".", { title: BOOK.title || t("your mix") }));
}

async function onSlot(e) {
  const b = e.target.closest("[data-slot]"); if (!b) return;
  const slot = b.dataset.slot, [date, hour] = slot.split("_");
  const when = `${dayLabel(date)}, ${hourLabel(hour)}`;
  if (!(OPT.beforeBook ? await OPT.beforeBook(slot, when) : confirm(t("Book {when} (Ibiza time)? You can book only once.", { when })))) return;
  for (const x of E.root.querySelectorAll("[data-slot]")) x.disabled = true;
  try {
    // one batch: if the hour is already taken, writing it counts as a change and the rules refuse the whole batch
    const batch = fsM.writeBatch(db);
    batch.set(fsM.doc(db, "slots", slot), { date, hour, name: BOOK.name, guestKey: key, kind: BOOK.kind, t: fsM.serverTimestamp() });
    batch.update(fsM.doc(db, "guestBook", key), { status: "booked", slot, bookedAt: fsM.serverTimestamp() });
    await batch.commit();
    await OPT.beforeDone?.(slot);
    done(slot); window.plausible?.("Guest booking"); OPT.onBooked?.(slot, BOOK);
  } catch (err) {
    for (const x of E.root.querySelectorAll("[data-slot]")) x.disabled = false;
    if (err.message === "taken" || err.code === "permission-denied") { TAKEN.add(slot); draw(); say(msg, "Sorry, this hour was just taken. Please pick another one.", "err"); }
    else setMsg(msg, nice(err), "err");
  }
}


const BOUND = new WeakSet();
export function mountBooking(els, k, opts = {}) {
  E = els; key = k || ""; OPT = opts; msg = els.msg; BOOK = null; MONTH = null; SEL = null;
  if (!BOUND.has(els.root)) { BOUND.add(els.root); els.root.addEventListener("click", onNav); els.root.addEventListener("click", onSlot); }
  return start().catch(err => setMsg(msg, nice(err), "err"));
}
