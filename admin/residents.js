// List of all active residents with Patreon tier and "aktiv seit" (tab "Residents", Dragan 24.12.2026).
// Data: adminconfig/residents {data: JSON list}, written by scripts/patreon_logins.py whenever something changes on Patreon;
// readable by admins only. Has its own search field; the one above the tabs filters it as well, like every list (index.html).
import { db, fsM, $, esc } from "../portal/fb.js";

let LIST = [], YEARLY = false, GONE = false; // buttons "Zahlt jährlich" and "Gekündigt" (still running, r.until) are on
const PICK = new Set();        // tier buttons that are on; none = all tiers
let OPEN = new Map();          // tiers Patreon still offers (tiers.json, nightly Patreon sync): title -> {cents, soldOut}; shown green
const byName = (a, b) => !a.n - !b.n || a.n.localeCompare(b.n, "de", { sensitivity: "base" }); // unknown DJ names last
const SORT = {
  name: byName,
  new: (a, b) => b.since.localeCompare(a.since) || byName(a, b),
  old: (a, b) => a.since.localeCompare(b.since) || byName(a, b),
};
const day = s => s ? new Date(s + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" }) : "unbekannt";

const norm = s => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// one button per tier, the ones still on offer first (green, also with nobody in them), dearest first, plus "Zahlt jährlich" and "Gekündigt". They combine: several tiers add up, the other
// two narrow them down. Each number is what the button gives together with the other filters that are on.
const inTier = r => !PICK.size || PICK.has(r.tier), inPay = r => !YEARLY || !!r.yearly, inGone = r => !GONE || !!r.until;
function drawTiers() {
  const cents = new Map([...OPEN].map(([t, o]) => [t, o.cents])), n = new Map();
  LIST.forEach(r => cents.has(r.tier) || cents.set(r.tier, r.cents));
  [...cents].sort(([a, x], [b, y]) => OPEN.has(b) - OPEN.has(a) || y - x || a.localeCompare(b)).forEach(([t]) => n.set(t, 0));
  LIST.forEach(r => n.set(r.tier, n.get(r.tier) + (inPay(r) && inGone(r))));
  PICK.forEach(t => n.has(t) || PICK.delete(t));
  const btn = (attr, on, label, c) => `<button type="button" ${attr} aria-pressed="${on}">${on ? "✓ " : ""}${esc(label)} <b>${c}</b></button>`;
  $("#activeTiers").innerHTML = btn("data-all", !PICK.size && !YEARLY && !GONE, "Alle", LIST.length)
    + btn("data-yearly", YEARLY, "Zahlt jährlich", LIST.filter(r => r.yearly && inTier(r) && inGone(r)).length)
    + btn("data-gone", GONE, "Gekündigt", LIST.filter(r => r.until && inTier(r) && inPay(r)).length)
    + [...n].map(([t, c]) => btn(`data-tier="${esc(t)}"${OPEN.has(t) ? ' class="on"' : ""}`, PICK.has(t), (t || "Ohne Stufe") + (OPEN.get(t)?.soldOut ? " · ausgebucht" : ""), c)).join("");
}

// the tier's price as set on Patreon, always in euros and per month (Dragan 24.12.2026), whatever currency the resident pays in
const price = r => `${(r.cents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" })} pro Monat`;

function draw() {
  const q = norm($("#activeSearch").value).split(/\s+/).filter(Boolean);
  const hits = LIST.filter(r => {
    const t = norm([r.n, r.tier, r.email, ...(r.names || [])].join(" "));
    return inTier(r) && inPay(r) && inGone(r) && q.every(w => t.includes(w));
  });
  $("#activeCount").textContent = hits.length === LIST.length ? `(${LIST.length})` : `(${hits.length} von ${LIST.length})`;
  $("#activeList").innerHTML = hits.sort(SORT[$("#activeSort").value]).map(r => `<li data-search="${esc([r.email, ...(r.names || [])].join(" "))}">
      <b>${esc(r.n || "DJ-Name noch unbekannt")}</b>${r.n ? "" : ` <span class="mute small">${esc(r.email)}</span>`}${r.until ? ` <span class="pill">gekündigt, läuft bis ${esc(day(r.until))}</span>` : ""}${r.locked ? ' <span class="pill">Zugang gesperrt</span>' : ""}
      <br><span class="small"><span${OPEN.has(r.tier) ? ' class="tierOn"' : ""}>${esc(r.tier || "Ohne Stufe")}</span>${r.cents ? ` · <b>${esc(price(r))}</b>` : ""}</span><br><span class="mute small">aktiv seit ${esc(day(r.since))}${r.yearly ? `<br>zahlt jährlich${r.renews && !r.until ? `, erneuert sich am ${esc(day(r.renews))}` : ""}` : ""}</span></li>`)
    .join("") || `<li class="mute">${LIST.length ? "Kein Treffer." : "Noch keine Daten aus Patreon."}</li>`;
}

export function startResidents(unsub) {
  $("#activeSort").onchange = $("#activeSearch").oninput = draw;
  $("#activeTiers").onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    const t = b.dataset.tier;
    if (t !== undefined) PICK.delete(t) || PICK.add(t);
    else if ("yearly" in b.dataset) YEARLY = !YEARLY;
    else if ("gone" in b.dataset) GONE = !GONE;
    else { PICK.clear(); YEARLY = GONE = false; }
    drawTiers(); draw();
  };
  fetch("../tiers.json?" + Date.now()).then(r => r.json()).then(d => {
    OPEN = new Map(d.tiers.map(t => [t.title, t])); if (LIST.length) { drawTiers(); draw(); }
  }).catch(() => {}); // without it the list works, only nothing is green
  // typing in the search field opens the list, otherwise the hits would stay folded away
  $("#adminSearch").addEventListener("input", e => { if (e.target.value.trim()) $("#activeBox").open = true; });
  unsub.push(fsM.onSnapshot(fsM.doc(db, "adminconfig", "residents"), d => { LIST = JSON.parse(d.data()?.data || "[]"); drawTiers(); draw(); },
    err => { $("#activeList").innerHTML = `<li class="msg err">Liste nicht lesbar: ${esc(err.message)}</li>`; }));
}
