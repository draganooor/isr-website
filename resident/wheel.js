// Prize wheel (Dragan, 12./13.12.2026): one spin a month for every DJ with a login (monthly Patreon payers right after their
// payment, everyone else on the 1st; payment is never mentioned). The prize was already drawn on the server (scripts/prize_wheel.py, odds in wheel.json); the wheel only turns to it. Spinning = spun: true on the
// own ticket (firestore.rules, spins/{id}), allowed once and only while the ticket is valid.
import { db, fsM, $, esc, niceError } from "../portal/fb.js";
import { t, LOC } from "./i18n.js?v=82";

// prizes won from this moment on (except the shop vouchers) can only be used from the month after the win on, with an
// active residency (Dragan 19.12.2026); same date in scripts/booking_rules.mjs, paypal_push.py, mixcloud_archive.py
export const NEXT_MONTH_FROM = "2026-12-19T07:00:00Z";
export const nextMonth = m => { const [y, n] = m.split("-").map(Number); return n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, "0")}`; };
const W = await fetch("../wheel.json", { cache: "no-store" }).then(r => r.json());
const P = Object.fromEntries(W.prizes.map(p => [p.key, p]));
const fmt = s => new Date(s + "T12:00:00Z").toLocaleDateString(LOC, { timeZone: "UTC", day: "numeric", month: "long" });
const ts = t => t?.toDate ? t.toDate() : new Date(t || 0);

// the wheel's fields (wheel.json "fields"), all the same size, first one at the top (pointer). Dragan 15.12.2026:
// 15 fields, 1 free residency month and 7 Show Archive / 7 push messages alternating. The chances come only from "odds".
const LIVE = W.prizes.filter(p => p.odds > 0);
// Dragan 16.12.2026: free month green, no prize red, push / archive / extra slot greys getting lighter, white text everywhere
const COLORS = { residency: { color: "#1f9d55", ink: "#ffffff" }, none: { color: "#d7332b", ink: "#ffffff" },
  push: { color: "#4a4d53", ink: "#ffffff" }, archive: { color: "#7b7e84", ink: "#ffffff" }, slot: { color: "#aeb1b6", ink: "#ffffff" },
  shop: { color: "#c8901f", ink: "#ffffff" }, shop15: { color: "#9a6a12", ink: "#ffffff" }, shop5: { color: "#c8901f", ink: "#ffffff" }, shop10: { color: "#9a6a12", ink: "#ffffff" }, // shop vouchers €10 / €15 (Dragan 16.12.2026): ISR gold, darker for €15
  other: { color: "#d9d4cc", ink: "#ffffff" } };
function segs() {
  const keys = (W.fields || LIVE.map(p => p.key)).filter(k => P[k]), w = 360 / keys.length;
  // colours (Dragan 15.12.2026; gold = flat logo yellow #f8b030, push anthracite): one colour per prize from the logo (black, gold, white, cream), the free month gold; extra slot mid grey, archive light grey (Dragan 15.12.).
  // Kept here, not in wheel.json, so a cached page never mixes old colours with new fields.
  return keys.map((k, i) => ({ ...P[k], from: i * w, to: (i + 1) * w, ...(COLORS[k] || COLORS.other) }));
}
// the sparkling ISR logo from the home page in the middle of the wheel (Dragan 16.12.2026); it stays still while the wheel turns
const img = f => new URL(`../img/${f}`, import.meta.url).href;
const SPARKS = [[8, 14, 18, 2.6, 0], [86, 10, 14, 3.1, .7], [92, 62, 20, 2.2, 1.3], [2, 70, 12, 2.8, 1.9], [70, 2, 10, 2.4, .4], [20, 92, 16, 3.4, 1.1], [78, 88, 12, 2.5, 2.2], [34, 4, 9, 2, 1.6]];
const hub = () => `<span class="wheelhub glow" aria-hidden="true"><img class="l-ring" src="${img("logo-ring.png")}" alt=""><img class="l-text" src="${img("logo-text.png")}" alt=""><img class="l-star" src="${img("logo-star.png")}" alt="">${SPARKS.map(([x, y, sz, d, tt]) => `<i style="--x:${x}%;--y:${y}%;--s:${sz}px;--d:${d}s;--t:${tt}s"></i>`).join("")}</span>`;
function svg() {
  const r = 150, c = 160, pt = deg => [c + r * Math.sin(deg * Math.PI / 180), c - r * Math.cos(deg * Math.PI / 180)];
  const all = segs();
  return `<svg viewBox="0 0 320 320" class="wheel" id="wheelSvg" aria-hidden="true"><g id="wheelRot">${all.map((s, i) => {
    const [x1, y1] = pt(s.from), [x2, y2] = pt(s.to), mid = (s.from + s.to) / 2, big = s.to - s.from > 180 ? 1 : 0;
    const label = `<text transform="rotate(${mid} ${c} ${c}) translate(${c} ${c - r * .6}) rotate(90)" text-anchor="middle" dominant-baseline="middle"${s.ink ? ` style="fill:${esc(s.ink)};stroke:rgba(0,0,0,.35);stroke-width:.8px;paint-order:stroke"` : ""}>${esc(t(s.short || s.label))}</text>`;
    return `<path d="M${c},${c} L${x1},${y1} A${r},${r} 0 ${big} 1 ${x2},${y2} Z" fill="${esc(s.color)}" stroke="#d99a26" stroke-width="1.5"/>${label}`;
  }).join("")}<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="#1c1c1e" stroke-width="3"/><circle cx="${c}" cy="${c}" r="38" fill="#0c0b0a" stroke="#f8b030" stroke-width="2"/></g><path d="M${c - 12},4 L${c + 12},4 L${c},30 Z" fill="#f8b030" stroke="#1c1c1e" stroke-width="2"/></svg>`;
}
const odds = () => `<details class="small"><summary class="mute">${t("Prizes and chances")}</summary><ul class="odds">${LIVE.filter(p => p.key !== "none").map(p =>
  `<li><span class="dot" style="background:${esc((COLORS[p.key] || COLORS.other).color)}"></span>${esc(t(p.label))}</li>`).join("")}</ul>
  <p class="mute small">${t("The prize is drawn by our server, the wheel only shows it. One spin a month for every DJ with a Mission Control login. Spin within {days} days. Prizes can't be swapped or paid out in cash. Prizes and chances can change for future spins.", { days: W.days })}</p></details>`;

// T-shirt / cap: the winner tells us size and shipping address once (spins/{id}.ship, firestore.rules)
// the text under a won prize; a yearly payer's free month extends the membership instead of a refund (Dragan 16.12.2026)
// wins from before 19.12.2026 keep the rule they were won with (wonBefore)
const before = x => x.spun && x.spunAt?.toDate && x.spunAt.toDate().toISOString() < NEXT_MONTH_FROM;
const wonText = (x, p, credit) => credit && VALUE[x.prize] && !x.claim && !x.payout ? t("This voucher is in your credit for the ISR Shop: choose “Pay with my credit” when you order.") : x.prize === "residency" && x.yearly ? t("Your next month of residency is on us: your yearly membership is extended by one month. Nothing to do for you.") : t(before(x) && p.wonBefore || p.won);
// €10 / €15 shop voucher: ISR enters the code in the admin tab (spins/{id}.code), the winner sees it here with a link to the shop
export const VALUE = { shop: 10, shop15: 15, shop5: 5, shop10: 10 }; // € (wheel.json keys; shop5 / shop10 since 17.12.2026, the others for earlier wins)
const eur = n => Number(n).toLocaleString(LOC, { style: "currency", currency: "EUR" });
// Dragan 16.12.2026: our own ISR voucher; the winner orders anything in the shop, enters order number, total and PayPal
// address (spins/{id}.claim, once, firestore.rules) and scripts/shop_voucher.py refunds up to the voucher's value by PayPal.
// where the mini shop is open the vouchers are credit there (resident/merch.js)
function codeHTML(x, credit) {
  if (!VALUE[x.prize] || (credit && !x.claim && !x.payout)) return "";
  const code = x.code || "ISR-" + x.id.slice(0, 6).toUpperCase(), shop = esc(window.ISR_SHOP_URL || "https://ibizastardustradio.myspreadshop.net/");
  let h = `<div class="small">${t("Your voucher code: {code}", { code: `<b>${esc(code)}</b>` })} · <a href="${shop}" target="_blank" rel="noopener">${t("Go to the shop")}</a></div>`;
  const c = x.claim, p = x.payout;
  if (p && p.amount) return h + `<div class="small mute">${esc(t("Refunded: {amount} sent to your PayPal ({email}) ✓", { amount: eur(p.amount), email: c?.paypal || "" }))}</div>`;
  if (c) return h + `<div class="small mute">${esc(t("Thanks! We'll send {amount} to your PayPal ({email}) within a few hours.", { amount: eur(Math.min(VALUE[x.prize], c.total)), email: c.paypal }))}</div>`;
  return h + `<form class="shipform" data-claim="${esc(x.id)}">
    <label>${t("Order number")}</label><input name="order" maxlength="40" autocomplete="off">
    <label>${t("Order total in € (incl. shipping)")}</label><input name="total" inputmode="decimal" maxlength="10">
    <label>${t("Your PayPal email")}</label><input name="paypal" type="email" maxlength="120" autocomplete="email">
    <div class="actions"><button class="btn">${t("Request my refund")}</button></div><p class="msg"></p></form>`;
}
function shipHTML(x) {
  const p = P[x.prize];
  if (!p.ship) return "";
  if (x.ship) return `<div class="small mute">${esc(t("Thanks! We'll send it to: {addr}", { addr: [x.ship.size, x.ship.name, x.ship.address].filter(Boolean).join(" · ") }))}</div>`;
  return `<form class="shipform" data-ship="${esc(x.id)}">${p.sizes ? `<label>${t("Size")}</label><select name="size"><option value=""></option>${p.sizes.map(z => `<option>${esc(z)}</option>`).join("")}</select>` : ""}
    <label>${t("Name")}</label><input name="name" autocomplete="name" maxlength="120">
    <label>${t("Shipping address (street, postcode, city, country)")}</label><textarea name="address" rows="3" maxlength="600" autocomplete="street-address"></textarea>
    <div class="actions"><button class="btn">${t("Send")}</button></div><p class="msg"></p></form>`;
}
// test: the admin tab "Glücksrad" shows the same wheel with test tickets (test: true) only for the admin's own login.
// Residents see nothing while wheel.json has live: false.
export function watchWheel(me, onBonus, card = $("#wheelCard"), test = false, shopTest = false) {
  if (!test && !W.live) return () => {};
  let busy = false, list = [], drag = null, rot = 0, justWon = false, credit = false;
  // the day of the next spin (Dragan 19.12.2026), from the server: next Patreon charge + 7 days (scripts/prize_wheel.py)
  const nextSpin = () => {
    const d = list.filter(x => !!x.test === test && x.nextSpin).sort((a, b) => a.month < b.month ? 1 : -1)[0]?.nextSpin;
    return d ? new Date(d + "T12:00:00Z").toLocaleDateString(LOC, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }) : "";
  };
  const draw = () => {
    if (busy || drag) return;
    rot = 0;
    const now = Date.now(), open = list.filter(x => !!x.test === test).filter(x => !x.spun && ts(x.until) > now).sort((a, b) => a.charge < b.charge ? -1 : 1)[0];
    const won = list.filter(x => !!x.test === test && x.spun && P[x.prize] && x.prize !== "none").sort((a, b) => a.charge < b.charge ? 1 : -1).slice(0, 6);
    card.classList.toggle("hidden", !test && !open && !won.length);
    if (!open && !won.length) { card.innerHTML = test ? '<p class="mute small">No test spin yet. Tap "Test-Dreh anlegen".</p>' : ""; return; }
    // the won prizes are folded up (Dragan 22.12.2026); right after a win they open once, and a redraw keeps them as they are
    const showWon = justWon || !!card.querySelector("#wheelWon")?.open;
    justWon = false;
    card.innerHTML = `<h2>🎡 ${t("Prize wheel")}${test ? " · TEST" : ""}</h2>` + (open
      ? `<p>${t("Your spin for this month is ready!")}</p>
         <div class="wheelbox" data-spin="${esc(open.id)}" tabindex="0" role="button" aria-label="${esc(t("Spin the wheel"))}">${svg()}${hub()}</div>
         <p class="mute small wheelhint">👆 ${t("Swipe the wheel to spin it!")}</p><p class="msg" id="spinMsg"></p>`
      : `<p class="mute small">${nextSpin() ? t("Your next spin comes by {date} at the latest.", { date: nextSpin() }) : t("Your next spin comes next month.")}</p>`)
      + (won.length ? `<details id="wheelWon"${showWon ? " open" : ""}><summary><h3>${t("Your prizes")} <span class="mute small">(${won.length})</span></h3></summary><ul class="list">${won.map(x => `<li><b>${esc(t(P[x.prize].label))}</b> <span class="mute small">· ${esc(fmt(x.charge))}${x.status === "done" ? " · " + t("done ✓") : ""}</span><div class="small">${esc(wonText(x, P[x.prize], credit))}</div>${codeHTML(x, credit)}${shipHTML(x)}</li>`).join("")}</ul></details>` : "")
      + odds();
  };
  if (!test) fsM.getDoc(fsM.doc(db, "public", "merchShop")).then(d => { credit = d.exists() && !!(d.data().open || shopTest); if (credit && list.length) draw(); }).catch(() => {});
  card.onsubmit = async e => {
    const cf = e.target.closest("[data-claim]");
    if (cf) { // shop voucher: order number, total, PayPal address (once)
      e.preventDefault();
      const v = k => (cf.elements[k]?.value || "").trim(), msg = cf.querySelector(".msg");
      const total = Math.round(parseFloat(v("total").replace(",", ".")) * 100) / 100;
      const claim = { order: v("order").slice(0, 40), total, paypal: v("paypal").slice(0, 120) };
      if (!claim.order || !(total > 0 && total < 10000) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(claim.paypal)) { msg.textContent = t("Please fill in all fields."); msg.className = "msg err"; return; }
      cf.querySelector("button").disabled = true;
      try { await fsM.updateDoc(fsM.doc(db, "spins", cf.dataset.claim), { claim, claimAt: fsM.serverTimestamp() }); }
      catch (err) { cf.querySelector("button").disabled = false; msg.textContent = niceError(err); msg.className = "msg err"; }
      return;
    }
    const f = e.target.closest("[data-ship]");
    if (!f) return;
    e.preventDefault();
    const v = k => (f.elements[k]?.value || "").trim(), msg = f.querySelector(".msg");
    const ship = { name: v("name").slice(0, 120), address: v("address").slice(0, 600), ...(f.elements.size ? { size: v("size") } : {}) };
    if (!ship.name || !ship.address || (f.elements.size && !ship.size)) { msg.textContent = t("Please fill in all fields."); msg.className = "msg err"; return; }
    f.querySelector("button").disabled = true;
    try { await fsM.updateDoc(fsM.doc(db, "spins", f.dataset.ship), { ship, shipAt: fsM.serverTimestamp() }); }
    catch (err) { f.querySelector("button").disabled = false; msg.textContent = niceError(err); msg.className = "msg err"; }
  };
  // spinning by hand (Dragan 15.12.2026): the DJ grabs the wheel and swipes it round; a strong enough swipe sets it
  // spinning in that direction and it stops on the prize the server already drew. Enter / space spins it too.
  const angle = (box, e) => { const r = box.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI; };
  const setRot = (g, deg, ms = 0, ease = "") => { g.style.transformOrigin = "160px 160px"; g.style.transition = ms ? `transform ${ms}ms ${ease}` : "none"; g.style.transform = `rotate(${deg}deg)`; };
  async function spin(box, dir, speed) {
    const x = list.find(y => y.id === box.dataset.spin), p = x && P[x.prize], msg = card.querySelector("#spinMsg");
    if (!p || busy) return;
    audio(); loadApplause();
    busy = true; box.style.pointerEvents = "none"; card.querySelector(".wheelhint")?.remove();
    try {
      await fsM.updateDoc(fsM.doc(db, "spins", x.id), { spun: true, spunAt: fsM.serverTimestamp() });
    } catch (err) { busy = false; box.style.pointerEvents = ""; msg.textContent = niceError(err); msg.className = "msg err"; return; }
    if (!test) window.plausible?.("Prize wheel spin", { props: { prize: x.prize } });
    const hits = segs().filter(y => y.key === x.prize), s = hits[Math.floor(Math.random() * hits.length)], at = s.from + (s.to - s.from) * (0.2 + Math.random() * 0.6);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches, turns = Math.min(9, 4 + Math.round(speed * 2));
    // end so that the field "at" is under the pointer at the top, after a few full turns in the swipe's direction
    const base = (((-at - rot) % 360) + 360) % 360, end = rot + (dir > 0 ? base + 360 * turns : base - 360 * (turns + 1));
    const ms = reduce ? 0 : 4500 + turns * 250;
    const g = box.querySelector("#wheelRot"), tk = ticker(), stopAt = performance.now() + ms + 100;
    let prev = rot, acc = rot;
    setRot(g, end, ms, "cubic-bezier(.08,.75,.12,1)"); rot = end;
    // follow the real angle of the spinning wheel and tick on every field border
    const follow = () => {
      try { const m = new DOMMatrix(getComputedStyle(g).transform), a = Math.atan2(m.b, m.a) * 180 / Math.PI;
        let d = a - (((prev % 360) + 540) % 360 - 180); if (d > 180) d -= 360; if (d < -180) d += 360; acc += d; prev = acc; tk(acc); } catch { return; }
      if (performance.now() < stopAt) requestAnimationFrame(follow);
    };
    if (ms) requestAnimationFrame(follow);
    setTimeout(() => {
      if (x.prize === "none") { // blank (Dragan 16.12.2026): no confetti, no applause
        msg.innerHTML = `<b>${esc(t(p.label))}</b><br>${esc(t(p.won))}`; msg.className = "msg";
      } else {
        msg.innerHTML = `<b>🎉 ${t("You won: {prize}!", { prize: esc(t(p.label)) })}</b><br>${esc(wonText(x, p))}`; msg.className = "msg ok";
        if (!reduce) confetti();
        applause();
      }
      justWon = x.prize !== "none";
      setTimeout(() => { busy = false; draw(); }, 7000);
    }, ms + 150);
  }
  card.onpointerdown = e => {
    const box = e.target.closest("[data-spin]");
    if (!box || busy) return;
    e.preventDefault(); box.setPointerCapture?.(e.pointerId); audio();
    const a = angle(box, e);
    drag = { box, last: a, t: performance.now(), v: 0, tk: ticker() }; drag.tk(rot);
  };
  card.onpointermove = e => {
    if (!drag) return;
    const a = angle(drag.box, e), now = performance.now();
    let d = a - drag.last; if (d > 180) d -= 360; if (d < -180) d += 360;
    const dt = Math.max(1, now - drag.t);
    drag.v = 0.6 * drag.v + 0.4 * (d / dt); // degrees per ms, smoothed
    rot += d; drag.last = a; drag.t = now;
    setRot(drag.box.querySelector("#wheelRot"), rot); drag.tk(rot);
  };
  // unlock sound on any tap or key in the card, so Chrome (which needs a finished touch) has it ready for the spin
  ["touchend", "pointerup", "keydown"].forEach(ev => card.addEventListener(ev, () => { if (card.querySelector("[data-spin]")) audio(); }, { capture: true }));
  card.onpointerup = card.onpointercancel = e => {
    if (!drag) return;
    const { box, v, t: last } = drag; drag = null;
    const speed = performance.now() - last > 120 ? 0 : Math.abs(v);
    if (speed >= 0.25) return spin(box, Math.sign(v), speed);
    const msg = card.querySelector("#spinMsg");
    if (msg) { msg.textContent = t("Give it a bit more swing!"); msg.className = "msg"; }
  };
  card.onkeydown = e => {
    const box = e.target.closest("[data-spin]");
    if (box && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); spin(box, 1, 1); }
  };
  return fsM.onSnapshot(fsM.query(fsM.collection(db, "spins"), fsM.where("uid", "==", me.uid)), s => {
    list = s.docs.map(d => ({ id: d.id, ...d.data() }));
    // extra slots won (Dragan 18.12.2026: a credit that never expires): the months they were won in, resident/app.js
    // counts what is left after bookings above the tier's limit
    // won from 19.12.2026 on: usable from the month after the win (Dragan: all prizes but the shop vouchers)
    onBonus(list.filter(x => !x.test && x.spun && x.prize === "slot").map(x => {
      const at = (x.spunAt?.toDate?.() || new Date()).toISOString();
      return at >= NEXT_MONTH_FROM ? nextMonth(at.slice(0, 7)) : (x.bonusMonth || at.slice(0, 7));
    }));
    draw();
  }, () => card.classList.add("hidden"));
}

// confetti firework after a win: a few bursts of gold, black and white confetti over the whole page, gone after ~4 s
// wheel sound (Dragan 15.12.2026): the typical clack of the pointer, one tick per field, slowing down with the wheel.
// Made with Web Audio (no file to load). iPhones only allow sound after a touch, so audio() runs in the touch handlers.
let AC = null, NOISE = null;
// Dragan 16.12.2026 (no sound in Chrome): Chrome only unlocks sound when the finger is lifted (touchend / pointerup), not on
// touch-down, so audio() also runs on every release and key press. On iPhones the ring/silent switch mutes web sound unless
// the page asks for "playback" (iOS 17+), so the wheel does that, like a video or music player would.
function audio() {
  try {
    if (navigator.audioSession && navigator.audioSession.type !== "playback") navigator.audioSession.type = "playback";
  } catch { /* older browsers */ }
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state !== "running") AC.resume();
    const b = AC.createBuffer(1, 1, 22050), src = AC.createBufferSource(); src.buffer = b; src.connect(AC.destination); src.start(0);
  } catch { AC = null; }
  return AC;
}
function tick(vol = 0.5) {
  if (AC && AC.state === "suspended") AC.resume();
  if (!AC || AC.state !== "running") return;
  const n = Math.floor(AC.sampleRate * 0.03);
  if (!NOISE) { NOISE = AC.createBuffer(1, n, AC.sampleRate); const d = NOISE.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 6); }
  const t0 = AC.currentTime, src = AC.createBufferSource(), bp = AC.createBiquadFilter(), g = AC.createGain();
  src.buffer = NOISE; bp.type = "bandpass"; bp.frequency.value = 2600; bp.Q.value = 1.2;
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.03);
  src.connect(bp).connect(g).connect(AC.destination); src.start(t0);
  // a short wooden "knock" under the click
  const o = AC.createOscillator(), og = AC.createGain(); o.type = "triangle"; o.frequency.setValueAtTime(900, t0); o.frequency.exponentialRampToValueAtTime(400, t0 + 0.025);
  og.gain.setValueAtTime(vol * 0.35, t0); og.gain.exponentialRampToValueAtTime(0.001, t0 + 0.03); o.connect(og).connect(AC.destination); o.start(t0); o.stop(t0 + 0.04);
}
// applause after a win (Dragan 15.12.2026): a real recording, "Applause ii" by thore, Wikimedia Commons, public domain,
// cut to 4.5 s (sounds/applause.mp3). Loaded when the wheel starts turning, played with the audio unlocked by the swipe.
let CLAP = null;
function loadApplause() {
  if (CLAP || !AC) return;
  CLAP = fetch(new URL("../sounds/applause.mp3", import.meta.url)).then(r => r.arrayBuffer()).then(b => new Promise((ok, no) => AC.decodeAudioData(b, ok, no))).catch(() => null);
}
async function applause() {
  if (!AC || AC.state !== "running" || !CLAP) return;
  const buf = await CLAP; if (!buf) return;
  const src = AC.createBufferSource(), g = AC.createGain(); src.buffer = buf; g.gain.value = 0.9; src.connect(g).connect(AC.destination); src.start();
}
// one tick each time a field border passes the pointer
function ticker() {
  let last = null, at = 0;
  return deg => { const f = 360 / Math.max(1, segs().length), i = Math.floor(deg / f), now = performance.now();
    if (last !== null && i !== last && now - at > 22) { tick(); at = now; } last = i; };
}
function confetti() {
  const c = document.createElement("canvas"), x = c.getContext("2d"), dpr = Math.min(2, devicePixelRatio || 1);
  Object.assign(c.style, { position: "fixed", inset: "0", width: "100vw", height: "100vh", pointerEvents: "none", zIndex: 9999 });
  const W = c.width = innerWidth * dpr, H = c.height = innerHeight * dpr;
  document.body.appendChild(c);
  const cols = ["#f8b030", "#ffd36b", "#1c1c1e", "#ffffff", "#f6e7c8", "#e0342b"], parts = [];
  const burst = (cx, cy, n) => { for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, sp = (4 + Math.random() * 9) * dpr;
    parts.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 4 * dpr, s: (4 + Math.random() * 5) * dpr, r: Math.random() * 6, vr: Math.random() * .3 - .15, c: cols[i % cols.length], life: 1 }); } };
  [[.5, .35, 0], [.25, .3, 350], [.75, .3, 650], [.5, .2, 1000], [.3, .45, 1300], [.7, .45, 1500]].forEach(([fx, fy, d]) => setTimeout(() => burst(W * fx, H * fy, 90), d));
  const t0 = performance.now();
  (function frame(now) {
    x.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.vy += .25 * dpr; p.vx *= .99; p.vy *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life -= .006;
      x.save(); x.globalAlpha = Math.max(0, p.life); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c;
      if (p.c === "#ffffff") { x.strokeStyle = "#1c1c1e"; x.lineWidth = dpr * .5; x.strokeRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); }
      x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); x.restore();
    }
    if (now - t0 < 4500) requestAnimationFrame(frame); else c.remove();
  })(t0);
}
