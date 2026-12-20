// Air slots: one document per hour in slots/{YYYY-MM-DD_HH}, so a slot can only be booked once.
// Bookable hours per weekday live in config/slots: { hours: { "1": [12, 13, …], …, "0": […] }, tiers: { "<Patreon tier>": { hours } }, weeksAhead }.
// "hours" is the standard for residents without a tier (or a tier with nothing set).
// All times are Ibiza time (Europe/Madrid).
export const DEFAULT = { hours: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]])), weeksAhead: 26 };
export const pad = n => String(n).padStart(2, "0");
export const slotId = (date, hour) => `${date}_${pad(hour)}`;
export const hourLabel = h => `${pad(h)}:00 – ${pad((+h + 1) % 24)}:00`;
// current Ibiza date (YYYY-MM-DD) and hour
export function ibizaNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour };
}
export const addDays = (date, n) => { const d = new Date(date + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const weekday = date => new Date(date + "T12:00:00Z").getUTCDay(); // 0 = Sunday
export const mondayOf = date => addDays(date, -((weekday(date) + 6) % 7));
// Booking window for everyone (residents, guests, supporters): never in the current week. The earliest bookable day is
// Tuesday of next week, because Monday is kept for the guest-DJ slots and the radio programming (Dragan, 09.12.2026).
// Keep firestore.rules (bookableDate) in step.
export const firstBookable = () => addDays(mondayOf(ibizaNow().date), 8);
export const isPast = (date, hour) => { const n = ibizaNow(); return date < n.date || (date === n.date && +hour <= n.hour); };
// A "profile" (stored under config.tiers) is either a Patreon tier name or a booking profile the admin assigns
// to a resident (access/{uid}.profile, wins over the tier). Each has hours, max per month, min notice, weeks ahead.
export const tierNotice = (cfg, tier) => +((tier && (cfg?.tiers?.[tier] || BUILTIN[tier])?.notice) ?? cfg?.notice ?? 0) || 0;     // days
export const tierAhead = (cfg, tier) => +((tier && (cfg?.tiers?.[tier] || BUILTIN[tier])?.ahead) ?? cfg?.weeksAhead ?? 8) || 8;  // weeks
// the booking pages from Koalendar (1-hour slots, Ibiza time, break 00:00–01:00, 1 week notice, 3 months ahead)
const R = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const DAYS = (days, hours) => Object.fromEntries(days.map(d => [d, hours]));
export const KOALENDAR = {
  "resident-1weekday": { hours: DAYS([2, 3, 4], R(1, 23)), max: 1, notice: 7, ahead: 13 },
  "resident-2weekday": { hours: DAYS([2, 3, 4], R(1, 23)), max: 2, notice: 7, ahead: 13 },
  "resident-1weekend": { hours: DAYS([5, 6, 0], R(1, 23)), max: 1, notice: 7, ahead: 13 },
  "resident-we1": { hours: DAYS([0, 1, 2, 3, 4, 5, 6].filter(d => d !== 1), R(1, 22)), max: 1, notice: 7, ahead: 13 },
  "resident-we2": { hours: DAYS([0, 1, 2, 3, 4, 5, 6].filter(d => d !== 1), R(1, 22)), max: 2, notice: 7, ahead: 13 },
  "resident-SUTHP1": { hours: DAYS([2, 3, 4, 0], R(1, 22)), max: 1, notice: 7, ahead: 13 },
  "resident-SUTHP2": { hours: DAYS([2, 3, 4, 0], R(1, 22)), max: 2, notice: 7, ahead: 13 },
  "resident-WEEKEND": { hours: DAYS([2, 3, 4, 5, 6, 0], R(1, 22)), max: 1, notice: 7, ahead: 13 },
  "resident-MOTHP": { hours: DAYS([2, 3, 4], R(1, 22)), max: 1, notice: 7, ahead: 13 },
  "resident-MOTHB": { hours: DAYS([2, 3, 4], R(10, 17)), max: 1, notice: 7, ahead: 13 },
  "resident-noon": { hours: { 2: R(12, 15), ...DAYS([3, 4], R(1, 15)) }, max: 1, notice: 7, ahead: 13 },
  "resident-MonTue": { hours: DAYS([2], R(10, 11)), max: 1, notice: 7, ahead: 13 },
  "resident-RNig0": { hours: DAYS([3, 4, 5, 6, 0], R(1, 11)), max: 1, notice: 7, ahead: 13 },
  "resident-RNig1": { hours: DAYS([3, 4, 5, 6, 0], R(1, 11)), max: 1, notice: 7, ahead: 13 },
  "resident-RMid0": { hours: DAYS([2, 3, 4, 5, 6, 0], R(14, 16)), max: 1, notice: 7, ahead: 13 },
  "resident-R.1": { hours: DAYS([2, 3, 4, 5, 6, 0], R(1, 18)), max: 1, notice: 7, ahead: 13 },
  "resident-R.2": { hours: { 2: R(13, 23), ...DAYS([3, 4, 0], R(1, 23)) }, max: 1, notice: 7, ahead: 13 },
  "resident-R.3": { hours: { 2: R(13, 23), ...DAYS([3, 4, 5, 6, 0], [...R(1, 11), ...R(13, 23)]) }, max: 1, notice: 7, ahead: 13 },
  "resident-2weekend": { hours: DAYS([5, 6, 0], R(1, 23)), max: 2, notice: 7, ahead: 13 },
  "resident-4weekday": { hours: DAYS([2, 3, 4], R(1, 23)), max: 4, notice: 7, ahead: 13 },
  "resident-4weekend": { hours: DAYS([5, 6, 0], R(1, 23)), max: 4, notice: 7, ahead: 13 },
};
// Patreon tier title -> booking profile above, for residents without a profile set on the admin page. Without this a
// Patreon title has no entry in config/slots.tiers, so its residents could book the station-wide standard hours with no
// monthly limit (Yugothebishop, noon tier, booked Wed 22:00 on 11.12.2026). Titles not listed here stay on the standard.
const TIER_PROFILE = [
  [/12PM-3PM \(noon\)/i, "resident-noon"],
  [/^RISING STAR/i, "resident-4weekend"],
  [/^EMERGING TALENT/i, "resident-4weekday"],
  [/^2 weekend slots\/month Fr-Su/i, "resident-2weekend"],
  [/^1 weekend slot\/month Fr-Su|^1 slot per month Fr-Su/i, "resident-1weekend"],
  [/^2 slots\/month Mo-Th/i, "resident-2weekday"],
  [/^1 slot per month Mo-Th \(1MO-TH/i, "resident-1weekday"],
  [/\(SUTHP1\)/i, "resident-SUTHP1"],
  [/\(WE1\)/i, "resident-we1"],
  [/\(MOTHB1\)/i, "resident-MOTHB"],
];
// the residency tiers use the residency pages from Koalendar (RNig = BASIC night, RMid, R.1, R.2, R.3; Dragan 11.12.2026:
// Koalendar is the reference); R2 and R3.1 are "2 x Month", so they get 2 slots per month
export const BUILTIN = {
  ...KOALENDAR,  // so the Koalendar profiles work even before "Koalendar-Profile anlegen" was pressed on the admin page
  "tier-R2": { ...KOALENDAR["resident-R.2"], max: 2 },
  "tier-R3": { ...KOALENDAR["resident-R.3"], max: 2 },
  // "2xMonth-Residency Fr-Sun 7-10PM+LIVE (R4)": no Koalendar page, so the times of the tier name (shows start 19, 20, 21)
  "tier-R4": { hours: DAYS([5, 6, 0], R(19, 21)), max: 2, notice: 7, ahead: 13 },
};
TIER_PROFILE.push(
  [/\(BASIC\)/i, "resident-RNig0"],
  [/\(R1\.\d\)/i, "resident-R.1"],
  [/\(R2\)/i, "tier-R2"],
  [/Weekend Residency\s+R3/i, "tier-R3"],
  [/\(RMid1\.\d\)/i, "resident-RMid0"],
  [/\(R4\)/i, "tier-R4"],
);
const prof = (cfg, t) => (t && (cfg?.tiers?.[t] || BUILTIN[t])) || null;
// the profile whose hours/limits apply: the Patreon tier decides (its own entry in config/slots, else the matching
// Koalendar profile above). A profile on the access doc wins only when ISR chose it on the admin page (profileBy "admin")
// or when the tier has no profile. Profiles the calendar sync once copied from the Koalendar page a resident last booked
// with are ignored: they gave e.g. ReNoir (1 weekend slot) the 2-weekend page (15.12.2026).
export function planFor(cfg, profile, tier, byAdmin = false) {
  const m = tier && !cfg?.tiers?.[tier] && TIER_PROFILE.find(([re, p]) => re.test(tier) && prof(cfg, p));
  const own = tier && cfg?.tiers?.[tier] ? tier : m ? m[1] : "";
  if (profile && (byAdmin || !own)) return profile;
  return own || tier || "";
}
// the two highest tiers (RISING STAR, EMERGING TALENT) book 1 slot every week instead of 4 a month, so months with five
// weeks get five (Dragan 15.12.2026); also for residents ISR gives one of these profiles on the admin page (NYC OG DJ BONDS)
export const WEEKLY = new Set(["resident-4weekend", "resident-4weekday"]);
export const perWeek = tier => WEEKLY.has(tier) ? 1 : 0;
// max bookings per calendar month for a tier (0 = no limit)
export const tierMax = (cfg, tier) => +((tier && (cfg?.tiers?.[tier] || BUILTIN[tier])?.max) ?? cfg?.max ?? 0) || 0;
export const tierHours = (cfg, tier) => (tier && (cfg?.tiers?.[tier] || BUILTIN[tier])?.hours) || cfg?.hours || DEFAULT.hours;
// station-wide: never bookable, whatever the profile says (Monday all day, Tuesday 07:00–12:00)
export const CLOSED = { 1: Array.from({ length: 24 }, (_, i) => i), 2: [7, 8, 9, 10, 11] };
export const hoursFor = (cfg, date, tier) => (tierHours(cfg, tier)[weekday(date)] || []).map(Number).filter(h => !(CLOSED[weekday(date)] || []).includes(h)).sort((a, b) => a - b);

// Ibiza local slot start -> Date (UTC), handles summer/winter time
export function slotStart(date, hour) {
  const [y, m, d] = date.split("-").map(Number), guess = Date.UTC(y, m - 1, d, +hour);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(guess)).map(x => [x.type, x.value]));
  const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return new Date(guess - (shown - guess));
}
const stamp = dt => dt.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
// "Add to calendar": Google Calendar link and an .ics file (data URL) for Apple / Outlook
export function calendarLinks(date, hour, title = "Ibiza Stardust Radio · my show") {
  const s = slotStart(date, hour), e = new Date(s.getTime() + 3600e3);
  const details = "Your show on Ibiza Stardust Radio. Please upload it in Mission Control before the deadline: Sunday midnight (Ibiza time) the week before.";
  const google = "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent(title) +
    `&dates=${stamp(s)}/${stamp(e)}&details=` + encodeURIComponent(details) + "&location=" + encodeURIComponent("https://ibizastardustradio.com");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Ibiza Stardust Radio//Slots//EN", "BEGIN:VEVENT",
    `UID:${date}-${hour}@ibizastardustradio.com`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(s)}`, `DTEND:${stamp(e)}`,
    `SUMMARY:${title}`, `DESCRIPTION:${details}`, "BEGIN:VALARM", "TRIGGER:-P7D", "ACTION:DISPLAY", "DESCRIPTION:Upload your show", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  return { google, ics: "data:text/calendar;charset=utf-8," + encodeURIComponent(ics) };
}

// Guest DJs and supporters book in the portal with a personal link from their acceptance / supporter mail
// (guest/book.html). Same hours as their old Koalendar pages. Keep firestore.rules (guestHourOk) in step.
// Supporters (both tiers) can also book all of Wednesday, 01:00–24:00 (Dragan, 07.12.2026).
// Days: 0 = Sunday … 6 = Saturday; hours: start hour, Ibiza time; notice in days; ahead in weeks.
export const GUEST_KINDS = {
  guest: { label: "Guest slot", hours: DAYS([1, 2], R(7, 11)), notice: 7, ahead: 26, from: "2027-03-20" },  // blocked for 3 months from 20.12.2026 (Dragan; before: until 1 March 2027, 07.12.2026)
  "supporter-low": { label: "Supporters slot", hours: { ...DAYS([5, 6, 0], R(14, 18)), 3: R(1, 23) }, notice: 7, ahead: 12 },  // donation under 20 €
  "supporter-high": { label: "Supporter slot", hours: { ...DAYS([5, 6, 0], R(19, 23)), 3: R(1, 23) }, notice: 7, ahead: 12 }   // donation from 20 €: prime time
};
