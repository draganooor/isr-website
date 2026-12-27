// Mini shop in the tab "ISR Shop" (Dragan, 26.12.2026): stickers, mug, cap, T-shirt, hoodie, tote bag and bucket hat, shown with the
// resident's own DJ name, paid with PayPal, printed and shipped by Printful. Residents only.
// Prices, sizes and shipping come from public/merchShop; scripts/merch_orders.py checks the payment and places the order
// (merchOrders/{id}, PayPal custom_id "merch:" + id). total() below must work like total() there.
// Shown to everyone when public/merchShop.open is true (OPEN in scripts/merch_orders.py), before that only to the test login.
import { db, fsM, $, esc } from "../portal/fb.js";
import { t, LOC, PAYPAL_LOCALE } from "./i18n.js?v=79";
import { preview, loadFont, colorOf } from "./merch-art.js?v=5";

const ORDER = ["sticker", "mug", "cap", "shirt", "hoodie", "tote", "bucket"];
// colour shown first (Dragan, 27.12.2026), the first of the list for all others
const START = { sticker: "navy", mug: "white", cap: "navy", shirt: "darkgrey", hoodie: "dark-chocolate", tote: "black", bucket: "black" };
const label = k => ({ sticker: t("Stickers (pack of 10)"), mug: t("Mug"), cap: t("Cap"), shirt: t("T-shirt"), hoodie: t("Hoodie"), tote: t("Tote bag"), bucket: t("Bucket hat") })[k] || k;
const colorName = c => ({ black: t("Black"), white: t("White"), navy: t("Navy"), darkgrey: t("Dark grey"), grey: t("Light grey"), red: t("Red"), natural: t("Natural") })[c] || colorOf(c)[0]; // Printful's own names for all other colours
const swatch = c => { const [, a, b] = colorOf(c); return b ? `linear-gradient(135deg,${a} 50%,${b} 50%)` : a; };
const FEW = 12; // colours shown before "+47" is pressed
const sizesOf = (p, color) => SHOP.products[p].colors.find(x => x.c === color).sizes;
const eur = c => new Intl.NumberFormat(LOC, { style: "currency", currency: "EUR" }).format(c / 100);
const STATES = {
  US: "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY",
  CA: "AB BC MB NB NL NS NT NU ON PE QC SK YT", AU: "ACT NSW NT QLD SA TAS VIC WA" };
const LANDS = ("AD AE AL AM AR AT AU AZ BA BB BD BE BG BH BM BN BO BR BS BZ CA CH CL CN CO CR CY CZ DE DK DO DZ EE EG ES FI FJ FR GB GE GH GI GR GT HK HN HR HU ID IE IL IN IS IT JM JO JP KE KH KR KW KZ LA LB LI LK LT LU LV " +
  "MA MC MD ME MG MK MN MO MT MU MV MX MY NG NI NL NO NP NZ OM PA PE PH PK PL PT PY QA RO RS RW SA SE SG SI SK SM SN SV TH TN TR TT TW TZ UA UG US UY UZ VN XK ZA ZM ZW").split(" ");

let started = false, SHOP = null, CART = [], ORDERS = [], ME = null, ACC = null, pp = null, ref = null, sent = false;

function total(items, country) {
  const goods = items.reduce((a, i) => { const p = SHOP.products[i.p]; return a + (p.price + p.colors.find(x => x.c === i.color).sizes.find(s => s.s === i.size).plus) * i.qty; }, 0);
  if (!country) return { goods };
  const rate = SHOP.ship[SHOP.zone[country] || "world"];
  const ship = Math.max(...items.map(i => rate[i.p][0] - rate[i.p][1])) + items.reduce((a, i) => a + rate[i.p][1] * i.qty * SHOP.products[i.p].pack, 0);
  const vat = SHOP.eu.includes(country) ? Math.floor(((goods + ship) * SHOP.vat + 50) / 100) : 0;
  return { goods, ship, vat, total: goods + ship + vat };
}

export async function startMerch(me, acc, unsub) {
  if (started) return; started = true; ME = me; ACC = acc;
  const box = $("#miniShop");
  try { const d = await fsM.getDoc(fsM.doc(db, "public", "merchShop")); SHOP = d.exists() ? d.data() : null; await loadFont(); }
  catch (err) { SHOP = null; }
  if (!started || ME !== me || !SHOP || !(SHOP.open || acc.test) || !Object.values(SHOP.products).every(p => p.colors)) return;
  box.innerHTML = `<div class="card"><h2>${t("Your personal merch")}</h2>
      <p>${t("Made just for you with your DJ name and shipped worldwide.")}</p><div class="mshop" id="mShop"></div></div>
    <div class="card hidden" id="mCart"></div><div class="card hidden" id="mOrders"></div>`;
  box.classList.remove("hidden"); $("#oldShop").classList.add("hidden"); // the link to the Spreadshop is only for those without this shop
  const card = (k, color, size, all) => { const p = SHOP.products[k], few = !all && p.colors.length > FEW + 1, z = sizesOf(k, color), cur = z.find(s => s.s === size) || z.find(s => s.s === "L") || z[0];
    return `<button type="button" class="mpic" data-zoom aria-label="${esc(label(k))}">${preview(k, color, acc.name)}</button><h3>${esc(label(k))}</h3><p class="mprice">${esc(eur(p.price + cur.plus))}</p>
      <div class="mcolors" role="group" aria-label="${esc(label(k))}">${p.colors.filter((x, i) => !few || i < FEW).map(x => `<button type="button" data-color="${x.c}" style="--c:${swatch(x.c)}" title="${esc(colorName(x.c))}" aria-label="${esc(colorName(x.c))}" aria-pressed="${x.c === color}"></button>`).join("")}${few ? `<button type="button" class="more" data-more aria-expanded="false">+${p.colors.length - FEW}</button>` : ""}</div>
      <p class="mute small mcname">${esc(colorName(color))}</p>
      ${z.length > 1 ? `<select data-size aria-label="${esc(t("Size"))}">${z.map(s => `<option value="${esc(s.s)}"${s === cur ? " selected" : ""}>${esc(s.s)}${s.plus ? ` (+${esc(eur(s.plus))})` : ""}</option>`).join("")}</select>` : ""}
      <button type="button" class="btn" data-add>${t("Add to cart")}</button>`; };
  $("#mShop").innerHTML = ORDER.filter(k => SHOP.products[k]).map(k => { const l = SHOP.products[k].colors, c = (l.find(x => x.c === START[k]) || l[0]).c; return `<div class="mprod" data-p="${k}" data-c="${c}">${card(k, c)}</div>`; }).join("");
  const draw = (el, color) => { const size = el.querySelector("[data-size]")?.value; el.dataset.c = color; el.innerHTML = card(el.dataset.p, color, size, el.dataset.all); };
  // the picture in large, closed with the button, Esc or a tap beside it
  const zoom = el => { const d = document.createElement("dialog"); d.className = "mzoom"; d.setAttribute("aria-label", `${label(el.dataset.p)} · ${colorName(el.dataset.c)}`);
    d.innerHTML = `<div>${preview(el.dataset.p, el.dataset.c, acc.name)}</div><button type="button" class="btn">${t("Close")}</button>`;
    d.addEventListener("click", e => { if (!e.target.closest("svg")) d.close(); }); d.addEventListener("close", () => d.remove());
    document.body.append(d); d.showModal(); };
  $("#mShop").addEventListener("change", e => { const el = e.target.closest(".mprod"), z = sizesOf(el.dataset.p, el.dataset.c).find(s => s.s === e.target.value);
    el.querySelector(".mprice").textContent = eur(SHOP.products[el.dataset.p].price + z.plus); });
  $("#mShop").addEventListener("click", e => { const el = e.target.closest(".mprod"), c = e.target.closest("[data-color]");
    if (c) { draw(el, c.dataset.color); el.querySelector(`[data-color="${c.dataset.color}"]`).focus(); return; }
    if (e.target.closest("[data-zoom]")) return zoom(el);
    if (e.target.closest("[data-more]")) { el.dataset.all = "1"; draw(el, el.dataset.c); el.querySelectorAll("[data-color]")[FEW].focus(); return; }
    if (!e.target.closest("[data-add]")) return;
    const p = el.dataset.p, color = el.dataset.c, size = el.querySelector("[data-size]")?.value || "", have = CART.find(i => i.p === p && i.color === color && i.size === size);
    if (have) have.qty = Math.min(SHOP.maxQty, have.qty + 1); else CART.push({ p, color, size, qty: 1 });
    drawCart(); $("#mCart").scrollIntoView({ behavior: "smooth", block: "start" }); });
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "merchOrders"), fsM.where("uid", "==", me.uid)), s => {
    ORDERS = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.t?.seconds || 0) - (a.t?.seconds || 0)); drawOrders();
  }, () => {}));
}

const what = i => [label(i.p), colorName(i.color), i.size].filter(Boolean).join(" · ");
const itemText = i => `${i.qty} × ${what(i)}`;

function drawOrders() {
  // an order is saved right before the payment, so one that was never paid stays out of the list
  const l = ORDERS.filter(o => o.status !== "new"), box = $("#mOrders"); if (!box) return;
  box.classList.toggle("hidden", !l.length);
  const state = { paid: ["done", "Booked ✓"], production: ["new", "In production"], shipped: ["done", "Shipped"], canceled: ["late", "Cancelled"] };
  box.innerHTML = `<h3>${t("Your orders")}</h3><ul class="list">${l.map(o => { const [c, s] = state[o.status] || state.paid;
    return `<li><b>${esc(o.id.slice(0, 8).toUpperCase())}</b> <span class="pill ${c}">${t(s)}</span>
      <div class="small">${(o.items || []).map(i => esc(itemText(i))).join("<br>")}</div>${o.pay ? `<div class="mute small">${t("Total")}: ${esc(eur(+o.pay.total))}</div>` : ""}
      ${(o.track || []).filter(x => /^https:\/\//.test(x.url)).map(x => `<a class="small" href="${esc(x.url)}" target="_blank" rel="noopener">${t("Track your parcel")} →</a>`).join("<br>")}</li>`; }).join("")}</ul>`;
}

const say = (s, k) => { const m = $("#mMsg"); if (m) { m.textContent = s; m.className = "msg " + (k || ""); } };

function drawCart() {
  const box = $("#mCart"); box.classList.toggle("hidden", !CART.length && !sent);
  if (!CART.length) { box.innerHTML = sent ? `<p class="msg ok" style="margin:0">${t("Thanks! Your order is in. It goes to print as soon as PayPal confirms the payment.")}</p>` : ""; return; }
  sent = false;
  if (!$("#mForm")) { // the address form is only built once, so nothing typed gets lost
    const names = new Intl.DisplayNames([LOC], { type: "region" }), last = ORDERS.find(o => o.ship)?.ship || {};
    const lands = LANDS.filter(c => !SHOP.blocked.includes(c)).map(c => [c, names.of(c)]).sort((a, b) => a[1].localeCompare(b[1], LOC));
    const f = (id, text, auto, req = true, max = 100) => `<div><label for="m_${id}">${text}</label><input id="m_${id}" name="${id}" autocomplete="shipping ${auto}" maxlength="${max}"${req ? " required" : ""} value="${esc(last[id] || "")}"></div>`;
    box.innerHTML = `<h2>${t("Your cart")}</h2><ul class="list" id="mItems"></ul>
      <form id="mForm" onsubmit="return false"><h3 style="margin-top:22px">${t("Shipping address")}</h3>
        <label for="m_country">${t("Country")}</label><select id="m_country" name="country" autocomplete="shipping country" required><option value=""></option>${lands.map(([c, n]) => `<option value="${c}"${last.country === c ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>
        ${f("name", t("First and last name"), "name")}${f("address1", t("Street and house number"), "address-line1")}${f("address2", t("Address line 2 (optional)"), "address-line2", false)}
        <div class="row">${f("zip", t("Postcode"), "postal-code", false, 20)}${f("city", t("City"), "address-level2")}</div>
        <div id="mState" class="hidden"><label for="m_state">${t("State / province")}</label><select id="m_state" name="state" autocomplete="shipping address-level1"></select></div>
        ${f("phone", t("Phone (optional, for the courier)"), "tel", false, 30)}</form>
      <table class="msum" id="mSum"></table>
      <p class="mute small hidden" id="mCustoms">${t("Outside the EU, customs fees may apply on delivery.")}</p>
      <p class="mute small">${t("Everything is made only for you, so we can't take it back or exchange it. If something arrives damaged or misprinted, write to residents@ibizastardustradio.com.")}</p>
      <div id="mPP" style="max-width:360px;margin-top:12px"></div><p class="msg" id="mMsg" role="status"></p>`;
    const states = keep => { const c = $("#m_country").value, l = STATES[c];
      $("#mState").classList.toggle("hidden", !l);
      $("#m_state").innerHTML = l ? `<option value=""></option>` + l.split(" ").map(x => `<option${keep === x ? " selected" : ""}>${x}</option>`).join("") : "";
      $("#mCustoms").classList.toggle("hidden", !c || SHOP.eu.includes(c)); };
    states(last.state);
    $("#m_country").addEventListener("change", () => { states(); drawSum(); });
    $("#mItems").addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (!b) return;
      const i = CART[+b.dataset.i]; i.qty = Math.min(SHOP.maxQty, i.qty + +b.dataset.d); if (i.qty < 1) CART.splice(+b.dataset.i, 1); drawCart(); });
    paypal();
  }
  $("#mItems").innerHTML = CART.map((x, i) => `<li class="mline"><span>${esc(what(x))}</span>
    <span class="mqty"><button type="button" data-i="${i}" data-d="-1" aria-label="${esc(x.qty > 1 ? "−1" : t("Remove"))}">−</button><b>${x.qty}</b><button type="button" data-i="${i}" data-d="1" aria-label="+1"${x.qty >= SHOP.maxQty ? " disabled" : ""}>+</button></span>
    <span>${esc(eur(total([x]).goods))}</span></li>`).join("");
  drawSum();
}

function drawSum() {
  const s = total(CART, $("#m_country").value), row = (a, b, c = "") => `<tr class="${c}"><td>${a}</td><td>${b}</td></tr>`;
  $("#mSum").innerHTML = s.total == null ? "" : row(t("Shipping"), esc(eur(s.ship))) + (s.vat ? row(t("VAT {pct}%", { pct: SHOP.vat }), esc(eur(s.vat)), "mute") : "") + row(t("Total"), esc(eur(s.total)), "sum");
}

// the address as it goes to the printer, or null with the first empty field focused
function address() {
  const f = $("#mForm"), a = {};
  for (const el of f.elements) if (el.name) a[el.name] = el.value.trim();
  const need = ["country", "name", "address1", "city", ...(STATES[a.country] ? ["state"] : []), ...(SHOP.eu.includes(a.country) || STATES[a.country] || a.country === "GB" ? ["zip"] : [])];
  const miss = need.find(k => !a[k]);
  if (miss) { say(t("Please fill in all fields."), "err"); $("#m_" + miss).focus(); return null; }
  return { ...Object.fromEntries(Object.entries(a).filter(([, v]) => v)), email: ME.email };
}

async function paypal() {
  if (!SHOP.ready || !SHOP.clientId) { $("#mPP").innerHTML = `<p class="mute small">${t("Booking opens in a few minutes. Please try again later.")}</p>`; return; }
  try {
    // own namespace: the show archive tab loads PayPal with subscription settings
    await (pp = pp || new Promise((ok, bad) => { const sc = document.createElement("script"); sc.onload = ok; sc.onerror = bad; sc.dataset.namespace = "paypalMerch";
      sc.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(SHOP.clientId)}&intent=capture&currency=EUR${PAYPAL_LOCALE ? "&locale=" + PAYPAL_LOCALE : ""}`;
      document.head.appendChild(sc); }));
    let to = null, items = [], oid = "";
    window.paypalMerch.Buttons({
      style: { shape: "pill", label: "pay" },
      onClick: (d, actions) => { to = address(); if (!to || !CART.length) return actions.reject(); say(""); return actions.resolve(); },
      createOrder: async (d, actions) => {
        ref = fsM.doc(fsM.collection(db, "merchOrders")); items = CART.map(i => ({ ...i }));
        oid = await actions.order.create({
          purchase_units: [{ custom_id: "merch:" + ref.id, description: "ISR merch", amount: { currency_code: "EUR", value: (total(items, to.country).total / 100).toFixed(2) } }],
          application_context: { shipping_preference: "NO_SHIPPING", brand_name: "Ibiza Stardust Radio" } });
        // saved before the payment, so a paid order never lacks its address; without a payment the server deletes it
        await fsM.setDoc(ref, { uid: ME.uid, slug: ACC.slug, name: ACC.name, items, ship: to, order: oid, status: "new", t: fsM.serverTimestamp() });
        return oid;
      },
      onApprove: async (d, actions) => {
        try { await actions.order.capture(); } catch (e) { say(t("PayPal could not start. Please try again later."), "err"); return; }
        CART = []; sent = true; drawCart();
      },
      onError: () => say(t("PayPal could not start. Please try again later."), "err")
    }).render("#mPP");
  } catch (err) { pp = null; if ($("#mPP")) $("#mPP").innerHTML = `<p class="mute small">${t("Could not load right now. Please try again later.")}</p>`; }
}

export function stopMerch() { started = sent = false; SHOP = null; CART = []; ORDERS = []; const b = $("#miniShop"); if (b) { b.innerHTML = ""; b.classList.add("hidden"); } $("#oldShop")?.classList.remove("hidden"); }
