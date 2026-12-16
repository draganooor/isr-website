// Admin tab "Glücksrad": prizes residents won on the prize wheel (resident/wheel.js, drawn by scripts/prize_wheel.py).
// "Zu erledigen" = spun and not done yet. Extra slots need nothing from ISR (they're added to the resident's booking limit).
import { auth, db, fsM, $, esc, niceError, setMsg } from "../portal/fb.js";
import { watchWheel } from "../resident/wheel.js?v=42";

const W = await fetch("../wheel.json", { cache: "no-store" }).then(r => r.json());
const P = Object.fromEntries(W.prizes.map(p => [p.key, p]));
const fmt = s => s ? new Date(s + "T12:00:00Z").toLocaleDateString("de-DE", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }) : "";
const fmtTs = t => t?.toDate ? t.toDate().toLocaleString("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const ship = x => x.ship ? `Versand an: ${esc([x.ship.size && "Größe " + x.ship.size, x.ship.name, x.ship.address].filter(Boolean).join(" · "))}` : "Wartet auf Größe/Adresse vom DJ (gibt er im Glücksrad ein).";
const TODO = {
  residency: x => (x.refund ? esc(x.refund) : "Nächsten Residency-Monat schenken: die nächste Patreon-Zahlung erstatten (Mail an info@ mit allen Angaben kommt in wenigen Minuten).") + " Dann dem DJ kurz Bescheid geben.",
  push: () => "Läuft automatisch: 1 Free Credit für eine Push-Nachricht in Mission Control (Tab Push).",
  archive: () => "Läuft automatisch: Your Show Archive 31 Tage lang mit allen Shows.",
  slot: x => `Läuft automatisch: 1 Extra-Slot im ${esc(x.bonusMonth || "")}.`,
  shirt: x => "Resident-T-Shirt aus dem Shop verschicken. " + ship(x),
  cap: x => "Resident-Cappy aus dem Shop verschicken. " + ship(x),
  shop: x => voucher(x, 10),
  shop15: x => voucher(x, 15)
};
// shop vouchers (Dragan 16.12.2026): the DJ orders in the shop and enters order number, total and PayPal address in
// Mission Control; scripts/shop_voucher.py refunds up to the value by PayPal payout. Nothing to do unless a problem shows.
const eur = n => Number(n).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
function voucher(x, v) {
  const c = x.claim, p = x.payout, code = x.code || "ISR-" + x.id.slice(0, 6).toUpperCase();
  const head = `Läuft automatisch (Gutschein ${esc(code)}): DJ bestellt im Shop und gibt die Bestellung in Mission Control ein, die Erstattung bis ${v} € geht per PayPal raus.`;
  const claim = c ? ` Bestellung ${esc(c.order)} über ${eur(c.total)}, PayPal ${esc(c.paypal)}.` : " Wartet auf die Bestellung des DJs.";
  const pay = p ? ` <b>Erstattet: ${eur(p.amount)} ✓</b>` : "";
  const prob = x.problem ? ` <b style="color:var(--bad)">Problem: ${esc(x.problem)}</b>` : "";
  return head + claim + pay + prob;
}
const isVoucher = x => ["shop", "shop15"].includes(x.prize);
const AUTO = ["slot", "archive", "push", "none"]; // none = blank (Niete), nothing to do

// "Wer hat was gewonnen" (Dragan 16.12.2026): every real spin of the chosen month, blanks optional
let ALL = [];
const BOARD = new Set();
const monthDe = m => new Date(m + "-15T12:00:00Z").toLocaleDateString("de-DE", { timeZone: "UTC", month: "long", year: "numeric" });
function overview() {
  const spun = ALL.filter(x => x.spun), sel = $("#wheelMonth"), blanks = $("#wheelBlanks").checked;
  const months = [...new Set(spun.map(x => x.month).filter(Boolean))].sort().reverse();
  const cur = months.includes(sel.value) ? sel.value : "";
  sel.innerHTML = '<option value="">Alle Monate</option>' + months.map(m => `<option value="${esc(m)}"${m === cur ? " selected" : ""}>${esc(monthDe(m))}</option>`).join("");
  const inMonth = spun.filter(x => !cur || x.month === cur), rows = inMonth.filter(x => blanks || x.prize !== "none");
  const n = {}; inMonth.forEach(x => n[x.prize] = (n[x.prize] || 0) + 1);
  $("#wheelSum").textContent = inMonth.length ? `${inMonth.length} Dreh(s): ` + Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, c]) => `${(P[k] || {}).de || k} ${c}`).join(" · ") : "";
  const stand = x => x.prize === "none" ? "–" : isVoucher(x) ? (x.payout ? `erstattet ${eur(x.payout.amount)} ✓` : x.problem ? "<b>Problem</b>" : x.claim ? "Erstattung läuft" : "wartet auf Bestellung") : AUTO.includes(x.prize) ? "automatisch" : x.status === "done" ? "erledigt ✓" : "<b>offen</b>";
  $("#wheelLog").innerHTML = rows.map(x => `<tr style="border-top:1px solid #eee"><td>${esc(fmtTs(x.spunAt))}</td><td><b>${esc(x.name)}</b></td><td>${esc((P[x.prize] || {}).de || x.prize)}${x.prize === "residency" && x.yearly ? " (Jahreszahler, +1 Monat)" : ""}${x.code ? " · Code " + esc(x.code) : ""}</td><td>${stand(x)}</td></tr>`).join("") || '<tr><td colspan="4" class="mute">Noch keine Gewinne.</td></tr>';
}

export function startWheel(unsub) {
  $("#wheelMonth").onchange = overview; $("#wheelBlanks").onchange = overview;
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "spins"), fsM.orderBy("t", "desc"), fsM.limit(300)), s => {
    const l = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(x => !x.test), now = Date.now();
    const todo = l.filter(x => x.spun && x.status !== "done" && !AUTO.includes(x.prize) && (!isVoucher(x) || x.problem));
    const waiting = l.filter(x => !x.spun && (x.until?.toDate?.() || 0) > now);
    $("#nWheel").hidden = !todo.length; $("#nWheel").textContent = todo.length;
    const label = x => `${esc((P[x.prize] || {}).de || x.prize)}`;
    $("#wheelTodo").innerHTML = todo.map(x => `<li><h3>${esc(x.name)} · ${label(x)}${x.prize === "residency" ? ' <span class="pill late">Hauptpreis</span>' : ""}</h3>
      <div class="mute small">gedreht ${esc(fmtTs(x.spunAt))} · freigeschaltet ${esc(fmt(x.charge))}</div><p class="small">${(TODO[x.prize] || (() => ""))(x)}</p>
      <div class="actions"><button class="btn ghost" data-wheeldone="${esc(x.id)}">Erledigt ✓</button></div></li>`).join("") || '<li class="mute">Nichts zu erledigen.</li>';
    $("#wheelWaiting").textContent = waiting.length ? `${waiting.length} Resident(s) haben ihren Dreh noch nicht genutzt.` : "";
    ALL = l; overview();
    // blackboard in the community (Dragan 16.12.2026): add real wins that are not on it yet (communityWins, firestore.rules)
    l.filter(x => x.spun && x.prize !== "none" && P[x.prize] && !BOARD.has(x.id)).forEach(x => { BOARD.add(x.id);
      fsM.getDoc(fsM.doc(db, "communityWins", x.id)).then(d => d.exists() ? null : fsM.setDoc(fsM.doc(db, "communityWins", x.id),
        { uid: x.uid || "", name: x.name || "", prize: x.prize, t: x.spunAt || fsM.serverTimestamp() })).catch(() => {}); });
    const counts = W.prizes.filter(p => p.odds > 0).map(p => `${esc(p.de)}: ${p.odds} %`).join(" · ");
    $("#wheelOdds").textContent = `Chancen (wheel.json): ${counts}. Ein Dreh pro Monat für jeden Login (Zahlende direkt nach der Zahlung, alle anderen am Monatsersten) ab ${fmt(W.from)}, ${W.days} Tage gültig.`;
  }, err => { $("#wheelTodo").innerHTML = `<li class="mute">${esc(niceError(err, true))}</li>`; }));
  // test area: works while wheel.json has live: false (and also afterwards), only for this admin login
  $("#wheelMode").textContent = W.live ? "Das Rad ist LIVE: Residents sehen es, jede Patreon-Zahlung bringt einen Dreh." : "Testmodus: Residents sehen das Rad nicht, echte Patreon-Zahlungen lösen keine Drehs aus.";
  $("#wheelForce").innerHTML = '<option value="">Zufall (echte Chancen)</option>' + W.prizes.filter(p => p.odds > 0).map(p => `<option value="${esc(p.key)}">${esc(p.de)}</option>`).join("");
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
        prize, until: new Date(Date.now() + 864e5), spun: false, status: "open", t: fsM.serverTimestamp(), bonusMonth: prize === "slot" ? today.slice(0, 7) : "", month: today.slice(0, 7) });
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
