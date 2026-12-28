// The one list of residents (tab "Residents", Dragan 24.12.2026): Patreon tier, price, "aktiv seit" and the Mission Control
// login of each resident, with everything ISR can do with that login. Two sources, joined here:
// - adminconfig/residents {data: JSON list}: everyone who pays, written by scripts/patreon_logins.py whenever something
//   changes on Patreon; readable by admins only
// - access/: the logins (setLogins, from app.js). A login without a running membership is a row of its own, never left out.
// Has its own search field; the one above the tabs filters it as well, like every list (index.html).
import { db, fsM, $, esc } from "../portal/fb.js";

let LIST = null, LOGINS = null, FIRST = null; // paying residents, logins, {uid: first sign-in}; null = not loaded yet
let ROWS = [], manage = () => "";
const PICK = new Set();        // tier buttons that are on; none = all tiers
const SHOWN = new Set();       // rows whose "Zugang verwalten" is open, kept when the list is drawn again
let OPEN = new Map();          // tiers Patreon still offers (tiers.json, nightly Patreon sync): title -> {cents, soldOut}; shown green

const signedIn = r => r.acc.some(a => FIRST?.[a.id]);
// filter buttons besides the tiers; "always" = shown even when nobody is in it
const FLAGS = {
  yearly: { label: "Zahlt jährlich", test: r => !!r.yearly, always: true },
  gone: { label: "Gekündigt", test: r => !!r.until, always: true },
  never: { label: "Noch nie eingeloggt", test: r => !!FIRST && !!LOGINS && !signedIn(r), always: true },
  extra: { label: "Ohne Patreon", test: r => !!r.extra },
  locked: { label: "Zugang gesperrt", test: r => r.acc.some(a => a.disabled) },
};
const ON = new Set();          // flags that are on

const byName = (a, b) => !a.n - !b.n || a.n.localeCompare(b.n, "de", { sensitivity: "base" }); // unknown DJ names last
const SORT = {
  name: byName,
  new: (a, b) => !a.since - !b.since || b.since.localeCompare(a.since) || byName(a, b), // no date (no membership) last
  old: (a, b) => !a.since - !b.since || a.since.localeCompare(b.since) || byName(a, b),
};
const day = s => s ? new Date(s + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" }) : "unbekannt";
const norm = s => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// every paying resident with their login(s), then the logins nobody pays for
function join() {
  if (!LIST) return;
  const left = new Set(LOGINS || []);
  ROWS = LIST.map(r => ({ ...r, key: r.id, acc: [] }));
  const take = (r, test) => left.forEach(a => { if (test(a)) { r.acc.push(a); left.delete(a); } });
  ROWS.forEach(r => take(r, a => a.id === r.uid || a.pid === r.id || a.email?.toLowerCase() === r.email));
  ROWS.forEach(r => { const s = new Set(r.acc.map(a => a.slug).filter(Boolean)); if (s.size) take(r, a => s.has(a.slug)); }); // a second login of the same DJ
  ROWS.forEach(r => { if (!r.acc.length && r.n) take(r, a => norm(a.name || "") === norm(r.n)); }); // login with another e-mail than on Patreon
  left.forEach(a => ROWS.push({ key: a.id, n: a.name || "", tier: "", cents: 0, since: "", email: a.email || "", extra: true, acc: [a] }));
}

// Filter buttons: all, the flags, one per tier (the ones still on offer first, green, also with nobody in them, dearest
// first). They combine: several tiers add up, every flag narrows them down. Each number is what the button gives together
// with the other filters that are on.
const inTier = r => !PICK.size || !r.extra && PICK.has(r.tier);
const inFlags = (r, but) => [...ON].every(f => f === but || FLAGS[f].test(r));
function drawTiers() {
  const cents = new Map([...OPEN].map(([t, o]) => [t, o.cents])), n = new Map(), paying = ROWS.filter(r => !r.extra);
  paying.forEach(r => cents.has(r.tier) || cents.set(r.tier, r.cents));
  [...cents].sort(([a, x], [b, y]) => OPEN.has(b) - OPEN.has(a) || y - x || a.localeCompare(b)).forEach(([t]) => n.set(t, 0));
  paying.forEach(r => n.set(r.tier, n.get(r.tier) + inFlags(r)));
  PICK.forEach(t => n.has(t) || PICK.delete(t));
  const btn = (attr, on, label, c) => `<button type="button" ${attr} aria-pressed="${on}">${on ? "✓ " : ""}${esc(label)} <b>${c}</b></button>`;
  $("#activeTiers").innerHTML = btn("data-all", !PICK.size && !ON.size, "Alle", ROWS.length)
    + Object.entries(FLAGS).filter(([f, x]) => x.always || ON.has(f) || ROWS.some(x.test))
      .map(([f, x]) => btn(`data-flag="${f}"`, ON.has(f), x.label, ROWS.filter(r => x.test(r) && inTier(r) && inFlags(r, f)).length)).join("")
    + [...n].map(([t, c]) => btn(`data-tier="${esc(t)}"${OPEN.has(t) ? ' class="on"' : ""}`, PICK.has(t), (t || "Ohne Stufe") + (OPEN.get(t)?.soldOut ? " · ausgebucht" : ""), c)).join("");
}

// the tier's price as set on Patreon, always in euros and per month (Dragan 24.12.2026), whatever currency the resident pays in
const price = r => `${(r.cents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" })} pro Monat`;
const pill = t => ` <span class="pill">${esc(t)}</span>`;
const loginBlock = r => r.acc.map(manage).join("");

function row(r) {
  const words = [r.email, ...(r.names || []), ...r.acc.flatMap(a => [a.email, a.name])].filter(Boolean).join(" ");
  const state = !LOGINS ? "" : !r.acc.length ? pill("kein Login") : (r.acc.some(a => a.disabled) ? pill("Zugang gesperrt") : "") + (FIRST && !signedIn(r) ? pill("noch nie eingeloggt") : "");
  const about = r.extra ? `<span class="mute small">hat einen Zugang, aber keine laufende Mitgliedschaft auf Patreon</span>`
    : `<span class="small"><span${OPEN.has(r.tier) ? ' class="tierOn"' : ""}>${esc(r.tier || "Ohne Stufe")}</span>${r.cents ? ` · <b>${esc(price(r))}</b>` : ""}</span><br>
      <span class="mute small">aktiv seit ${esc(day(r.since))}${r.yearly ? `<br>zahlt jährlich${r.renews && !r.until ? `, erneuert sich am ${esc(day(r.renews))}` : ""}` : ""}</span>`;
  const open = SHOWN.has(r.key);
  return `<li data-search="${esc(words)}"><b>${esc(r.n || "DJ-Name noch unbekannt")}</b>${r.n ? "" : ` <span class="mute small">${esc(r.email)}</span>`}${r.until ? pill(`gekündigt, läuft bis ${day(r.until)}`) : ""}${state}
      <br>${about}${r.acc.length ? `<details data-login="${esc(r.key)}"${open ? " open" : ""} style="margin-top:8px"><summary class="small" style="cursor:pointer">Zugang verwalten</summary><div>${open ? loginBlock(r) : ""}</div></details>` : ""}</li>`;
}

export function drawResidents() {
  if (!LIST) return;
  drawTiers();
  const q = norm($("#activeSearch").value).split(/\s+/).filter(Boolean);
  const hits = ROWS.filter(r => {
    const t = norm([r.n, r.tier, r.email, ...(r.names || []), ...r.acc.flatMap(a => [a.email, a.name])].filter(Boolean).join(" "));
    return inTier(r) && inFlags(r) && q.every(w => t.includes(w));
  });
  $("#activeCount").textContent = hits.length === ROWS.length ? `(${LIST.length} aktiv)` : `(${hits.length} von ${ROWS.length})`;
  $("#activeList").innerHTML = hits.sort(SORT[$("#activeSort").value]).map(row).join("") || `<li class="mute">${ROWS.length ? "Kein Treffer." : "Noch keine Daten aus Patreon."}</li>`;
}
export function setLogins(l) { LOGINS = l; join(); drawResidents(); }
export function setFirstLogins(f) { FIRST = f; drawResidents(); }

export function startResidents(unsub, manageLogin) {
  manage = manageLogin;
  $("#activeSort").onchange = $("#activeSearch").oninput = drawResidents;
  $("#activeTiers").onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    const flip = (set, x) => set.delete(x) || set.add(x);
    if (b.dataset.tier !== undefined) flip(PICK, b.dataset.tier);
    else if (b.dataset.flag) flip(ON, b.dataset.flag);
    else { PICK.clear(); ON.clear(); }
    drawResidents();
  };
  // "Zugang verwalten" is filled when it is opened ("toggle" doesn't bubble, so listen in the capture phase)
  $("#activeList").addEventListener("toggle", e => {
    const k = e.target.dataset?.login; if (!k) return;
    if (!e.target.open) return SHOWN.delete(k);
    SHOWN.add(k);
    const r = ROWS.find(x => x.key === k), box = e.target.lastElementChild;
    if (r && !box.childElementCount) box.innerHTML = loginBlock(r);
  }, true);
  fetch("../tiers.json?" + Date.now()).then(r => r.json()).then(d => {
    OPEN = new Map(d.tiers.map(t => [t.title, t])); drawResidents();
  }).catch(() => {}); // without it the list works, only nothing is green
  // typing in the search field opens the list, otherwise the hits would stay folded away
  $("#adminSearch").addEventListener("input", e => { if (e.target.value.trim()) $("#activeBox").open = true; });
  unsub.push(fsM.onSnapshot(fsM.doc(db, "adminconfig", "residents"), d => { LIST = JSON.parse(d.data()?.data || "[]"); join(); drawResidents(); },
    err => { $("#activeList").innerHTML = `<li class="msg err">Liste nicht lesbar: ${esc(err.message)}</li>`; }));
}
