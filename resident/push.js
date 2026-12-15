// Tab "Push Message" (Dragan, 15.12.2026): the resident books a push message to all listeners of the ISR app (iOS and
// Android) for one of their coming shows. Shows come from upcoming.json (= Google Calendar, rebuilt every hour), the text
// is sent exactly as written (max 140 characters). Payment: PayPal (€12, custom_id "push:" + booking id), or a push won on
// the prize wheel. scripts/paypal_push.py checks the payment and mails ISR, who schedules it in the Radio King app for the
// show start. One booking per show: pushes/<slug>_<YYYYMMDDHH> (firestore.rules).
import { db, fsM, $, esc } from "../portal/fb.js";
import { t, LOC, PAYPAL_LOCALE } from "./i18n.js?v=13";

const PRICE = "12.00";       // scripts/paypal_push.py PRICE
const MAX = 140;             // Radio King: message max 140 characters
const LEAD = 2 * 3600e3;     // a show must be at least 2 hours away (the push is scheduled by hand in the half-hourly round)
const pid = (slug, start) => `${slug}_${start.slice(0, 13).replace(/[-T]/g, "")}`;
const eur = x => new Intl.NumberFormat(LOC, { style: "currency", currency: "EUR" }).format(x);
// "2026-12-26T19:00:00+01:00" is already Ibiza time: day from the date part, hours from the time part
const showLabel = x => new Date(x.start.slice(0, 10) + "T12:00:00Z").toLocaleDateString(LOC, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" })
  + ` · ${x.start.slice(11, 16)} – ${x.end.slice(11, 16)} ${t("(Ibiza time)")}`;

const dayTime = start => new Date(start.slice(0, 10) + "T12:00:00Z").toLocaleDateString(LOC, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" })
  + ` · ${start.slice(11, 16)} ${t("(Ibiza time)")}`;

// the resident's coming shows: upcoming.json (calendar, hourly) plus the live list of Book Your Slot (own bookings,
// Koalendar bookings and fixed slots, resident/app.js showMine), so a show booked a minute ago can get a push too
let BOOKED = [], redraw = () => {};
const ibizaOffset = (date, hour) => {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Madrid", timeZoneName: "longOffset" }).formatToParts(new Date(`${date}T${String(hour).padStart(2, "0")}:00:00Z`));
  const o = (p.find(x => x.type === "timeZoneName") || {}).value || "GMT+01:00"; return o === "GMT" ? "+00:00" : o.slice(3);
};
const iso = (date, hour) => `${date}T${String(hour % 24).padStart(2, "0")}:00:00${ibizaOffset(date, hour)}`;
function shows() {
  const all = new Map(SHOWS.map(x => [x.start.slice(0, 13), x]));
  const inside = start => SHOWS.some(x => x.start < start && start < x.end && new Date(x.start) < new Date(start) && new Date(start) < new Date(x.end));
  for (const b of BOOKED) {
    const start = iso(b.date, +b.hour);
    if (inside(start)) continue; // 2nd hour of a longer show
    if (!all.has(start.slice(0, 13))) all.set(start.slice(0, 13), { start, end: `${b.date}T${String((+b.hour + 1) % 24).padStart(2, "0")}:00:00` });
  }
  return [...all.values()].sort((a, b) => a.start < b.start ? -1 : 1);
}
export function setBooked(list) { BOOKED = list || []; redraw(); }

let started = false, loaded = false, SHOWS = [], MINE = [], PRIZES = [], ppReady = null, conf = null;

export function startPush(me, acc, unsub, booked) {
  if (booked) BOOKED = booked;
  if (started) return; started = true;
  const box = $("#pushBook"), msg = $("#pushMsg");
  const say = (s, k) => { msg.textContent = s; msg.className = "msg " + (k || ""); };
  // own bookings, live
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "pushes"), fsM.where("uid", "==", me.uid)), s => {
    MINE = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.start < b.start ? -1 : 1);
    drawList(); drawForm();
  }, () => {}));
  // pushes won on the prize wheel and not used yet
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "spins"), fsM.where("uid", "==", me.uid)), s => {
    PRIZES = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(x => x.prize === "push" && x.spun && x.status !== "done" && !x.pushId && !x.test);
    drawForm();
  }, () => {}));
  fetch("../upcoming.json", { cache: "no-store" }).then(r => r.json()).then(u => { SHOWS = u[acc.slug] || []; loaded = true; drawForm(); })
    .catch(() => { SHOWS = []; loaded = true; drawForm(); });

  function drawList() {
    const l = MINE.filter(x => x.status !== "new" || x.order || x.spin);
    $("#pushList").innerHTML = l.map(x => {
      const st = x.status === "scheduled" ? `<span class="pill done">${t("Scheduled ✓")}</span>`
        : x.status === "paid" ? `<span class="pill done">${t("Booked ✓")}</span>`
        : x.problem ? `<span class="pill late">${t("Payment not found")}</span>` : `<span class="pill new">${t("Checking payment…")}</span>`;
      return `<li><b>${esc(dayTime(x.start))}</b> ${st}
        <div class="small" style="white-space:pre-wrap">${esc(x.text)}</div>
        ${x.problem ? `<div class="mute small">${t("Please write to residents@ibizastardustradio.com with this id: {id}", { id: x.order || x.id })}</div>`
          : x.status === "new" ? "" : `<div class="mute small">${t("Goes out to all app listeners when your show starts.")}</div>`}</li>`;
    }).join("") || `<li class="mute">${t("No push messages booked yet.")}</li>`;
  }

  function drawForm() {
    if (!loaded) return;
    const taken = new Set(MINE.filter(x => x.status !== "new" || x.order || x.spin).map(x => x.start.slice(0, 13)));
    const open = shows().filter(x => new Date(x.start) - Date.now() > LEAD && !taken.has(x.start.slice(0, 13)));
    const opts = `<option value="">${t("Choose your show…")}</option>` + open.map(x => `<option value="${esc(x.start)}">${esc(showLabel(x))}</option>`).join("");
    if ($("#pushShow")) { // keep what the DJ already typed, only refresh the choices
      const cur = $("#pushShow").value;
      $("#pushShow").innerHTML = opts;
      if (open.some(x => x.start === cur)) $("#pushShow").value = cur;
    } else {
      box.innerHTML = `<p class="latebox hidden" id="pushNone"></p>
      <label for="pushShow">${t("Your show")}</label>
      <select id="pushShow">${opts}</select>
      <label for="pushText">${t("Your message (max. 140 characters)")}</label>
      <p class="mute small hint">${t("We send it exactly as you write it. Tip: say who you are and what your listeners can expect.")}</p>
      <textarea id="pushText" maxlength="${MAX}" rows="3"></textarea>
      <p class="mute small" id="pushCount"></p>
      <div id="pushPay">
      <div id="pushFree" class="hidden"><p><b>${t("You won a free push message on the prize wheel!")}</b></p>
        <div class="actions"><button type="button" class="btn" id="pushFreeBtn">${t("Use my free push message")}</button></div></div>
      <table class="small" style="max-width:360px;width:100%;margin-top:12px;border-collapse:collapse"><tr style="font-weight:700"><td style="padding:3px 0">${t("Price per push message")}</td><td style="text-align:right">${eur(+PRICE)}</td></tr></table>
      <div id="pushPP" style="max-width:360px;margin-top:12px"></div></div>`;
      const cnt = () => { $("#pushCount").textContent = `${$("#pushText").value.length} / ${MAX}`; };
      $("#pushText").addEventListener("input", cnt); cnt();
      $("#pushFreeBtn").addEventListener("click", async () => {
        const b = await draft({ spin: PRIZES[0]?.id }); if (!b) return;
        say(t("Thanks! Your push message is booked."), "ok"); reset();
      });
      paypalButtons();
    }
    // no coming show yet: the form stays visible, only paying waits until there is a show to pick
    $("#pushNone").textContent = open.length ? "" : t("No coming show without a push message. Book a slot first: new bookings show up here within an hour.");
    $("#pushNone").classList.toggle("hidden", !!open.length);
    $("#pushPay").classList.toggle("hidden", !open.length);
    $("#pushFree").classList.toggle("hidden", !PRIZES.length);
  }
  redraw = drawForm;

  const reset = () => { $("#pushText").value = ""; $("#pushText").dispatchEvent(new Event("input")); $("#pushShow").value = ""; };

  // writes pushes/<id> before paying (status "new"); extra = { order } after PayPal or { spin } for a prize
  async function draft(extra = {}) {
    const start = $("#pushShow").value, text = $("#pushText").value;
    if (!start) { say(t("Please choose your show."), "err"); return null; }
    if (!text.trim()) { say(t("Please write your message."), "err"); return null; }
    say("");
    const id = pid(acc.slug, start), data = { uid: me.uid, slug: acc.slug, name: acc.name, start, text, status: "new", t: fsM.serverTimestamp() };
    for (const [k, v] of Object.entries(extra)) if (v) data[k] = v;
    try { await fsM.setDoc(fsM.doc(db, "pushes", id), data); return id; }
    catch (err) { say(t("This show already has a push message."), "err"); return null; }
  }

  async function paypalButtons() {
    try {
      conf = conf || await fsM.getDoc(fsM.doc(db, "public", "paypalArchive")).then(d => d.data() || {});
      if (!conf.clientId) { $("#pushPP").innerHTML = `<p class="mute small">${t("Booking opens in a few minutes. Please try again later.")}</p>`; return; }
      // own namespace: the show archive tab loads PayPal with subscription settings
      ppReady = ppReady || new Promise((ok, bad) => { const sc = document.createElement("script"); sc.onload = ok; sc.onerror = bad;
        sc.dataset.namespace = "paypalPush";
        sc.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(conf.clientId)}&intent=capture&currency=EUR${PAYPAL_LOCALE ? "&locale=" + PAYPAL_LOCALE : ""}`;
        document.head.appendChild(sc); });
      await ppReady;
      let id = null;
      window.paypalPush.Buttons({
        style: { shape: "pill", label: "pay" },
        onClick: async (data, actions) => { id = await draft(); return id ? actions.resolve() : actions.reject(); },
        createOrder: (data, actions) => actions.order.create({
          purchase_units: [{ custom_id: "push:" + id, description: "ISR push message", amount: { currency_code: "EUR", value: PRICE } }],
          application_context: { shipping_preference: "NO_SHIPPING", brand_name: "Ibiza Stardust Radio" } }),
        onApprove: async (data, actions) => {
          try { await actions.order.capture(); } catch (e) { say(t("PayPal could not start. Please try again later."), "err"); return; }
          try {
            await fsM.updateDoc(fsM.doc(db, "pushes", id), { order: data.orderID, t: fsM.serverTimestamp() });
            say(t("Thanks! Your push message is booked. We are checking your payment, this takes a few minutes."), "ok"); reset();
          } catch (err) { say(t("Payment done, but we couldn't save it. Please write to residents@ibizastardustradio.com with this id: {id}", { id: data.orderID }), "err"); }
        },
        onCancel: () => { if (id) fsM.deleteDoc(fsM.doc(db, "pushes", id)).catch(() => {}); },
        onError: () => say(t("PayPal could not start. Please try again later."), "err")
      }).render("#pushPP");
    } catch (err) { $("#pushPP").innerHTML = `<p class="mute small">${t("Could not load right now. Please try again later.")}</p>`; }
  }
}

export function stopPush() { started = loaded = false; redraw = () => {}; BOOKED = []; SHOWS = []; MINE = []; PRIZES = []; }
