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
// prize-wheel extra slots, same as resident/wheel.js: the month it was won, or the next one if no bookable day was left
const bonus = {};
for (const x of IN.spins || []) {
  if (x.test || !x.spun || x.prize !== "slot" || !x.bonusMonth) continue;
  const d = (x.spunAt || "").slice(0, 10) || x.bonusMonth + "-01", fb = S.addDays(S.mondayOf(d), 8).slice(0, 7);
  const m = fb > x.bonusMonth ? fb : x.bonusMonth; (bonus[x.uid] ||= {})[m] = (bonus[x.uid][m] || 0) + 1;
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
  const max = {};
  for (const m of uniq) {
    const base = S.perWeek(plan) ? weeksIn(m) : S.tierMax(cfg, plan);
    max[m] = base ? base + (bonus[uid]?.[m] || 0) : 99;  // 99 = no limit (logins without tier or profile, e.g. ISR's own)
  }
  rules[uid] = { hours, max };
  for (const m of uniq) counts[`${uid}_${m}`] = (IN.booked?.[uid] || []).filter(d => d.startsWith(m)).length;
}
process.stdout.write(JSON.stringify({ rules, counts }));
