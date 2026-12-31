// Booking limits for the server (Firestore rules), computed with the same code Mission Control uses (portal/slots.js),
// so the browser and the server can never disagree. Called by scripts/booking_rules.py: JSON in on stdin, JSON out.
// In:  { today, access: {uid: {tier, profile, profileBy, role, disabled}}, cfg, spins: [...], booked: {uid: ["YYYY-MM-DD", …]} }
// Out: { rules: {uid: {hours: {"1": ["01", …], … "7": […]}, max: {"YYYY-MM": n}}}, counts: {"uid_YYYY-MM": n} }
// hours are keyed by Firestore's dayOfWeek (1 = Monday … 7 = Sunday), as zero-padded strings like the slot ids.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
const here = path.dirname(fileURLToPath(import.meta.url));
// portal/ has no package.json saying "module", so load slots.js as an ES module from its source
const S = await import("data:text/javascript;charset=utf-8," + encodeURIComponent(fs.readFileSync(path.join(here, "../portal/slots.js"), "utf8")));
const IN = JSON.parse(fs.readFileSync(0, "utf8"));
const cfg = { ...S.DEFAULT, ...(IN.cfg || {}) };
const months = [];  // this month and the next 6 (booking runs at most ~3 months ahead)
for (let d = IN.today.slice(0, 7) + "-15", i = 0; i < 7; i++, d = S.addDays(d, 30)) months.push(d.slice(0, 7));
const uniq = [...new Set(months)];
// prize-wheel extra slots (Dragan 18.12.2026: a credit that never expires), same count as resident/app.js wheelCredit:
// bookings above the tier's limit in any month since the first win use them up, the rest can go on top of any month
const wins = {};  // uid -> first month each extra slot can be used for
const NEXT_MONTH_FROM = "2026-12-19T07:00:00Z";  // won from then on: usable from the month after the win (Dragan 19.12.2026)
const nextMonth = m => { const [y, n] = m.split("-").map(Number); return n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, "0")}`; };
for (const x of IN.spins || []) {
  if (x.test || !x.spun || x.prize !== "slot") continue;
  const at = String(x.spunAt || "");
  (wins[x.uid] ||= []).push(at >= NEXT_MONTH_FROM ? nextMonth(at.slice(0, 7)) : (x.bonusMonth || at.slice(0, 7) || IN.today.slice(0, 7)));
}
// one extra slot for a guest who became a resident before booking their guest slot (scripts/guest_reminders.py)
for (const [uid, a] of Object.entries(IN.access || {})) if (a.guestSlotFrom) (wins[uid] ||= []).push(a.guestSlotFrom);
function credit(uid, plan) {
  const pool = [...(wins[uid] || [])].sort(), used = {};
  if (pool.length) {
    const w = S.perWeek(plan), base = S.tierMax(cfg, plan), by = {};
    for (const d of IN.booked?.[uid] || []) { const m = d.slice(0, 7); if (m >= pool[0]) (by[m] ||= []).push(d); }
    for (const m of Object.keys(by).sort()) {
      const ds = by[m]; let over = 0;
      if (w) { const wk = {}; ds.forEach(d => { wk[S.mondayOf(d)] = (wk[S.mondayOf(d)] || 0) + 1; }); over = Object.values(wk).reduce((a, n) => a + Math.max(0, n - w), 0); }
      else if (base) over = Math.max(0, ds.length - base);
      for (; over > 0; over--) { const k = pool.findIndex(a => a <= m); if (k < 0) break; pool.splice(k, 1); used[m] = (used[m] || 0) + 1; }
    }
  }
  return { used, freeFor: m => pool.filter(a => a <= m).length };
}
// weekly tiers book one slot per Monday–Sunday week: a month holds as many as weeks starting in it or before it
const weeksIn = m => { const s = new Set(); for (let d = m + "-01"; d.startsWith(m); d = S.addDays(d, 1)) s.add(S.mondayOf(d)); return s.size; };
const rules = {}, counts = {};
for (const [uid, a] of Object.entries(IN.access || {})) {
  if (a.role === "guest") continue;
  const plan = S.planFor(cfg, a.profile, a.tier, a.profileBy === "admin");
  const hours = {};
  for (let dow = 1; dow <= 7; dow++) {
    const date = S.addDays("2024-01-01", dow - 1);  // 1 Jan 2024 was a Monday
    hours[dow] = S.hoursFor(cfg, date, plan).map(S.pad);
  }
  const max = {}, cr = credit(uid, plan);
  for (const m of uniq) {
    const base = S.perWeek(plan) ? weeksIn(m) : S.tierMax(cfg, plan);
    max[m] = base ? base + (cr.used[m] || 0) + cr.freeFor(m) : 99;  // 99 = no limit (logins without tier or profile, e.g. ISR's own)
  }
  rules[uid] = { hours, max };
  for (const m of uniq) counts[`${uid}_${m}`] = (IN.booked?.[uid] || []).filter(d => d.startsWith(m)).length;
}
process.stdout.write(JSON.stringify({ rules, counts }));
