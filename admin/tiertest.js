// Test view for ISR (Dragan 17.12.2026: "alle Kalender pro Tier testen"): shows the booking calendar exactly as a
// resident of a Patreon tier sees it in Mission Control (same code: portal/slots.js planFor, hoursFor, tierMax, perWeek,
// firstBookable, notice, weeks ahead), without booking anything, plus a table of every tier to tick off.
// Other residents' bookings are not shown here (a real resident sees those hours as taken).
import { db, fsM, $, esc } from "../portal/fb.js";
import { DEFAULT, pad, ibizaNow, addDays, mondayOf, firstBookable, weekday, isPast, hoursFor, tierMax, tierNotice, tierAhead, planFor, perWeek } from "../portal/slots.js?v=8";

const DN = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"], ORDER = [1, 2, 3, 4, 5, 6, 0];
let CFG = DEFAULT, TITLES = [], COUNT = {}, MONTH = ibizaNow().date.slice(0, 7), SEL = null;
const monthEnd = m => addDays(addDays(m + "-01", 31).slice(0, 7) + "-01", -1);
const ranges = hs => { const out = []; for (const h of hs) { const l = out[out.length - 1]; if (l && h === l[1] + 1) l[1] = h; else out.push([h, h]); }
  return out.map(([a, b]) => a === b ? `${pad(a)}:00` : `${pad(a)}:00–${pad(b)}:00`).join(", "); };
// days and start hours of a profile, grouped by equal hours: "Fr, Sa, So: 01:00–23:00"
function soll(plan) {
  const groups = [];
  for (const d of ORDER) {
    const date = addDays("2024-01-01", (d + 6) % 7), hs = hoursFor(CFG, date, plan);  // 1 Jan 2024 was a Monday
    if (!hs.length) continue;
    const key = hs.join(","), g = groups.find(x => x.key === key);
    if (g) g.days.push(DN[d]); else groups.push({ key, days: [DN[d]], hs });
  }
  return groups.map(g => `${g.days.join(", ")}: ${ranges(g.hs)}`).join(" · ") || "keine";
}
const limitText = plan => perWeek(plan) ? "1 pro Woche (Mo–So)" : tierMax(CFG, plan) ? `${tierMax(CFG, plan)} pro Monat` : "OHNE LIMIT";

function drawTable() {
  const done = JSON.parse(localStorage.getItem("isrTierOk") || "{}");
  $("#ttTable").innerHTML = `<tr><th>OK</th><th>Patreon-Stufe</th><th>Profil</th><th>Tage und Startzeiten (Ibiza)</th><th>Slots</th><th>Vorlauf</th></tr>` +
    TITLES.map(t => { const p = planFor(CFG, "", t);
      return `<tr><td><input type="checkbox" data-ttok="${esc(t)}"${done[t] ? " checked" : ""}></td><td><button type="button" class="linkbtn" data-ttpick="${esc(t)}">${esc(t)}</button><br><span class="mute small">${COUNT[t] || 0} Residents</span></td>
        <td class="small">${esc(p || "Standard")}</td><td class="small">${esc(soll(p))}</td><td class="small">${esc(limitText(p))}</td>
        <td class="small">${tierNotice(CFG, p)} Tage vorher bis ${tierAhead(CFG, p)} Wochen</td></tr>`; }).join("");
}
function drawCal() {
  const tier = $("#ttTier").value, plan = planFor(CFG, "", tier), booked = +$("#ttBooked").value || 0, bonus = $("#ttBonus").checked ? 1 : 0;
  const fixed = $("#ttFixed").checked, pw = perWeek(plan), max = tierMax(CFG, plan);
  const cur = ibizaNow().date.slice(0, 7), maxM = m => pw ? 0 : (max ? max + (m === cur ? bonus : 0) : 0);
  const usedM = m => m === cur ? booked : 0;
  const full = date => { const m = date.slice(0, 7); return pw ? (m === cur && booked >= 1 && mondayOf(date) === mondayOf(ibizaNow().date)) : (!!maxM(m) && usedM(m) >= maxM(m)); };
  const n = ibizaNow(), notice = tierNotice(CFG, plan), last = addDays(n.date, 7 * tierAhead(CFG, plan));
  const tooSoon = (date, h) => `${date}_${pad(h)}` <= `${addDays(n.date, notice)}_${pad(n.hour)}`;
  const dayHours = date => date > last || date < firstBookable() || isPast(date, 23) ? [] : hoursFor(CFG, date, plan).filter(h => !tooSoon(date, h));
  const open = date => !full(date) && dayHours(date).length > 0;
  $("#ttInfo").innerHTML = `<b>Profil:</b> ${esc(plan || "Standard")} · <b>Soll:</b> ${esc(soll(plan))} · <b>Limit:</b> ${esc(limitText(plan))}` +
    `<br><span class="mute small">So sieht der Resident es (oben im Kalender): ` + esc((pw ? `You can book 1 slot per week (${booked} booked this week). ` : "") +
    (maxM(cur) ? `You can book ${maxM(cur)} slot${maxM(cur) > 1 ? "s" : ""} this month (${booked} booked). ` : "") + (bonus ? "Prize wheel: 1 extra slot in this month 🎡. " : "") +
    "Slots can be booked from Tuesday of next week on (Mondays are reserved).") + "</span>";
  $("#ttCalWrap").hidden = fixed;
  $("#ttFixedNote").hidden = !fixed;
  if (fixed) return;
  const from = MONTH + "-01", to = monthEnd(MONTH), lead = (weekday(from) + 6) % 7;
  $("#ttMonth").textContent = new Date(from + "T12:00:00Z").toLocaleDateString("de-DE", { timeZone: "UTC", month: "long", year: "numeric" });
  let html = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map(d => `<div class="dow">${d}</div>`).join("") + "<div></div>".repeat(lead);
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const o = open(date);
    html += `<button type="button" class="d${o ? " open" : ""}${date === SEL ? " sel" : ""}" ${o ? `data-ttday="${date}"` : "disabled"}>${+date.slice(8)}</button>`;
  }
  $("#ttCal").innerHTML = html;
  const anyOpen = $("#ttCal").querySelector(".d.open");
  $("#ttTimes").innerHTML = SEL && open(SEL) ? `<div class="day"><h3>${esc(new Date(SEL + "T12:00:00Z").toLocaleDateString("de-DE", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }))}</h3>
      <div class="slotpick">${dayHours(SEL).map(h => `<span class="slot">${pad(h)}:00</span>`).join("")}</div></div>`
    : `<p class="mute small">${anyOpen ? "Tag antippen, um die Uhrzeiten zu sehen." : full(from) ? "All your slots for this month are booked." : "No bookable days this month."}</p>`;
}
export function startTierTest() {
  fsM.onSnapshot(fsM.doc(db, "config", "slots"), d => { CFG = d.exists() ? { ...DEFAULT, ...d.data() } : DEFAULT; drawTable(); drawCal(); }, () => {});
  Promise.all([fetch("../tiers.json", { cache: "no-store" }).then(r => r.json()).catch(() => ({ tiers: [] })), fetch("../residents.json", { cache: "no-store" }).then(r => r.json()).catch(() => [])])
    .then(([t, res]) => {
      COUNT = {}; res.filter(r => r.tier && r.active !== false).forEach(r => COUNT[r.tier] = (COUNT[r.tier] || 0) + 1);
      const sale = t.tiers.filter(x => x.cents).map(x => x.title.trim());
      TITLES = [...new Set([...sale, ...Object.keys(COUNT).sort()])];
      $("#ttTier").innerHTML = TITLES.map(x => `<option value="${esc(x)}">${esc(x)}${sale.includes(x) ? "" : " (alte Stufe)"} · ${COUNT[x] || 0} Residents</option>`).join("");
      drawTable(); drawCal();
    });
  $("#ttTier").addEventListener("change", () => { SEL = null; drawCal(); });
  ["#ttBooked", "#ttBonus", "#ttFixed"].forEach(s => $(s).addEventListener("input", drawCal));
  $("#ttPrev").addEventListener("click", () => { MONTH = addDays(MONTH + "-01", -1).slice(0, 7); SEL = null; drawCal(); });
  $("#ttNext").addEventListener("click", () => { MONTH = addDays(monthEnd(MONTH), 1).slice(0, 7); SEL = null; drawCal(); });
  $("#ttCal").addEventListener("click", e => { const b = e.target.closest("[data-ttday]"); if (b) { SEL = b.dataset.ttday; drawCal(); } });
  $("#ttTable").addEventListener("click", e => {
    const p = e.target.closest("[data-ttpick]");
    if (p) { $("#ttTier").value = p.dataset.ttpick; SEL = null; MONTH = ibizaNow().date.slice(0, 7); drawCal(); $("#ttCard").scrollIntoView({ behavior: "smooth" }); }
    const c = e.target.closest("[data-ttok]");
    if (c) { const d = JSON.parse(localStorage.getItem("isrTierOk") || "{}"); d[c.dataset.ttok] = c.checked; localStorage.setItem("isrTierOk", JSON.stringify(d)); }
  });
}
