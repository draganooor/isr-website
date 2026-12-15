import fs from "fs";
const S = await import("../portal/slots.js");
const { cfg, acc, slots, cal } = JSON.parse(fs.readFileSync("/tmp/audit.json", "utf8"));
const months = ["2026-12", "2027-01", "2027-02", "2027-03"], per = {}, over = [];
for (const [uid, a] of Object.entries(acc)) {
  if (a.disabled) continue;
  const old = S.planFor(cfg, a.profile, a.tier, true), now = S.planFor(cfg, a.profile, a.tier, a.profileBy === "admin");
  const mx = S.tierMax(cfg, now), seen = new Set();
  [...slots.filter(x => x.uid === uid && !x.blocked), ...(cal[uid] || [])].forEach(x => seen.add(`${x.date}_${String(x.hour).padStart(2, "0")}`));
  const cnt = months.map(m => [...seen].filter(k => k.startsWith(m)).length);
  const row = `${a.name} | ${a.tier} | ${now} max ${mx} (vorher ${old} max ${S.tierMax(cfg, old)}) | Dez/Jan/Feb/Mär ${cnt.join("/")}`;
  (per[a.tier || "-"] ||= []).push(row);
  if (mx && cnt.some(c => c > mx)) over.push(row);
}
for (const [t, l] of Object.entries(per).sort()) { console.log(`\n== ${t} (${l.length})`); l.slice(0, 3).forEach(r => console.log("  " + r)); }
console.log("\n== UEBER DEM LIMIT:"); over.forEach(r => console.log("  " + r));
