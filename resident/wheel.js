// Prize wheel (Dragan, 12./13.12.2026): one spin a month for every DJ with a login (monthly Patreon payers right after their
// payment, everyone else on the 1st; payment is never mentioned). The prize was already drawn on the server (scripts/prize_wheel.py, odds in wheel.json); the wheel only turns to it. Spinning = spun: true on the
// own ticket (firestore.rules, spins/{id}), allowed once and only while the ticket is valid.
import { db, fsM, $, esc, niceError } from "../portal/fb.js";
import { t, LOC } from "./i18n.js?v=8";

const W = await fetch("../wheel.json", { cache: "no-store" }).then(r => r.json());
const P = Object.fromEntries(W.prizes.map(p => [p.key, p]));
const fmt = s => new Date(s + "T12:00:00Z").toLocaleDateString(LOC, { timeZone: "UTC", day: "numeric", month: "long" });
const ts = t => t?.toDate ? t.toDate() : new Date(t || 0);

// the wheel's fields (wheel.json "fields"), all the same size, first one at the top (pointer). Dragan 15.12.2026:
// 15 fields, 1 free residency month and 7 Show Archive / 7 push messages alternating. The chances come only from "odds".
const LIVE = W.prizes.filter(p => p.odds > 0);
const COLORS = { residency: { color: "#f8b030", ink: "#1c1c1e" }, push: { color: "#1c1c1e", ink: "#f8b030" },
  slot: { color: "#ffffff", ink: "#1c1c1e" }, archive: { color: "#f6e7c8", ink: "#1c1c1e" }, other: { color: "#d9d4cc", ink: "#1c1c1e" } };
function segs() {
  const keys = (W.fields || LIVE.map(p => p.key)).filter(k => P[k]), w = 360 / keys.length;
  // colours (Dragan 15.12.2026): one colour per prize from the logo (black, gold, white, cream), the free month gold; extra slot white (Dragan 15.12.).
  // Kept here, not in wheel.json, so a cached page never mixes old colours with new fields.
  return keys.map((k, i) => ({ ...P[k], from: i * w, to: (i + 1) * w, ...(COLORS[k] || COLORS.other) }));
}
function svg() {
  const r = 150, c = 160, pt = deg => [c + r * Math.sin(deg * Math.PI / 180), c - r * Math.cos(deg * Math.PI / 180)];
  return `<svg viewBox="0 0 320 320" class="wheel" id="wheelSvg" aria-hidden="true"><g id="wheelRot">${segs().map(s => {
    const [x1, y1] = pt(s.from), [x2, y2] = pt(s.to), mid = (s.from + s.to) / 2, big = s.to - s.from > 180 ? 1 : 0;
    const label = `<text transform="rotate(${mid} ${c} ${c}) translate(${c} ${c - r * .6}) rotate(90)" text-anchor="middle" dominant-baseline="middle"${s.ink ? ` style="fill:${esc(s.ink)}"` : ""}>${esc(t(s.short || s.label))}</text>`;
    return `<path d="M${c},${c} L${x1},${y1} A${r},${r} 0 ${big} 1 ${x2},${y2} Z" fill="${esc(s.color)}" stroke="#f8b030" stroke-width="1.5"/>${label}`;
  }).join("")}<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="#1c1c1e" stroke-width="3"/><circle cx="${c}" cy="${c}" r="26" fill="#f8b030" stroke="#1c1c1e" stroke-width="3"/></g><path d="M${c - 12},4 L${c + 12},4 L${c},30 Z" fill="#f8b030" stroke="#1c1c1e" stroke-width="2"/></svg>`;
}
const odds = () => `<details class="small"><summary class="mute">${t("Prizes and chances")}</summary><ul class="odds">${LIVE.map(p =>
  `<li><span class="dot" style="background:${esc((COLORS[p.key] || COLORS.other).color)}"></span>${esc(t(p.label))} · ${p.odds} %</li>`).join("")}</ul>
  <p class="mute small">${t("The prize is drawn by our server, the wheel only shows it. One spin a month for every DJ with a Mission Control login. Spin within {days} days. Prizes can't be swapped or paid out in cash. Prizes and chances can change for future spins.", { days: W.days })}</p></details>`;

// T-shirt / cap: the winner tells us size and shipping address once (spins/{id}.ship, firestore.rules)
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
export function watchWheel(me, onBonus, card = $("#wheelCard"), test = false) {
  if (!test && !W.live) return () => {};
  let busy = false, list = [];
  const draw = () => {
    if (busy) return;
    const now = Date.now(), open = list.filter(x => !!x.test === test).filter(x => !x.spun && ts(x.until) > now).sort((a, b) => a.charge < b.charge ? -1 : 1)[0];
    const won = list.filter(x => !!x.test === test && x.spun && P[x.prize]).sort((a, b) => a.charge < b.charge ? 1 : -1).slice(0, 6);
    card.classList.toggle("hidden", !test && !open && !won.length);
    if (!open && !won.length) { card.innerHTML = test ? '<p class="mute small">No test spin yet. Tap "Test-Dreh anlegen".</p>' : ""; return; }
    card.innerHTML = `<h2>🎡 ${t("Prize wheel")}${test ? " · TEST" : ""}</h2>` + (open
      ? `<p>${t("Your spin for this month is ready! Every spin wins something.")}</p>
         <div class="wheelbox">${svg()}</div><div class="actions"><button class="btn" id="spinBtn" data-spin="${esc(open.id)}">${t("Spin the wheel")}</button></div><p class="msg" id="spinMsg"></p>`
      : `<p class="mute small">${t("Your next spin comes next month.")}</p>`)
      + (won.length ? `<h3>${t("Your prizes")}</h3><ul class="list">${won.map(x => `<li><b>${esc(t(P[x.prize].label))}</b> <span class="mute small">· ${esc(fmt(x.charge))}${x.status === "done" ? " · " + t("done ✓") : ""}</span><div class="small">${esc(t(P[x.prize].won))}</div>${shipHTML(x)}</li>`).join("")}</ul>` : "")
      + odds();
  };
  card.onsubmit = async e => {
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
  card.onclick = async e => {
    const b = e.target.closest("[data-spin]");
    if (!b || busy) return;
    const x = list.find(y => y.id === b.dataset.spin), p = x && P[x.prize];
    if (!p) return;
    busy = true; b.disabled = true;
    try {
      await fsM.updateDoc(fsM.doc(db, "spins", x.id), { spun: true, spunAt: fsM.serverTimestamp() });
    } catch (err) { busy = false; b.disabled = false; card.querySelector("#spinMsg").textContent = niceError(err); card.querySelector("#spinMsg").className = "msg err"; return; }
    if (!test) window.plausible?.("Prize wheel spin", { props: { prize: x.prize } });
    const hits = segs().filter(y => y.key === x.prize), s = hits[Math.floor(Math.random() * hits.length)], w = s.to - s.from, at = s.from + w * (0.2 + Math.random() * 0.6);
    const g = card.querySelector("#wheelRot"), reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    g.style.transformOrigin = "160px 160px";
    g.style.transition = reduce ? "none" : "transform 5.5s cubic-bezier(.12,.7,.15,1)";
    g.style.transform = `rotate(${360 * 6 - at}deg)`;
    setTimeout(() => {
      card.querySelector("#spinMsg").innerHTML = `<b>🎉 ${t("You won: {prize}!", { prize: esc(t(p.label)) })}</b><br>${esc(t(p.won))}`; card.querySelector("#spinMsg").className = "msg ok";
      b.remove();
      setTimeout(() => { busy = false; draw(); }, 6000);
    }, reduce ? 50 : 5700);
  };
  return fsM.onSnapshot(fsM.query(fsM.collection(db, "spins"), fsM.where("uid", "==", me.uid)), s => {
    list = s.docs.map(d => ({ id: d.id, ...d.data() }));
    const bonus = {};
    list.filter(x => !x.test && x.spun && x.prize === "slot" && x.bonusMonth).forEach(x => { bonus[x.bonusMonth] = (bonus[x.bonusMonth] || 0) + 1; });
    onBonus(bonus); draw();
  }, () => card.classList.add("hidden"));
}
