// List of all active residents with Patreon tier and "aktiv seit" (tab "Residents", Dragan 24.12.2026).
// Data: adminconfig/residents {data: JSON list}, written by scripts/patreon_logins.py whenever something changes on Patreon;
// readable by admins only. Has its own search field; the one above the tabs filters it as well, like every list (index.html).
import { db, fsM, $, esc } from "../portal/fb.js";

let LIST = [], YEARLY = false; // YEARLY = button "Zahlt jährlich" is on
const PICK = new Set();        // tier buttons that are on; none = all tiers
const byName = (a, b) => !a.n - !b.n || a.n.localeCompare(b.n, "de", { sensitivity: "base" }); // unknown DJ names last
const SORT = {
  name: byName,
  new: (a, b) => b.since.localeCompare(a.since) || byName(a, b),
  old: (a, b) => a.since.localeCompare(b.since) || byName(a, b),
};
const day = s => s ? new Date(s + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" }) : "unbekannt";

const norm = s => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// one button per tier, dearest first, plus "Zahlt jährlich". They combine: several tiers add up, "jährlich" narrows them
// down. Each number is what the button gives together with the other kind of filter that is on.
const inTier = r => !PICK.size || PICK.has(r.tier), inPay = r => !YEARLY || !!r.yearly;
function drawTiers() {
  const n = new Map();
  [...LIST].sort((a, b) => b.cents - a.cents || a.tier.localeCompare(b.tier)).forEach(r => n.set(r.tier, (n.get(r.tier) || 0) + inPay(r)));
  PICK.forEach(t => n.has(t) || PICK.delete(t));
  const btn = (attr, on, label, c) => `<button type="button" ${attr} aria-pressed="${on}">${esc(label)} <b>${c}</b></button>`;
  $("#activeTiers").innerHTML = btn("data-all", !PICK.size && !YEARLY, "Alle", LIST.length)
    + btn("data-yearly", YEARLY, "Zahlt jährlich", LIST.filter(r => r.yearly && inTier(r)).length)
    + [...n].map(([t, c]) => btn(`data-tier="${esc(t)}"`, PICK.has(t), t || "Ohne Stufe", c)).join("");
}

// what the resident really paid last, in their own currency ("239,04 € pro Jahr")
const price = r => r.paid ? `${(r.paid / 100).toLocaleString("de-DE", { style: "currency", currency: r.cur || "EUR" })} pro ${r.yearly ? "Jahr" : "Monat"}` : "";

function draw() {
  const q = norm($("#activeSearch").value).split(/\s+/).filter(Boolean);
  const hits = LIST.filter(r => {
    const t = norm([r.n, r.tier, r.email, ...(r.names || [])].join(" "));
    return inTier(r) && inPay(r) && q.every(w => t.includes(w));
  });
  $("#activeCount").textContent = hits.length === LIST.length ? `(${LIST.length})` : `(${hits.length} von ${LIST.length})`;
  $("#activeList").innerHTML = hits.sort(SORT[$("#activeSort").value]).map(r => `<li data-search="${esc([r.email, ...(r.names || [])].join(" "))}">
      <b>${esc(r.n || "DJ-Name noch unbekannt")}</b>${r.n ? "" : ` <span class="mute small">${esc(r.email)}</span>`}${r.until ? ` <span class="pill">gekündigt, läuft bis ${esc(day(r.until))}</span>` : ""}${r.locked ? ' <span class="pill">Zugang gesperrt</span>' : ""}
      <br><span class="small">${esc(r.tier || "Ohne Stufe")}${r.paid ? ` · <b>${esc(price(r))}</b>` : ""}</span><br><span class="mute small">aktiv seit ${esc(day(r.since))}${r.yearly ? `<br>zahlt jährlich${r.renews && !r.until ? `, erneuert sich am ${esc(day(r.renews))}` : ""}` : ""}</span></li>`)
    .join("") || `<li class="mute">${LIST.length ? "Kein Treffer." : "Noch keine Daten aus Patreon."}</li>`;
}

export function startResidents(unsub) {
  $("#activeSort").onchange = $("#activeSearch").oninput = draw;
  $("#activeTiers").onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    const t = b.dataset.tier;
    if (t !== undefined) PICK.delete(t) || PICK.add(t);
    else if ("yearly" in b.dataset) YEARLY = !YEARLY;
    else { PICK.clear(); YEARLY = false; }
    drawTiers(); draw();
  };
  // typing in the search field opens the list, otherwise the hits would stay folded away
  $("#adminSearch").addEventListener("input", e => { if (e.target.value.trim()) $("#activeBox").open = true; });
  unsub.push(fsM.onSnapshot(fsM.doc(db, "adminconfig", "residents"), d => { LIST = JSON.parse(d.data()?.data || "[]"); drawTiers(); draw(); },
    err => { $("#activeList").innerHTML = `<li class="msg err">Liste nicht lesbar: ${esc(err.message)}</li>`; }));
}
