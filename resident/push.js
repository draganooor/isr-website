// Tab "Push Message" (Dragan, 15.12.2026): the resident books a push message to all listeners of the ISR app (iOS and
// Android) for one of their coming shows. The text is sent exactly as written (max 140 characters).
// Credits (Dragan, 15.12.2026): the resident buys 1 push or a pack of 10 with PayPal (pushBuys/{id}, custom_id
// "pushbuy:" + id); a push won on the prize wheel is one extra "free credit". Booking a push uses 1 credit
// (pushes/<slug>_<YYYYMMDDHH>, credit: true). scripts/paypal_push.py checks the payments, keeps the balance in
// pushCredits/{uid} (paid / free left) and mails ISR, who schedules the push in the Radio King app for the show start.
// Guest DJs (Dragan, 16.12.2026): no credits, every push is a one-time PayPal payment of the 1-push price
// (pushes/<slug>_<YYYYMMDDHH> with the PayPal order, custom_id "push:" + id, checked by scripts/paypal_push.py).
import { db, fsM, $, esc } from "../portal/fb.js";
import { t, LOC, PAYPAL_LOCALE } from "./i18n.js?v=92";

const PACKS = { 1: "11.90", 10: "99.00" }; // fallback; the real prices come from public/pushShop (scripts/paypal_push.py PACKS)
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
// a show chosen from a push button elsewhere in Mission Control ("YYYY-MM-DDTHH", Ibiza time): picked in the form as soon as it's there
let PRE = "";
export function preselect(key) { PRE = key || ""; redraw(); applyPre(); }
function applyPre() {
  const sel = $("#pushShow"); if (!PRE || !sel) return;
  const o = [...sel.options].find(x => x.value.slice(0, 13) === PRE);
  if (o) { sel.value = o.value; PRE = ""; $("#pushText")?.focus({ preventScroll: true }); }
}

let started = false, loaded = false, SHOWS = [], MINE = [], CRED = { paid: 0, free: 0 }, ppReady = null, conf = null, WALLET = {}, PACKS_NOW = {};

export function startPush(me, acc, unsub, booked) {
  if (booked) BOOKED = booked;
  if (started) return; started = true;
  const GUEST = acc.role === "guest";
  const writeUs = id => GUEST ? t("Please write to info@ibizastardustradio.com with this id: {id}", { id }) : t("Please write to residents@ibizastardustradio.com with this id: {id}", { id });
  const box = $("#pushBook"), msg = $("#pushMsg");
  const say = (s, k) => { msg.textContent = s; msg.className = "msg " + (k || ""); };
  // own bookings, live
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "pushes"), fsM.where("uid", "==", me.uid)), s => {
    MINE = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.start < b.start ? -1 : 1);
    drawList(); drawForm();
  }, () => {}));
  // credits left (written by the server only; guests pay each push once and have no credits)
  if (!GUEST) unsub.push(fsM.onSnapshot(fsM.doc(db, "pushCredits", me.uid), d => {
    CRED = { paid: 0, free: 0, ...(d.exists() ? d.data() : {}) }; drawForm();
  }, () => {}));
  if (!GUEST) unsub.push(fsM.onSnapshot(fsM.doc(db, "wallet", me.uid), d => { WALLET = d.exists() ? d.data() : {}; drawWallet(); }, () => {}));
  function drawWallet() {
    const box = $("#pushWalletBox"); if (!box) return;
    const avail = +WALLET.available || 0, pack = +($("#pushPack")?.value || 1), price = +(PACKS_NOW[pack] || PACKS[pack]);
    box.classList.toggle("hidden", !avail);
    $("#pushWalletAvail").textContent = t("Available: {amount}", { amount: eur(avail) });
    $("#pushWallet").disabled = avail + 0.001 < price;
  }
  fetch("../upcoming.json", { cache: "no-store" }).then(r => r.json()).then(u => { SHOWS = u[acc.slug] || []; loaded = true; drawForm(); })
    .catch(() => { SHOWS = []; loaded = true; drawForm(); });

  function drawList() {
    const l = MINE.filter(x => x.status !== "new" || x.order || x.spin || x.credit);
    $("#pushList").innerHTML = l.map(x => {
      const st = x.status === "scheduled" ? `<span class="pill done">${t("Scheduled ✓")}</span>`
        : x.status === "paid" ? `<span class="pill done">${t("Booked ✓")}</span>`
        : x.problem === "no credit left" ? `<span class="pill late">${t("No credit left")}</span>`
        : x.problem ? `<span class="pill late">${t("Payment not found")}</span>` : `<span class="pill new">${t("Checking payment…")}</span>`;
      return `<li><b>${esc(dayTime(x.start))}</b> ${st}${x.how === "free" || x.how === "prize" ? ` <span class="pill">${t("Free credit")}</span>` : ""}
        <div class="small" style="white-space:pre-wrap">${esc(x.text)}</div>
        ${x.problem && x.problem !== "no credit left" ? `<div class="mute small">${writeUs(x.order || x.id)}</div>`
          : x.status === "new" ? "" : `<div class="mute small">${t("Goes out to all app listeners when your show starts.")}</div>`}</li>`;
    }).join("") || `<li class="mute">${t("No push messages booked yet.")}</li>`;
  }

  // credits not yet used by a booking the server hasn't counted yet
  const pending = () => MINE.filter(x => x.status === "new" && x.credit && !x.problem).length;
  const left = () => Math.max(0, (+CRED.paid || 0) + (+CRED.free || 0) - pending());

  function drawForm() {
    if (!loaded) return;
    const taken = new Set(MINE.filter(x => x.status !== "new" || x.order || x.spin || x.credit).map(x => x.start.slice(0, 13)));
    const open = shows().filter(x => new Date(x.start) - Date.now() > LEAD && !taken.has(x.start.slice(0, 13)));
    const opts = `<option value="">${t("Choose your show…")}</option>` + open.map(x => `<option value="${esc(x.start)}">${esc(showLabel(x))}</option>`).join("");
    if ($("#pushShow")) { // keep what the DJ already typed, only refresh the choices
      const cur = $("#pushShow").value;
      $("#pushShow").innerHTML = opts;
      if (open.some(x => x.start === cur)) $("#pushShow").value = cur;
    } else if (GUEST) {
      box.innerHTML = `<p class="mute small hint" id="pushPrice"></p>
      <h3 style="margin-top:20px">${t("Book your push message")}</h3>
      <p class="latebox hidden" id="pushNone"></p>
      <label for="pushShow">${t("Your show")}</label>
      <select id="pushShow">${opts}</select>
      <label for="pushText">${t("Your message (max. 140 characters)")}</label>
      <p class="mute small hint">${t("We send it exactly as you write it. Tip: say who you are and what your listeners can expect.")}</p>
      <textarea id="pushText" maxlength="${MAX}" rows="3"></textarea>
      <p class="mute small" id="pushCount"></p>
      <div id="pushPP" style="max-width:360px;margin-top:12px"></div>`;
      const cnt = () => { $("#pushCount").textContent = `${$("#pushText").value.length} / ${MAX}`; };
      $("#pushText").addEventListener("input", cnt); cnt();
      paypalOnce();
    } else {
      box.innerHTML = `<p style="font-size:18px;margin:0 0 6px"><b id="pushCred"></b> <span class="pill hidden" id="pushFreeN"></span></p>
      <p class="mute small hint">${t("One credit = one push message for one of your shows.")}</p>
      <h3 style="margin-top:20px">${t("Book your push message")}</h3>
      <p class="latebox hidden" id="pushNone"></p>
      <label for="pushShow">${t("Your show")}</label>
      <select id="pushShow">${opts}</select>
      <label for="pushText">${t("Your message (max. 140 characters)")}</label>
      <p class="mute small hint">${t("We send it exactly as you write it. Tip: say who you are and what your listeners can expect.")}</p>
      <textarea id="pushText" maxlength="${MAX}" rows="3"></textarea>
      <p class="mute small" id="pushCount"></p>
      <div class="actions"><button type="button" class="btn" id="pushBookBtn">${t("Book with 1 credit")}</button></div>
      <p class="mute small hidden" id="pushNoCred">${t("You have no credits yet. Buy one or a pack of 10 below.")}</p>
      <h3 style="margin-top:28px">${t("Buy credits")}</h3>
      <select id="pushPack" style="max-width:360px"></select>
      <div id="pushPP" style="max-width:360px;margin-top:12px"></div>
      <div class="hidden" id="pushWalletBox" style="max-width:360px;margin-top:6px"><p class="mute small" id="pushWalletAvail" style="margin:0 0 6px"></p>
        <button type="button" class="btn ghost" id="pushWallet" style="width:100%">${t("Pay with my credit")}</button></div>`;
      // Fast-Track credit (resident/referral.js, scripts/referrals.py spend): the pack is paid from it, no PayPal
      $("#pushPack").addEventListener("change", drawWallet);
      $("#pushWallet").addEventListener("click", async () => {
        const pack = +$("#pushPack").value || 1, price = +(PACKS_NOW[pack] || PACKS[pack]);
        if ((+WALLET.available || 0) + 0.001 < price) { say(t("Not enough credit left."), "err"); return; }
        $("#pushWallet").disabled = true;
        try {
          await fsM.addDoc(fsM.collection(db, "pushBuys"), { uid: me.uid, slug: acc.slug, name: acc.name, pack, wallet: true, status: "new", t: fsM.serverTimestamp() });
          WALLET = { ...WALLET, available: Math.max(0, (+WALLET.available || 0) - price) }; drawWallet();
          say(t("Thanks! Your credits arrive in a few minutes."), "ok");
        } catch (err) { say(t("Could not load right now. Please try again later."), "err"); }
        $("#pushWallet").disabled = false;
      });
      const cnt = () => { $("#pushCount").textContent = `${$("#pushText").value.length} / ${MAX}`; };
      $("#pushText").addEventListener("input", cnt); cnt();
      $("#pushBookBtn").addEventListener("click", async () => {
        if (!left()) { say(window.ISRApp?.platform === "ios" ? "You have no credits yet." : t("You have no credits yet. Buy one or a pack of 10 below."), "err"); return; }
        $("#pushBookBtn").disabled = true;
        const b = await draft({ credit: true });
        $("#pushBookBtn").disabled = false;
        if (b) { say(t("Thanks! Your push message is booked."), "ok"); reset(); }
      });
      paypalButtons(); drawWallet();
    }
    if (GUEST) {
      $("#pushNone").textContent = open.length ? "" : t("No coming show without a push message. Book a slot first: new bookings show up here within an hour.");
      $("#pushNone").classList.toggle("hidden", !!open.length);
      $("#pushPP").classList.toggle("hidden", !open.length);
      applyPre();
      return;
    }
    const n = left(), free = Math.min(+CRED.free || 0, n);
    $("#pushCred").textContent = t("Your credits: {n}", { n });
    $("#pushFreeN").textContent = free ? `${free} × ${t("Free credit")}` : "";
    $("#pushFreeN").classList.toggle("hidden", !free);
    $("#pushNone").textContent = open.length ? "" : t("No coming show without a push message. Book a slot first: new bookings show up here within an hour.");
    $("#pushNone").classList.toggle("hidden", !!open.length);
    $("#pushBookBtn").disabled = !open.length || !n;
    $("#pushNoCred").classList.toggle("hidden", !!n);
    applyPre();
  }
  redraw = drawForm;

  const reset = () => { $("#pushText").value = ""; $("#pushText").dispatchEvent(new Event("input")); $("#pushShow").value = ""; };

  // books the push with one credit (status "new"; the server checks the credit and sets "paid")
  async function draft(extra = {}) {
    const start = $("#pushShow").value, text = $("#pushText").value;
    if (!start) { say(t("Please choose your show."), "err"); return null; }
    if (!text.trim()) { say(t("Please write your message."), "err"); return null; }
    say("");
    const id = pid(acc.slug, start), data = { uid: me.uid, slug: acc.slug, name: acc.name, start, text, status: "new", t: fsM.serverTimestamp(), ...extra };
    try { await fsM.setDoc(fsM.doc(db, "pushes", id), data); return id; }
    catch (err) { say(t("This show already has a push message."), "err"); return null; }
  }

  // PayPal SDK and settings, shared by the credit shop and the guests' one-time payment
  async function sdk() {
    const [pp, shop] = await Promise.all([conf || fsM.getDoc(fsM.doc(db, "public", "paypalArchive")).then(d => d.data() || {}),
                                         fsM.getDoc(fsM.doc(db, "public", "pushShop")).then(d => d.data() || {}).catch(() => ({}))]);
    conf = pp;
    return { packs: { ...PACKS, ...(shop.packs || {}) } };
  }
  // guests: pay one push right when booking it; the booking is saved with the order after the payment
  async function paypalOnce() {
    try {
      const { packs } = await sdk(), price = packs[1];
      $("#pushPrice").textContent = t("One push message for one of your shows: {price}, paid once with PayPal.", { price: eur(+price) });
      if (!conf.clientId) { $("#pushPP").innerHTML = `<p class="mute small">${t("Booking opens in a few minutes. Please try again later.")}</p>`; return; }
      ppReady = ppReady || new Promise((ok, bad) => { const sc = document.createElement("script"); sc.onload = ok; sc.onerror = bad;
        sc.dataset.namespace = "paypalPush";
        sc.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(conf.clientId)}&intent=capture&currency=EUR${PAYPAL_LOCALE ? "&locale=" + PAYPAL_LOCALE : ""}`;
        document.head.appendChild(sc); });
      await ppReady;
      let start = "", text = "", id = "";
      window.paypalPush.Buttons({
        style: { shape: "pill", label: "pay" },
        onClick: (data, actions) => {
          start = $("#pushShow").value; text = $("#pushText").value;
          if (!start) { say(t("Please choose your show."), "err"); return actions.reject(); }
          if (!text.trim()) { say(t("Please write your message."), "err"); return actions.reject(); }
          if (MINE.some(x => x.start.slice(0, 13) === start.slice(0, 13))) { say(t("This show already has a push message."), "err"); return actions.reject(); }
          id = pid(acc.slug, start); say(""); return actions.resolve();
        },
        createOrder: (data, actions) => actions.order.create({
          purchase_units: [{ custom_id: "push:" + id, description: "ISR push message", amount: { currency_code: "EUR", value: price } }],
          application_context: { shipping_preference: "NO_SHIPPING", brand_name: "Ibiza Stardust Radio" } }),
        onApprove: async (data, actions) => {
          try { await actions.order.capture(); } catch (e) { say(t("PayPal could not start. Please try again later."), "err"); return; }
          try {
            await fsM.setDoc(fsM.doc(db, "pushes", id), { uid: me.uid, slug: acc.slug, name: acc.name, start, text, order: data.orderID, status: "new", t: fsM.serverTimestamp() });
            say(t("Thanks! Your push message is booked."), "ok"); reset();
          } catch (err) { say(t("Payment done, but we couldn't save it. Please write to info@ibizastardustradio.com with this id: {id}", { id: data.orderID }), "err"); }
        },
        onError: () => say(t("PayPal could not start. Please try again later."), "err")
      }).render("#pushPP");
    } catch (err) { $("#pushPP").innerHTML = `<p class="mute small">${t("Could not load right now. Please try again later.")}</p>`; }
  }

  async function paypalButtons() {
    try {
      const [pp, shop] = await Promise.all([conf || fsM.getDoc(fsM.doc(db, "public", "paypalArchive")).then(d => d.data() || {}),
                                           fsM.getDoc(fsM.doc(db, "public", "pushShop")).then(d => d.data() || {}).catch(() => ({}))]);
      conf = pp;
      const packs = { ...PACKS, ...(shop.packs || {}) }; PACKS_NOW = packs;
      $("#pushPack").innerHTML = Object.keys(packs).sort((a, b) => a - b).map(k => `<option value="${k}">${esc(+k === 1 ? t("1 push message") : t("10 push messages"))} · ${esc(eur(+packs[k]))}</option>`).join("");
      if (!conf.clientId) { $("#pushPP").innerHTML = `<p class="mute small">${t("Booking opens in a few minutes. Please try again later.")}</p>`; return; }
      // own namespace: the show archive tab loads PayPal with subscription settings
      ppReady = ppReady || new Promise((ok, bad) => { const sc = document.createElement("script"); sc.onload = ok; sc.onerror = bad;
        sc.dataset.namespace = "paypalPush";
        sc.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(conf.clientId)}&intent=capture&currency=EUR${PAYPAL_LOCALE ? "&locale=" + PAYPAL_LOCALE : ""}`;
        document.head.appendChild(sc); });
      await ppReady;
      let ref = null, pack = 1;
      window.paypalPush.Buttons({
        style: { shape: "pill", label: "pay" },
        onClick: () => { ref = fsM.doc(fsM.collection(db, "pushBuys")); pack = +$("#pushPack").value || 1; say(""); },
        createOrder: (data, actions) => actions.order.create({
          purchase_units: [{ custom_id: "pushbuy:" + ref.id, description: pack === 1 ? "ISR push message" : `ISR push messages (${pack})`,
                             amount: { currency_code: "EUR", value: packs[pack] } }],
          application_context: { shipping_preference: "NO_SHIPPING", brand_name: "Ibiza Stardust Radio" } }),
        onApprove: async (data, actions) => {
          try { await actions.order.capture(); } catch (e) { say(t("PayPal could not start. Please try again later."), "err"); return; }
          try {
            await fsM.setDoc(ref, { uid: me.uid, slug: acc.slug, name: acc.name, pack, order: data.orderID, status: "new", t: fsM.serverTimestamp() });
            say(t("Thanks! Your credits arrive in a few minutes."), "ok");
          } catch (err) { say(t("Payment done, but we couldn't save it. Please write to residents@ibizastardustradio.com with this id: {id}", { id: data.orderID }), "err"); }
        },
        onError: () => say(t("PayPal could not start. Please try again later."), "err")
      }).render("#pushPP");
    } catch (err) { $("#pushPP").innerHTML = `<p class="mute small">${t("Could not load right now. Please try again later.")}</p>`; }
  }
}

export function stopPush() { started = loaded = false; PRE = ""; redraw = () => {}; BOOKED = []; SHOWS = []; MINE = []; CRED = { paid: 0, free: 0 }; WALLET = {}; }
