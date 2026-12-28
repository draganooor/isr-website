// ISR's own contact database instead of MailerLite (tab "Kontakte", Dragan 28.12.2026). Written every few hours by
// scripts/contacts.py into adminconfig/contacts-0 … contacts-f (JSON lists, see there for the fields), readable by admins
// only. Loaded when the tab is opened for the first time. "Entfernen" puts the address on adminconfig/contactremove; the
// next run of the script takes it out for good.
import { db, fsM, $, esc, setMsg, niceError } from "../portal/fb.js";

const PAGE = 100;
const GROUPS = ["Resident", "Ex-Resident", "Gast", "Sonstige"];
const FILTERS = { // besides the groups; only shown when somebody is in it
  check: { label: "Noch zu klären", test: c => c.check },
  dup: { label: "Mögliche Doppelte", test: c => c.dup },
};
const WHY = { unsub: "abgemeldet", bounce: "unzustellbar", admin: "von Hand entfernt", never: "nie anschreiben" };
let ALL = null, pick = "", limit = PAGE, loading = false;

const norm = s => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const title = c => c.dj || c.n || c.e;
const ig = c => (c.ig || "").trim().replace(/^@/, "");
const inPick = (c, p = pick) => !p || (FILTERS[p] ? !!FILTERS[p].test(c) : c.g === p);

function hits() {
  const q = norm($("#ctSearch").value + " " + $("#adminSearch").value).split(/\s+/).filter(Boolean);
  const l = ALL.filter(c => inPick(c) && q.every(w => c.words.includes(w)));
  const byName = (a, b) => title(a).localeCompare(title(b), "de", { sensitivity: "base" });
  return l.sort($("#ctSort").value === "new" ? (a, b) => (b.t || "").localeCompare(a.t || "") || byName(a, b) : byName);
}

function row(c) {
  const h = ig(c), more = [c.dj && c.n && c.n !== c.dj ? esc(c.n) : "", c.c ? esc(c.c) : "",
    /^[\w.]+$/.test(h) ? `<a href="https://www.instagram.com/${h}" target="_blank" rel="noopener">@${h}</a>` : esc(h)].filter(Boolean).join(" · ");
  return `<li data-search="${esc(c.words)}"><b>${esc(title(c))}</b> <span class="pill">${esc(c.g)}</span>${c.check ? ' <span class="pill">noch zu klären</span>' : ""}${c.dup ? ' <span class="pill">mögliche Doppelte</span>' : ""}
    <br><span class="small">${esc(c.e)}</span>${more ? `<br><span class="mute small">${more}</span>` : ""}
    <div class="actions"><button type="button" class="btn ghost" data-ctrm="${esc(c.e)}">Entfernen</button></div></li>`;
}

function draw() {
  if (!ALL) return;
  const l = hits(), btn = (p, label, n) => `<button type="button" data-p="${esc(p)}" aria-pressed="${pick === p}">${pick === p ? "✓ " : ""}${esc(label)} <b>${n}</b></button>`;
  $("#ctGroups").innerHTML = btn("", "Alle", ALL.length) + GROUPS.map(g => btn(g, g, ALL.filter(c => c.g === g).length)).join("")
    + Object.entries(FILTERS).map(([k, f]) => [k, f, ALL.filter(c => f.test(c)).length]).filter(x => x[2] || pick === x[0]).map(([k, f, n]) => btn(k, f.label, n)).join("");
  $("#ctCount").textContent = l.length === ALL.length ? `(${ALL.length})` : `(${l.length} von ${ALL.length})`;
  $("#ctList").innerHTML = l.slice(0, limit).map(row).join("") || `<li class="mute">${ALL.length ? "Kein Treffer." : "Noch keine Kontakte."}</li>`;
  $("#ctMore").hidden = l.length <= limit;
}

async function load() {
  if (ALL || loading) return;
  loading = true;
  try {
    const get = async id => (await fsM.getDoc(fsM.doc(db, "adminconfig", id))).data() || {};
    const [state, block, rm, ...parts] = await Promise.all(["contactstate", "contactblock", "contactremove", ..."0123456789abcdef"].map((x, i) => get(i < 3 ? x : "contacts-" + x)));
    const gone = new Set(rm.list || []); // removed here, the script hasn't run since
    ALL = parts.flatMap(p => JSON.parse(p.data || "[]")).filter(c => !gone.has(c.e));
    ALL.forEach(c => { c.words = norm([c.e, c.n, c.dj, c.ig, c.c].filter(Boolean).join(" ")); });
    const last = JSON.parse(state.data || "{}").last, n = {};
    Object.values(JSON.parse(block.data || "{}")).forEach(([w]) => { n[w] = (n[w] || 0) + 1; });
    const out = Object.entries(n).map(([w, k]) => `${k} ${WHY[w] || w}`).join(", ");
    $("#ctState").textContent = (last ? `Zuletzt abgeglichen: ${new Date(last).toLocaleString("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} Uhr. ` : "") + (out ? `Auf der Sperrliste: ${out}.` : "");
    draw();
  } catch (e) {
    $("#ctList").innerHTML = `<li class="msg err">Kontakte nicht lesbar: ${esc(niceError(e, true))}</li>`;
  }
  loading = false;
}

function csv() {
  const cell = v => { v = String(v || ""); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; }; // no formulas in Excel
  const text = "\ufeff" + [["E-Mail", "Name", "DJ-Name", "Instagram", "Land", "Gruppe", "Dabei seit", "Noch zu klären"],
    ...hits().map(c => [c.e, c.n, c.dj, c.ig, c.c, c.g, c.t, c.check ? "ja" : ""])].map(r => r.map(cell).join(";")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" })); a.download = `isr-kontakte-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

let started = false;
export function startContacts() {
  if (started) return;
  started = true;
  const redraw = () => { limit = PAGE; draw(); };
  document.querySelector('[data-tab="contacts"]').addEventListener("click", load);
  $("#ctSearch").oninput = $("#ctSort").onchange = redraw;
  $("#adminSearch").addEventListener("input", redraw);
  $("#ctGroups").onclick = e => { const b = e.target.closest("button"); if (b) { pick = pick === b.dataset.p ? "" : b.dataset.p; redraw(); } };
  $("#ctMore").onclick = () => { limit += PAGE; draw(); };
  $("#ctCsv").onclick = () => ALL && csv();
  $("#ctList").addEventListener("click", async e => {
    const b = e.target.closest("[data-ctrm]"); if (!b) return;
    if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Wirklich für immer entfernen?"; return; }
    b.disabled = true;
    try {
      await fsM.setDoc(fsM.doc(db, "adminconfig", "contactremove"), { list: fsM.arrayUnion(b.dataset.ctrm) }, { merge: true });
      ALL = ALL.filter(c => c.e !== b.dataset.ctrm); draw(); setMsg($("#ctMsg"), "Entfernt.", "ok");
    } catch (err) { b.disabled = false; setMsg($("#ctMsg"), niceError(err, true), "err"); }
  });
}
