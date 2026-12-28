// Admin tab "Hörer": who listens right now and a report per show (hour), Dragan 23.12.2026.
// Data: the minute-by-minute Radio King live list that ISR's server writes to listenerLive/{YYYY-MM-DD_HH} (Ibiza hour),
// and the report per hour that the calendar sync builds from it (scripts/listener_reports.py) in listenerReports/{same id}.
// Both are readable by admins only. No IP addresses are stored, only a daily anonymous code per listener.
import { db, fsM, $, esc } from "../portal/fb.js";

const TZ = "Europe/Madrid";
const LAND = new Intl.DisplayNames(["de"], { type: "region" });
const land = c => { try { return c && c !== "??" ? LAND.of(c) : "unbekannt"; } catch { return c; } };
const flag = c => /^[A-Z]{2}$/.test(c || "") ? String.fromCodePoint(...[...c].map(x => 0x1f1a5 + x.charCodeAt(0))) : "🌐";
const num = (n, d = 0) => (+n || 0).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
const PLAYER = { app: "App", browser: "Browser", "smart speaker": "Smart Speaker", "player/stream": "Stream-Player", other: "Sonstige" };

function hourKey(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
    .formatToParts(d).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}_${p.hour}`;
}
const dayLabel = date => new Date(date + "T12:00:00Z").toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });

// small line chart of listeners per minute (60 values; missing minutes are gaps)
function curve(vals, w = 360, h = 70) {
  const v = (vals || []).map(x => x == null ? null : +x), max = Math.max(1, ...v.filter(x => x != null));
  let d = "", pen = false;
  v.forEach((y, i) => {
    if (y == null) { pen = false; return; }
    const X = (i / 59) * w, Y = h - 4 - (y / max) * (h - 12);
    d += `${pen ? "L" : "M"}${X.toFixed(1)},${Y.toFixed(1)}`; pen = true;
  });
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none" role="img" aria-label="Hörer pro Minute, höchstens ${max}">
    <line x1="0" y1="${h - 4}" x2="${w}" y2="${h - 4}" stroke="rgba(0,0,0,.12)"/>
    <path d="${d}" fill="none" stroke="#e8461f" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>
    <div class="small mute" style="display:flex;justify-content:space-between"><span>:00</span><span>:15</span><span>:30</span><span>:45</span><span>:59</span></div>`;
}
const table = (rows, head) => rows.length ? `<table class="small" style="width:100%;border-collapse:collapse">
  <tr>${head.map(h => `<th style="text-align:${h[1] || "left"};padding:3px 6px">${h[0]}</th>`).join("")}</tr>
  ${rows.map(r => `<tr>${r.map((c, i) => `<td style="text-align:${head[i][1] || "left"};padding:3px 6px;border-top:1px solid rgba(0,0,0,.06)">${c}</td>`).join("")}</tr>`).join("")}</table>`
  : `<p class="mute small">Keine Daten.</p>`;

// --- right now -------------------------------------------------------------------------------------------------------
let LIVE = null, liveUnsub = null, liveKey = "";
function watchLive() {
  const k = hourKey();
  if (k === liveKey) return;
  liveKey = k; liveUnsub && liveUnsub();
  liveUnsub = fsM.onSnapshot(fsM.doc(db, "listenerLive", k), d => { LIVE = d.exists() ? d.data() : null; drawLive(); },
    err => { $("#lsNow").innerHTML = `<p class="msg err">Hörer-Log nicht lesbar: ${esc(err.message)}</p>`; });
}
function drawLive() {
  const box = $("#lsNow");
  if (!LIVE) { box.innerHTML = `<p class="mute">Für diese Stunde ist noch nichts angekommen. Das Hörer-Log kommt vom Server (jede Minute).</p>`; return; }
  const now = Date.now() / 1000, ses = Object.values(LIVE.s || {}), on = ses.filter(x => now - (+x.ls || 0) < 150);
  const mins = LIVE.m || {}, last = Object.keys(mins).sort().pop();
  const by = {}; on.forEach(x => { by[x.c] = (by[x.c] || 0) + 1; });
  const top = Object.entries(by).sort((a, b) => b[1] - a[1]);
  const fresh = LIVE.t && (Date.now() - LIVE.t.toMillis()) < 5 * 60e3;
  box.innerHTML = `<div style="display:flex;gap:24px;align-items:baseline;flex-wrap:wrap">
      <div><div style="font-size:40px;font-weight:700;line-height:1">${num(last != null ? mins[last] : on.length)}</div><div class="mute small">hören gerade zu${last != null ? ` (Stand :${esc(last)})` : ""}</div></div>
      <div class="small">${top.slice(0, 8).map(([c, n]) => `${flag(c)} ${esc(land(c))} <b>${n}</b>`).join(" · ") || ""}</div>
    </div>
    ${fresh ? "" : `<p class="msg err small">Seit über 5 Minuten keine neuen Daten vom Server. Läuft das Hörer-Log?</p>`}
    <h3 class="small" style="margin:14px 0 4px">Diese Stunde, Hörer pro Minute</h3>
    ${curve(Array.from({ length: 60 }, (_, i) => mins[String(i).padStart(2, "0")] ?? null))}`;
}

// --- per show ----------------------------------------------------------------------------------------------------------
let REPS = [];
function drawReports() {
  const q = ($("#lsSearch").value || "").trim().toLowerCase();
  const l = REPS.filter(r => !q || (r.name || "").toLowerCase().includes(q) || (r.date || "").includes(q));
  $("#lsList").innerHTML = l.map(r => {
    const hh = String(r.hour).padStart(2, "0"), next = String((+r.hour + 1) % 24).padStart(2, "0");
    const ctry = (r.countries || []).map(c => [`${flag(c.code)} ${esc(land(c.code))}`, num(c.listeners), num(c.hours, 1)]);
    const city = (r.cities || []).map(c => [`${esc(c.city)} <span class="mute">${esc(c.code)}</span>`, num(c.listeners), num(c.hours, 1)]);
    const pl = (r.players || []).map(p => `${esc(PLAYER[p.kind] || p.kind)} ${num(p.sessions)}`).join(" · ");
    return `<li><details><summary style="cursor:pointer">
        <b>${esc(dayLabel(r.date))} ${hh}:00–${next}:00</b> · ${esc(r.name || "ohne Kalendereintrag")}${r.type ? ` <span class="mute small">${esc(r.type)}</span>` : ""}
        <br><span class="small">${num(r.uniqueListeners)} Hörer · ${num(r.sessions)} Sitzungen · ${num(r.listeningHours, 1)} Hörstunden · Ø ${num(r.average)} gleichzeitig, Spitze ${num(r.peak)}</span>
      </summary>
      <div style="margin:10px 0 6px">${curve(r.perMinute)}</div>
      <p class="mute small">Hörer und Sitzungen: Zahlen von Radio King. Hörstunden, Verlauf, Länder, Städte und Player: unser Mitschnitt (${num(r.minutesLogged)} von 60 Minuten).
        Städte werden aus der IP-Adresse geschätzt und stimmen nicht immer.</p>
      <div style="display:flex;gap:18px;align-items:flex-start;flex-wrap:wrap">
        <div style="flex:1;min-width:240px"><h3 class="small">Länder</h3>${table(ctry.slice(0, 10), [["Land"], ["Hörer", "right"], ["Std.", "right"]])}</div>
        <div style="flex:1;min-width:240px"><h3 class="small">Städte</h3>${table(city.slice(0, 10), [["Stadt"], ["Hörer", "right"], ["Std.", "right"]])}</div>
      </div>
      ${pl ? `<p class="small">Gehört über (Sitzungen): ${pl}</p>` : ""}
    </details></li>`;
  }).join("") || `<li class="mute">Noch keine Reports. Der erste entsteht ein paar Minuten nach dem Ende der ersten mitgeschriebenen Stunde.</li>`;
}

export function startListeners(unsub) {
  watchLive();
  const tick = setInterval(() => { watchLive(); drawLive(); }, 30e3);  // next hour -> next document; "hören gerade zu" ages
  unsub.push(() => { clearInterval(tick); liveUnsub && liveUnsub(); liveKey = ""; });
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "listenerReports"), fsM.orderBy("start", "desc"), fsM.limit(168)), s => {
    REPS = s.docs.map(d => ({ id: d.id, ...d.data() })); drawReports();
  }, err => { $("#lsList").innerHTML = `<li class="msg err">Reports nicht lesbar: ${esc(err.message)}</li>`; }));
  $("#lsSearch").addEventListener("input", drawReports);
}
