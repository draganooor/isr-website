// Admin tab "Glücksrad": prizes residents won on the prize wheel (resident/wheel.js, drawn by scripts/prize_wheel.py).
// "Zu erledigen" = spun and not done yet. Extra slots need nothing from ISR (they're added to the resident's booking limit).
import { auth, db, fsM, $, esc, niceError, setMsg } from "../portal/fb.js";
import { watchWheel } from "../resident/wheel.js?v=5";

const W = await fetch("../wheel.json", { cache: "no-store" }).then(r => r.json());
const P = Object.fromEntries(W.prizes.map(p => [p.key, p]));
const fmt = s => s ? new Date(s + "T12:00:00Z").toLocaleDateString("de-DE", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }) : "";
const fmtTs = t => t?.toDate ? t.toDate().toLocaleString("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const TODO = {
  refund: x => `Beitrag zurück: ${x.fee ? esc(String(x.fee.toFixed ? x.fee.toFixed(2) : x.fee)) + " " + esc(x.currency || "") : "Monatsbeitrag"} (Zahlung vom ${esc(fmt(x.charge))}). Der DJ beantragt die Rückerstattung auf Patreon, dort genehmigen.`,
  prime: () => "Mit dem DJ einen Prime-Time-Slot (Fr–So 19–24 Uhr) ausmachen und reservieren.",
  story: () => "Zusätzliche Instagram-Story zur nächsten Show posten.",
  replay: () => "Eine Show des DJs zusätzlich im Programm wiederholen.",
  repost: () => "Nächsten SoundCloud-Repost-Wunsch des DJs zuerst erledigen.",
  slot: x => `Läuft automatisch: 1 Extra-Slot im ${esc(x.bonusMonth || "")}.`
};

export function startWheel(unsub) {
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "spins"), fsM.orderBy("t", "desc"), fsM.limit(300)), s => {
    const l = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(x => !x.test), now = Date.now();
    const todo = l.filter(x => x.spun && x.status !== "done" && x.prize !== "slot");
    const waiting = l.filter(x => !x.spun && (x.until?.toDate?.() || 0) > now);
    const log = l.filter(x => x.spun && (x.status === "done" || x.prize === "slot")).slice(0, 60);
    $("#nWheel").hidden = !todo.length; $("#nWheel").textContent = todo.length;
    const label = x => `${esc((P[x.prize] || {}).de || x.prize)}`;
    $("#wheelTodo").innerHTML = todo.map(x => `<li><h3>${esc(x.name)} · ${label(x)}${x.prize === "refund" ? ' <span class="pill late">Geld zurück</span>' : ""}</h3>
      <div class="mute small">gedreht ${esc(fmtTs(x.spunAt))} · freigeschaltet ${esc(fmt(x.charge))}</div><p class="small">${(TODO[x.prize] || (() => ""))(x)}</p>
      <div class="actions"><button class="btn ghost" data-wheeldone="${esc(x.id)}">Erledigt ✓</button></div></li>`).join("") || '<li class="mute">Nichts zu erledigen.</li>';
    $("#wheelWaiting").textContent = waiting.length ? `${waiting.length} Resident(s) haben ihren Dreh noch nicht genutzt.` : "";
    $("#wheelLog").innerHTML = log.map(x => `<li><b>${esc(x.name)}</b> · ${label(x)} <span class="mute small">· ${esc(fmtTs(x.spunAt))}${x.status === "done" ? " · erledigt" : ""}</span></li>`).join("") || '<li class="mute">Noch nichts.</li>';
    const counts = W.prizes.map(p => `${esc(p.de)}: ${p.odds} %`).join(" · ");
    $("#wheelOdds").textContent = `Chancen (wheel.json): ${counts}. Ein Dreh pro Monat für jeden Login (Zahlende direkt nach der Zahlung, alle anderen am Monatsersten) ab ${fmt(W.from)}, ${W.days} Tage gültig.`;
  }, err => { $("#wheelTodo").innerHTML = `<li class="mute">${esc(niceError(err, true))}</li>`; }));
  // test area: works while wheel.json has live: false (and also afterwards), only for this admin login
  $("#wheelMode").textContent = W.live ? "Das Rad ist LIVE: Residents sehen es, jede Patreon-Zahlung bringt einen Dreh." : "Testmodus: Residents sehen das Rad nicht, echte Patreon-Zahlungen lösen keine Drehs aus.";
  $("#wheelForce").innerHTML = '<option value="">Zufall (echte Chancen)</option>' + W.prizes.map(p => `<option value="${esc(p.key)}">${esc(p.de)}</option>`).join("");
  const me = auth.currentUser;
  unsub.push(watchWheel(me, () => {}, $("#wheelTestCard"), true));
  const pick = () => {
    const sum = W.prizes.reduce((a, p) => a + p.odds, 0), r = crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 * sum;
    let x = r; for (const p of W.prizes) { x -= p.odds; if (x < 0) return p.key; } return W.prizes.at(-1).key;
  };
  $("#wheelTestNew").onclick = async () => {
    try {
      const today = new Date().toISOString().slice(0, 10), prize = $("#wheelForce").value || pick();
      await fsM.addDoc(fsM.collection(db, "spins"), { test: true, uid: me.uid, slug: "test", name: "TEST " + (me.email || ""), member: "test", charge: today,
        prize, until: new Date(Date.now() + 864e5), spun: false, status: "open", t: fsM.serverTimestamp(), bonusMonth: "", fee: 24.9, currency: "EUR" });
      setMsg($("#wheelTestMsg"), "Test-Dreh angelegt ✓ Jetzt unten am Rad drehen.", "ok");
    } catch (err) { setMsg($("#wheelTestMsg"), niceError(err, true), "err"); }
  };
  $("#wheelTestClear").onclick = async () => {
    try {
      const s = await fsM.getDocs(fsM.query(fsM.collection(db, "spins"), fsM.where("uid", "==", me.uid)));
      const t = s.docs.filter(d => d.data().test);
      await Promise.all(t.map(d => fsM.deleteDoc(d.ref)));
      setMsg($("#wheelTestMsg"), `${t.length} Test-Dreh(s) gelöscht.`, "ok");
    } catch (err) { setMsg($("#wheelTestMsg"), niceError(err, true), "err"); }
  };
  $("#wheelTodo").onclick = async e => {
    const b = e.target.closest("[data-wheeldone]");
    if (!b) return;
    b.disabled = true;
    try { await fsM.updateDoc(fsM.doc(db, "spins", b.dataset.wheeldone), { status: "done", doneAt: fsM.serverTimestamp() }); }
    catch (err) { b.disabled = false; alert(niceError(err, true)); }
  };
}
