// Admin tab "Push": push messages residents booked in Mission Control (resident/push.js, Dragan 15.12.2026).
// scripts/paypal_push.py checks PayPal / the prize ticket, sets "paid" and mails info@. ISR (or the half-hourly DM round)
// schedules the push in the Radio King app for the show start (calendar = law) and then taps "Eingeplant ✓" here.
import { db, fsM, $, esc, niceError } from "../portal/fb.js";

const when = s => new Date(s.slice(0, 10) + "T12:00:00Z").toLocaleDateString("de-DE", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }) + " " + s.slice(11, 16);

export function startPush(unsub) {
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "pushes"), fsM.orderBy("start", "desc"), fsM.limit(200)), s => {
    const l = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(x => x.status !== "new" || x.order || x.spin);
    const now = new Date().toISOString(), todo = l.filter(x => x.status !== "scheduled" && x.start > now).reverse();
    const done = l.filter(x => !todo.includes(x)).slice(0, 60);
    $("#nPush").hidden = !todo.length; $("#nPush").textContent = todo.length;
    const st = x => x.status === "paid" ? `<span class="pill new">${x.how === "prize" || x.how === "free" ? "Free Credit (Glücksrad)" : x.how === "credit" ? "Credit" : "bezahlt"}</span>`
      : x.status === "scheduled" ? '<span class="pill done">eingeplant</span>'
      : x.problem ? `<span class="pill late">${esc(x.problem)}</span>` : '<span class="pill">Zahlung wird geprüft</span>';
    const row = (x, btn) => `<li><h3>${esc(x.name)} · ${esc(when(x.start))} Ibiza ${st(x)}${x.inCalendar === false ? ' <span class="pill late">nicht mehr im Kalender</span>' : ""}</h3>
      <p class="small" style="white-space:pre-wrap">${esc(x.text)}</p><div class="mute small">${esc(x.id)}${x.order ? " · PayPal " + esc(x.order) : ""}</div>
      ${btn && x.status === "paid" ? `<div class="actions"><button class="btn ghost" data-pushdone="${esc(x.id)}">Eingeplant ✓</button></div>` : ""}</li>`;
    $("#pushTodo").innerHTML = todo.map(x => row(x, true)).join("") || '<li class="mute">Nichts zu erledigen.</li>';
    $("#pushLog").innerHTML = done.map(x => row(x, false)).join("") || '<li class="mute">Noch nichts.</li>';
  }, err => { $("#pushTodo").innerHTML = `<li class="mute">${esc(niceError(err, true))}</li>`; }));
  $("#pushTodo").onclick = async e => {
    const id = e.target.dataset.pushdone; if (!id) return;
    e.target.disabled = true;
    try { await fsM.updateDoc(fsM.doc(db, "pushes", id), { status: "scheduled", scheduledAt: fsM.serverTimestamp() }); }
    catch (err) { e.target.disabled = false; alert(niceError(err, true)); }
  };
}
