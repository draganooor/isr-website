import fs from "fs";
const S = await import("../portal/slots.js");
const { cfg, acc, slots, cal } = JSON.parse(fs.readFileSync("/tmp/audit.json", "utf8"));
const months = ["2026-12", "2027-01", "2027-02", "2027-03"], per = {}, over = [];
for (const [uid, a] of Object.entries(acc)) {
  if (a.disabled) continue;
  const old = S.planFor(cfg, a.profile, a.tier, true), now = S.planFor(cfg, a.profile, a.tier, a.profileBy === "admin");
  const pw = S.perWeek(now), mx = pw ? 0 : S.tierMax(cfg, now), seen = new Set();
  [...slots.filter(x => x.uid === uid && !x.blocked), ...(cal[uid] || [])].forEach(x => seen.add(`${x.date}_${String(x.hour).padStart(2, "0")}`));
  const cnt = months.map(m => [...seen].filter(k => k.startsWith(m)).length);
  const wk = {}; [...seen].forEach(k => { const w = S.mondayOf(k.slice(0, 10)); wk[w] = (wk[w] || 0) + 1; });
  const wkOver = pw ? Object.entries(wk).filter(([w, n]) => n > pw).map(([w, n]) => `Woche ${w}: ${n}`) : [];
  const row = `${a.name}${pw ? " [1/Woche]" : ""} | ${a.tier} | ${now} max ${mx} (vorher ${old} max ${S.tierMax(cfg, old)}) | Dez/Jan/Feb/Mär ${cnt.join("/")}`;
  (per[a.tier || "-"] ||= []).push(row);
  if ((mx && cnt.some(c => c > mx)) || wkOver.length) over.push(row + " " + wkOver.join(", "));
}
for (const [t, l] of Object.entries(per).sort()) { console.log(`\n== ${t} (${l.length})`); l.filter(r => /RISING|EMERGING|BONDS/.test(r) || l.indexOf(r) < 1).forEach(r => console.log("  " + r)); }
console.log("\n== UEBER DEM LIMIT:"); over.forEach(r => console.log("  " + r));
