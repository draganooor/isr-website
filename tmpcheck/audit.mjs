import fs from "fs";
import { planFor, tierMax, perWeek, mondayOf, addDays, hoursFor, weekday } from "../portal/slots.js";
const D = JSON.parse(fs.readFileSync("/tmp/dump.json"));
const cfg = D.cfg && Object.keys(D.cfg).length ? D.cfg : {};
const bonus = {};
for (const x of D.spins) if (!x.test && x.spun && x.prize === "slot" && x.bonusMonth) {
  const d = (x.spunAt || "").slice(0, 10) || x.bonusMonth + "-01", fb = addDays(mondayOf(d), 8).slice(0, 7);
  const m = fb > x.bonusMonth ? fb : x.bonusMonth; (bonus[x.uid] ||= {})[m] = ((bonus[x.uid] ||= {})[m] || 0) + 1;
}
const per = {};
for (const [id, s] of Object.entries(D.slots)) {
  if (!s.uid || s.guestKey || s.kind) continue;
  (per[s.uid] ||= new Map()).set(`${s.date}_${String(s.hour).padStart(2,"0")}`, { date: s.date, hour: +s.hour, src: "MC" });
}
for (const [uid, items] of Object.entries(D.calbook)) for (const x of items) {
  const id = `${x.date}_${String(x.hour).padStart(2,"0")}`;
  if (!(per[uid] ||= new Map()).has(id)) per[uid].set(id, { date: x.date, hour: +x.hour, src: x.fixed === true || x.fixed === "True" ? "fixed" : "Koalendar" });
}
let n = 0;
for (const [uid, m] of Object.entries(per)) {
  const a = D.access[uid] || {}; const plan = planFor(cfg, a.profile, a.tier, a.profileBy === "admin");
  const max = tierMax(cfg, plan), pw = perWeek(plan), list = [...m.values()].sort((x, y) => x.date < y.date ? -1 : 1);
  const issues = [];
  const groups = {};
  for (const x of list) (groups[pw ? "W" + mondayOf(x.date) : x.date.slice(0, 7)] ||= []).push(x);
  for (const [g, xs] of Object.entries(groups)) {
    const lim = pw ? pw + (bonus[uid]?.[g.slice(1, 8)] || 0) : max + (bonus[uid]?.[g] || 0);
    if ((pw || max) && xs.length > lim) issues.push(`${g}: ${xs.length} gebucht, erlaubt ${lim} -> ${xs.map(x => `${x.date} ${x.hour}h (${x.src})`).join(", ")}`);
  }
  for (const x of list) if (x.src === "MC" && !hoursFor(cfg, x.date, plan).includes(x.hour)) issues.push(`Zeit außerhalb der Stufe: ${x.date} ${x.hour}h (MC)`);
  if (!max && !pw) issues.push(`KEIN LIMIT (Stufe '${a.tier || ""}', Profil '${plan}')`);
  if (issues.length) { n++; console.log(`RES ${a.name || "?"} [${a.slug || uid.slice(0,6)}] Stufe='${a.tier || ""}' Profil=${plan} max=${pw ? "1/Woche" : max}\n   - ` + issues.join("\n   - ")); }
}
console.log("residents with bookings:", Object.keys(per).length, "with issues:", n);
const su = Object.entries(D.access).find(([u, a]) => a.slug === "st-rm")?.[0];
console.log("STRM SPINS", JSON.stringify(D.spins.filter(x => x.uid === su).map(({ uid, ...x }) => x)));
console.log("CFG keys", Object.keys(cfg), "cfg.max", cfg.max, "tiers in cfg", Object.keys(cfg.tiers || {}).length);
for (const [id, s] of Object.entries(D.slots)) if (s.slug === "ibra-p") console.log("IBRA SLOT", id, s.t);
let nolim = 0;
for (const [u, a] of Object.entries(D.access)) { if (a.role === "guest" || a.disabled === true) continue; const p = planFor(cfg, a.profile, a.tier, a.profileBy === "admin"); if (!tierMax(cfg, p) && !perWeek(p)) { nolim++; console.log("NOLIMIT", a.slug, "tier=", a.tier, "profile=", a.profile); } }
console.log("logins without limit:", nolim);
