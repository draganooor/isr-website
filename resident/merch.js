// Mini shop in the tab "ISR Shop" (Dragan, 26.12.2026): clothes, hats, bags, mugs and things for home and desk in seven categories, shown with the
// resident's own DJ name, paid by card (Stripe) or with PayPal, printed and shipped by Printful. Residents only.
// Prices, sizes and shipping come from public/merchShop; scripts/merch_orders.py checks the payment and places the order
// (merchOrders/{id}, PayPal custom_id "merch:" + id). total() below must work like total() there.
// public/merchShop.open (OPEN in scripts/merch_orders.py): everybody can order. preview (PREVIEW): residents see the shop and can try
// everything up to the cart, but not order (LOOK, firestore.rules refuses it as well); only the test login can order before the
// opening, without a special link (Dragan 01.01.2027).
import { db, fsM, $, esc } from "../portal/fb.js";
import { t, LOC, PAYPAL_LOCALE } from "./i18n.js?v=98";
import { VALUE } from "./wheel.js?v=104";
import { preview, loadFont, colorOf } from "./merch-art.js?v=13";
import { names } from "./merch-names.js?v=4";
import { SIZES } from "./merch-sizes.js?v=1";

const CATS = { clothes: ["shirt", "hoodie", "sweatshirt", "longsleeve", "oversized", "polo", "tank", "womentee", "croptop", "crophoodie", "trunks", "socks"], kids: ["kidstee", "kidshoodie", "baby"],
  hats: ["cap", "trucker", "bucket", "beanie", "bandana"], bags: ["tote", "backpack", "duffle", "drawstring", "fanny"], drinks: ["mug", "enamel", "travel", "bottle", "tumbler", "wine", "pint", "coaster"],
  home: ["poster", "framed", "canvas", "pillow", "blanket", "towel", "flag", "apron", "bowl"], tech: ["sticker", "case", "airpods", "laptop", "mousepad", "notebook"] };
const catName = k => ({ clothes: t("Clothing"), kids: t("Kids & baby"), hats: t("Hats & caps"), bags: t("Bags"), drinks: t("Mugs & drinkware"), home: t("Home & living"), tech: t("Stickers & tech") })[k];
// colour shown first (Dragan, 27.12.2026), the first of the list for all others
const START = { sticker: "navy", mug: "white", cap: "navy", shirt: "darkgrey", hoodie: "dark-chocolate", tote: "black", bucket: "black", case: "black",
  sweatshirt: "black", longsleeve: "navy", oversized: "black", polo: "navy", tank: "black", womentee: "white", croptop: "black", crophoodie: "black", trunks: "navy", socks: "black", kidstee: "white", kidshoodie: "navy", baby: "white",
  trucker: "black", beanie: "black", bandana: "navy", backpack: "black", duffle: "black", drawstring: "navy", fanny: "black", bottle: "black", tumbler: "black", coaster: "navy", poster: "navy", framed: "oak", canvas: "black",
  pillow: "navy", blanket: "black", towel: "navy", flag: "navy", apron: "black", airpods: "black", laptop: "navy", mousepad: "black", notebook: "navy" };
const { label, colorName, sizeName, what } = names(t);
const swatch = c => { const [, a, b] = colorOf(c); return b ? `linear-gradient(135deg,${a} 50%,${b} 50%)` : a; };
const FEW = 12; // colours shown before "+47" is pressed
const sizesOf = (p, color) => SHOP.products[p].sizes || SHOP.products[p].colors.find(x => x.c === color).sizes; // cases: the phone models, the same for all colours
// phone cases and AirPods cases only fit one model, so it has to be chosen
const mustPick = k => ({ case: t("Choose your phone model"), airpods: t("Choose your AirPods model") })[k];
const eur = c => new Intl.NumberFormat(LOC, { style: "currency", currency: "EUR" }).format(c / 100);
const STATES = {
  US: "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY",
  CA: "AB BC MB NB NL NS NT NU ON PE QC SK YT", AU: "ACT NSW NT QLD SA TAS VIC WA" };
const LANDS = ("AD AE AL AM AR AT AU AZ BA BB BD BE BG BH BM BN BO BR BS BZ CA CH CL CN CO CR CY CZ DE DK DO DZ EE EG ES FI FJ FR GB GE GH GI GR GT HK HN HR HU ID IE IL IN IS IT JM JO JP KE KH KR KW KZ LA LB LI LK LT LU LV " +
  "MA MC MD ME MG MK MN MO MT MU MV MX MY NG NI NL NO NP NZ OM PA PE PH PK PL PT PY QA RO RS RW SA SE SG SI SK SM SN SV TH TN TR TT TW TZ UA UG US UY UZ VN XK ZA ZM ZW").split(" ");

let started = false, SHOP = null, CART = [], ORDERS = [], ME = null, ACC = null, pp = null, ref = null, sent = false, SPINS = [], WALLET = 0, DONE = [], useCredit = true, LAND = "", LOOK = false, CARD = false, open = null;

const zone = c => SHOP.zone[c] || "world";
const freeFrom = c => c && SHOP.free ? SHOP.free[zone(c)] : 0; // free shipping starts later where it costs more
const landOptions = () => { const names = new Intl.DisplayNames([LOC], { type: "region" });
  return LANDS.filter(c => !SHOP.blocked.includes(c)).map(c => [c, names.of(c)]).sort((a, b) => a[1].localeCompare(b[1], LOC)).map(([c, n]) => `<option value="${c}"${LAND === c ? " selected" : ""}>${esc(n)}</option>`).join(""); };
const noShip = p => { const x = SHOP.products[p]; return (x.noship || []).includes(LAND) || !!(LAND && x.zones && !x.zones.includes(zone(LAND))); }; // not delivered to the chosen country
function setLand(c) { LAND = c; try { localStorage.setItem("isr-merch-land", c); } catch (e) { /* private window */ } }
function drawLand() { const f = freeFrom(LAND); $("#mLand").value = LAND; $("#mLandFree").innerHTML = f ? t("Free shipping from {amount}.", { amount: `<b>${esc(eur(f))}</b>` }) : ""; }

// net price of one unit: the published one includes the DJ name, with the logo alone it costs namePart less (the same in scripts/merch_orders.py price())
const priceOf = (p, plus, logo) => SHOP.products[p].price + plus - (logo ? SHOP.namePart : 0);
// "39,90 € (incl. 4,99 € for your name print)", without the brackets for the logo alone
const priceHtml = (p, plus, logo) => esc(eur(priceOf(p, plus, logo))) + (logo ? "" : ` <span class="mnamep">(${t("incl. {amount} for your name print", { amount: esc(eur(SHOP.namePart)) })})</span>`);
function total(items, country, pct = 0) {
  const goods = items.reduce((a, i) => a + priceOf(i.p, sizesOf(i.p, i.color).find(s => s.s === i.size).plus, i.logo) * i.qty, 0);
  const off = Math.floor((goods * pct + 50) / 100);
  if (!country) return { goods, off };
  const rate = SHOP.ship[zone(country)], free = freeFrom(country);
  const first = {}, box = k => SHOP.parcel?.[k] || "", of = i => rate[`${i.p}|${i.size}`] || rate[i.p]; // mugs, caps and cases come in parcels of their own, each with its dearest first piece
  for (const i of items) first[box(i.p)] = Math.max(first[box(i.p)] || 0, of(i)[0] - of(i)[1]);
  const ship = free && goods >= free ? 0 : Object.values(first).reduce((a, b) => a + b, 0) + items.reduce((a, i) => a + of(i)[1] * i.qty * SHOP.products[i.p].pack, 0);
  const vat = SHOP.eu.includes(country) ? Math.floor(((goods - off + ship) * SHOP.vat + 50) / 100) : 0;
  return { goods, off, ship, vat, total: goods - off + ship + vat };
}

let RUN = 0;
const inTime = p => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 20000))]);
const shopNote = s => { const b = $("#miniShop"); if (!b) return; b.classList.remove("hidden"); b.innerHTML = `<div class="card"><p class="mute small" role="status">${s}</p></div>`; };
export async function startMerch(me, acc, unsub) {
  if (started) return; started = true; ME = me; ACC = acc;
  const box = $("#miniShop"), run = ++RUN;
  // on a weak connection: "Loading…" until everything is there, two more attempts, then a message; the next tap on the tab tries again
  for (let i = 0; ; i++) {
    try { const [d] = await inTime(Promise.all([fsM.getDoc(fsM.doc(db, "public", "merchShop")), loadFont()])); if (run !== RUN) return; SHOP = d.exists() ? d.data() : null; break; }
    catch (err) { console.warn("shop", err); if (run !== RUN) return; if (i < 2) { await new Promise(r => setTimeout(r, 1500)); if (run !== RUN) return; continue; } started = false; return shopNote(t("Could not load right now. Please try again later.")); }
  }
  if (!SHOP || !(SHOP.open || SHOP.preview || acc.test) || !Object.values(SHOP.products).every(p => p.colors)) { box.classList.add("hidden"); $("#oldShop").classList.remove("hidden"); return; }
  LOOK = !SHOP.open && !acc.test;
  try { const c = localStorage.getItem("isr-merch-land"); if (LANDS.includes(c) && !SHOP.blocked.includes(c)) LAND = c; } catch (e) { /* private window */ }
  box.innerHTML = `<div class="card hidden" id="mSent"><p class="msg ok" role="status" style="margin:0">${t("Thanks! Your order is in. It goes to print as soon as the payment is confirmed.")}</p><button type="button" class="btn ghost momine hidden" data-go="orders"></button></div>
    <div class="card" id="mShopCard"><button type="button" class="btn ghost momine hidden" data-go="orders"></button><h2 tabindex="-1">${t("Your personal merch")}</h2>
      <p>${t("Made just for you with your DJ name and shipped worldwide.")}</p>${LOOK ? `<p class="mlook">${t("Have a look around and try everything out. You can't order yet: the shop opens soon, and we'll tell you right here in Mission Control.")}</p>` : ""}
      ${LOOK ? "" : offerText()}<div class="mland"><label for="mLand">${t("Delivery country")}</label><select id="mLand"><option value=""></option>${landOptions()}</select><p id="mLandFree" class="small" role="status"></p></div><div class="mcats" id="mCats" role="group" aria-label="${esc(t("Categories"))}"></div><div id="mShop"></div></div>
    <div class="card hidden" id="mStepCart"><h2 tabindex="-1">${t("Your cart")}</h2><ul class="list" id="mItems"></ul><div id="mCartSum"></div>
      <div class="actions"><button type="button" class="btn" data-go="address"${LOOK ? " disabled" : ""}>${LOOK ? t("Orders open soon") : t("Continue") + " →"}</button><button type="button" class="btn ghost" data-go="shop">${t("Keep shopping")}</button></div></div>
    <div class="card hidden" id="mStepAddress"><button type="button" class="btn ghost" data-go="cart">← ${t("Your cart")}</button><h2 tabindex="-1" style="margin-top:18px">${t("Shipping address")}</h2><div id="mAddress"></div></div>
    <div class="card hidden" id="mOrders"><button type="button" class="btn ghost" data-go="shop">← ${t("Your personal merch")}</button><h2 tabindex="-1" style="margin-top:18px">${t("Your orders")}</h2><ul class="list" id="mOrderList"></ul></div><div class="mbar hidden" id="mBar" role="status"></div>`;
  drawLand();
  $("#mLand").addEventListener("change", e => { setLand(e.target.value); $("#mAddress").innerHTML = ""; drawLand(); drawCart(); });
  box.onclick = e => { const g = e.target.closest("[data-go]"); if (g) go(g.dataset.go); };
  $("#mItems").addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (!b) return; const { i, d } = b.dataset, x = CART[+i];
    x.qty = +d ? Math.min(SHOP.maxQty, x.qty + +d) : 0; if (x.qty < 1) CART.splice(+i, 1); drawCart();
    (CART.length ? $(`#mItems [data-i="${i}"][data-d="${d}"]`) || $("#mStepCart h2") : $("#mShopCard h2")).focus(); });
  $("#mCartSum").addEventListener("change", e => { if (e.target.id !== "mVoucher") return; pick = e.target.value; drawCart(); $("#mVoucher").focus(); });
  if (new URLSearchParams(location.search).get("shop") === "paid") { sent = true; history.replaceState(null, "", location.pathname + location.hash); } // back from Stripe (paid.html)
  box.classList.remove("hidden"); // the link to the Spreadshop is only for those without this shop; in the preview it stays for those with credit to spend there (portal.css)
  $("#oldShop").classList.toggle("hidden", !LOOK); $("#oldShop").classList.toggle("mold", LOOK); if (!LOOK) $("#shopCredit").classList.add("away");
  const modelPick = (z, size) => `<select data-size aria-label="${esc(t("Choose your phone model"))}"><option value="">${esc(t("Choose your phone model"))}</option>${[["iPhone", "iPhone "], ["Samsung Galaxy", "Samsung Galaxy "]].map(([g, start]) =>
    `<optgroup label="${g}">${z.filter(s => s.s.startsWith(start)).map(s => `<option value="${esc(s.s)}"${s.s === size ? " selected" : ""}>${esc(s.s.replace("Samsung ", ""))}</option>`).join("")}</optgroup>`).join("")}</select>`;
  const card = (k, color, size, all, logo) => { const p = SHOP.products[k], few = !all && p.colors.length > FEW + 1, z = sizesOf(k, color), cur = z.find(s => s.s === size) || (mustPick(k) ? null : z.find(s => s.s === "L") || z[0]);
    return `<button type="button" class="mpic" data-zoom aria-label="${esc(label(k))}">${preview(k, color, logo ? "" : acc.name, size)}</button><h3>${esc(label(k))}</h3><p class="mprice">${priceHtml(k, cur?.plus || 0, logo)}</p>
      <div class="mcolors" role="group" aria-label="${esc(label(k))}">${p.colors.filter((x, i) => !few || i < FEW).map(x => `<button type="button" data-color="${x.c}" style="--c:${swatch(x.c)}" title="${esc(colorName(x.c))}" aria-label="${esc(colorName(x.c))}" aria-pressed="${x.c === color}"></button>`).join("")}${few ? `<button type="button" class="more" data-more aria-expanded="false">+${p.colors.length - FEW}</button>` : ""}</div>
      <p class="mute small mcname">${esc(colorName(color))}</p>
      ${k === "case" ? modelPick(z, size) : z.length > 1 ? `<select data-size aria-label="${esc(mustPick(k) || t("Size"))}">${mustPick(k) ? `<option value="">${esc(mustPick(k))}</option>` : ""}${z.map(s => `<option value="${esc(s.s)}"${s === cur ? " selected" : ""}>${esc(sizeName(k, s.s))}${s.plus ? ` (+${esc(eur(priceOf(k, s.plus, logo) - priceOf(k, 0, logo)))})` : ""}</option>`).join("")}</select>` : ""}${SIZES[k] ? `<button type="button" class="msizes" data-sizes>${t("Size chart")}</button>` : ""}
      <label class="mcredit"><input type="checkbox" data-logo${logo ? " checked" : ""}> <span>${t("Only the logo, without my DJ name")} <span class="mlogop">(${esc(eur(priceOf(k, cur?.plus || 0, true)))})</span></span></label>
      <button type="button" class="btn" data-add>${t("Add to cart")}</button><p class="small mnote" role="status"></p>`; };
  // one grid per category, built when it is opened for the first time, so only its pictures are loaded and every choice stays
  const cats = Object.keys(CATS).filter(c => CATS[c].some(k => SHOP.products[k]));
  const openCat = c => { let g = $(`#mShop [data-cat="${c}"]`);
    if (!g) { g = document.createElement("div"); g.className = "mshop"; g.dataset.cat = c; $("#mShop").append(g);
      g.innerHTML = CATS[c].filter(k => SHOP.products[k]).map(k => { const l = SHOP.products[k].colors, c = (l.find(x => x.c === START[k]) || l[0]).c; return `<div class="mprod" data-p="${k}" data-c="${c}">${card(k, c)}</div>`; }).join(""); }
    for (const x of $("#mShop").children) x.classList.toggle("hidden", x !== g);
    for (const x of $("#mCats").children) x.setAttribute("aria-pressed", x.dataset.cat === c); };
  $("#mCats").innerHTML = cats.map(c => `<button type="button" data-cat="${c}">${esc(catName(c))}</button>`).join("");
  $("#mCats").addEventListener("click", e => { const b = e.target.closest("[data-cat]"); if (b) openCat(b.dataset.cat); });
  openCat(cats[0]);
  const draw = (el, color) => { const size = el.querySelector("[data-size]")?.value; el.dataset.c = color; el.innerHTML = card(el.dataset.p, color, size, el.dataset.all, el.dataset.logo); };
  // the picture in large, closed with the button, Esc or a tap beside it
  const zoom = el => { const d = document.createElement("dialog"); d.className = "mzoom"; d.setAttribute("aria-label", `${label(el.dataset.p)} · ${colorName(el.dataset.c)}`);
    d.innerHTML = `<div>${preview(el.dataset.p, el.dataset.c, el.dataset.logo ? "" : acc.name, el.querySelector("[data-size]")?.value)}</div><button type="button" class="btn">${t("Close")}</button>`;
    d.addEventListener("click", e => { if (!e.target.closest("svg")) d.close(); }); d.addEventListener("close", () => d.remove());
    document.body.append(d); d.showModal(); };
  // how big every size is; centimetres with inches below, shoe sizes as they are
  const sizeChart = el => { const k = el.dataset.p, [kind, cols, rows] = SIZES[k], now = el.querySelector("[data-size]")?.value, d = document.createElement("dialog");
    const half = (v, f) => [v].flat().map(n => (Math.round(n / f * 2) / 2).toLocaleString(LOC)).join("–"), cell = v => typeof v === "string" ? v : `${half(v, 1)} <small>(${half(v, 2.54)}″)</small>`;
    d.className = "msizebox"; d.setAttribute("aria-label", `${t("Size chart")} · ${label(k)}`);
    d.innerHTML = `<h3>${esc(label(k))}</h3><p class="mute small">${t(kind === "shoe" ? "Shoe size" : kind === "body" ? "Measured on your body, in cm (inches)." : "Measured on the article lying flat, in cm (inches). Up to 5 cm more or less is possible.")}</p>
      <table><thead><tr><th scope="col">${t("Size")}</th>${cols.map(c => `<th scope="col">${t(c)}</th>`).join("")}</tr></thead><tbody>${Object.entries(rows).filter(([s]) => sizesOf(k, el.dataset.c).some(z => z.s === s)).map(([s, v]) => `<tr${s === now ? ' class="on"' : ""}><th scope="row">${esc(sizeName(k, s))}</th>${v.map(x => `<td dir="ltr">${cell(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>
      <button type="button" class="btn">${t("Close")}</button>`;
    d.addEventListener("click", e => { if (e.target === d || e.target.closest(".btn")) d.close(); }); d.addEventListener("close", () => d.remove());
    document.body.append(d); d.showModal(); };
  $("#mShop").addEventListener("change", e => { const el = e.target.closest(".mprod");
    if (e.target.matches("[data-logo]")) { el.dataset.logo = e.target.checked ? "1" : ""; draw(el, el.dataset.c); el.querySelector("[data-logo]").focus(); return; }
    if (el.dataset.p === "case") { draw(el, el.dataset.c); el.querySelector("[data-size]").focus(); return; } // shows the case of this phone
    const z = sizesOf(el.dataset.p, el.dataset.c).find(s => s.s === e.target.value);
    el.querySelector(".mprice").innerHTML = priceHtml(el.dataset.p, z?.plus || 0, el.dataset.logo); const l = el.querySelector(".mlogop"); if (l) l.textContent = `(${eur(priceOf(el.dataset.p, z?.plus || 0, true))})`; });
  $("#mShop").addEventListener("click", e => { const el = e.target.closest(".mprod"), c = e.target.closest("[data-color]");
    if (c) { draw(el, c.dataset.color); el.querySelector(`[data-color="${c.dataset.color}"]`).focus(); return; }
    if (e.target.closest("[data-zoom]")) return zoom(el);
    if (e.target.closest("[data-sizes]")) return sizeChart(el);
    if (e.target.closest("[data-more]")) { el.dataset.all = "1"; draw(el, el.dataset.c); el.querySelectorAll("[data-color]")[FEW].focus(); return; }
    if (!e.target.closest("[data-add]")) return;
    if (!LAND) { $("#mLandFree").textContent = t("Please choose your delivery country first."); $("#mLand").focus(); $("#mShopCard h2").scrollIntoView({ block: "start" }); return; }
    const p = el.dataset.p, color = el.dataset.c, size = el.querySelector("[data-size]")?.value || "", note = noShip(p) ? t("We can't ship this item to your delivery country.") : mustPick(p) && !size ? mustPick(p) : "";
    el.querySelector(".mnote").textContent = note; if (note) { el.querySelector("[data-size]")?.focus(); return; }
    const logo = !!el.dataset.logo, have = CART.find(i => i.p === p && i.color === color && i.size === size && !!i.logo === logo);
    if (have) have.qty = Math.min(SHOP.maxQty, have.qty + 1); else CART.push({ p, color, size, qty: 1, ...(logo ? { logo } : {}) });
    sent = false; drawCart();
    const b = e.target.closest("[data-add]"); b.textContent = "✓ " + t("Your cart"); setTimeout(() => { if (b.isConnected) b.textContent = t("Add to cart"); }, 1500); });
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "merchOrders"), fsM.where("uid", "==", me.uid)), s => {
    ORDERS = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.t?.seconds || 0) - (a.t?.seconds || 0)); drawOrders();
    const c = ORDERS.find(o => o.ship)?.ship.country; if (!LAND && LANDS.includes(c)) { LAND = c; drawLand(); }
    if (view !== "shop") drawCart();
  }, () => {}));
  const redraw = () => { if (view !== "shop") drawCart(); };
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "spins"), fsM.where("uid", "==", me.uid)), s => { SPINS = s.docs.map(d => ({ id: d.id, ...d.data() })); redraw(); }, () => {}));
  unsub.push(fsM.onSnapshot(fsM.doc(db, "wallet", me.uid), d => { WALLET = d.exists() ? +d.data().available || 0 : 0; redraw(); }, () => {}));
}

const itemText = i => `${i.qty} × ${what(i)}`;

// "Your orders" (Dragan 01.01.2027): an own view, opened with the button at the top of the shop, which is there from the first order on
const STEPS = ["Ordered", "In production", "Shipped"];
// an order is saved right before the payment, so one that was never paid stays out of the list
const bought = () => ORDERS.filter(o => o.status !== "new" || pending().includes(o));
function orderCard(o) {
  const n = ["paid", "production", "shipped"].indexOf(o.status === "new" ? "paid" : o.status), a = o.ship || {}, p = o.pay || total(o.items, a.country, o.promo ? SHOP.promo?.pct : 0), off = (+o.creditShop || 0) + (+o.creditWallet || 0) || +o.credit || 0;
  const pic = i => { const s = SHOP.products[i.p] ? preview(i.p, i.color, i.logo ? "" : o.name || ACC.name, i.size) : ""; return s.slice(0, s.indexOf("</svg>") + 6); };
  return `<li class="morder"><div class="mohead"><b dir="ltr">${esc(o.id.slice(0, 8).toUpperCase())}</b>${o.t?.seconds ? `<span class="mute small">${esc(new Date(o.t.seconds * 1000).toLocaleDateString(LOC, { day: "numeric", month: "long", year: "numeric" }))}</span>` : ""}${n < 0 ? `<span class="pill late">${t("Cancelled")}</span>` : ""}</div>
    ${n < 0 ? "" : `<ol class="msteps">${STEPS.map((s, i) => `<li${i <= n ? ' class="on"' : ""}${i === n ? ' aria-current="step"' : ""}>${t(s)}</li>`).join("")}</ol>`}
    ${(o.track || []).filter(x => /^https:\/\//.test(x.url)).map(x => `<p><a class="btn" href="${esc(x.url)}" target="_blank" rel="noopener">${t("Track your parcel")} →</a></p>`).join("")}
    ${(o.items || []).map(i => `<div class="moitem"><span class="mthumb">${pic(i)}</span><span>${esc(itemText(i))}</span></div>`).join("")}
    <div class="mofoot"><table class="msum">${p.goods == null ? "" : row(t("Subtotal"), esc(eur(+p.goods))) + (+p.off ? row(t("Opening offer"), "−" + esc(eur(+p.off))) : "") + row(t("Shipping"), esc(eur(+p.ship))) + (+p.vat ? row(t("VAT {pct}%", { pct: SHOP.vat }), esc(eur(+p.vat)), "mute") : "")}${p.total == null ? "" : row(t("Total"), esc(eur(+p.total)), "sum")}${off ? row(t("Your credit"), "−" + esc(eur(off))) : ""}</table>
      ${a.name ? `<div class="small"><b>${t("Shipping address")}</b><br>${[a.name, a.address1, a.address2, [a.zip, a.city].filter(Boolean).join(" "), a.state, a.country && new Intl.DisplayNames([LOC], { type: "region" }).of(a.country)].filter(Boolean).map(esc).join("<br>")}</div>` : ""}</div></li>`;
}
function drawOrders() {
  const l = bought(), box = $("#mOrders"); if (!box) return;
  document.querySelectorAll("#miniShop .momine").forEach(b => { b.classList.toggle("hidden", !l.length); b.textContent = `${t("Your orders")} (${l.length})`; });
  $("#mOrderList").innerHTML = l.map(orderCard).join("");
}

const say = (s, k) => { const m = $("#mMsg"); if (m) { m.textContent = s; m.className = "msg " + (k || ""); } };

// credit in cents: shop vouchers won on the prize wheel, one per order (chosen in the cart, the best one first), plus the Fast-Track credit
// (scripts/merch_orders.py checks both again and takes them off)
const pending = () => ORDERS.filter(o => o.status === "new" && (o.stripe || DONE.includes(o.id)));
const worth = x => VALUE[x.prize] * 100;
function vouchers() {
  if (LOOK) return []; // nothing to pay with before the opening
  const used = [...ORDERS.filter(o => ["paid", "production", "shipped"].includes(o.status) && +o.creditShop), ...pending()].map(o => o.voucher);
  return SPINS.filter(x => VALUE[x.prize] && x.spun && !x.test && !x.claim && !x.payout && !used.includes(x.id)).sort((a, b) => worth(b) - worth(a));
}
const wallet = () => Math.max(0, Math.round(WALLET * 100) - pending().reduce((a, o) => { const v = SPINS.find(x => x.id === o.voucher); return a + Math.max(0, (+o.credit || 0) - (v ? worth(v) : 0)); }, 0));
let pick = null; // null: not chosen yet, "": no voucher, or the id
// opening offer (Dragan 01.01.2027, PROMO in scripts/merch_orders.py): percent off the articles, either this or a voucher. Until somebody chooses, what saves more
const offer = () => SHOP?.promo && Date.now() < SHOP.promo.until ? SHOP.promo : null;
const voucher = () => { const l = vouchers(); if (pick === "") return null; const v = l.find(x => x.id === pick); if (v || !l[0]) return v || null;
  const of = offer(), a = LAND && !CART.some(i => noShip(i.p)) ? LAND : ""; if (!of) return l[0];
  const [x, y] = [0, of.pct].map(p => { const s = total(CART, a, p); return s.total ?? s.goods - s.off; }); return x - y >= Math.min(worth(l[0]), x) ? null : l[0]; };
const pct = () => voucher() ? 0 : offer()?.pct || 0;
const offRow = s => s.off ? row(`${t("Opening offer")} (${new Intl.NumberFormat(LOC, { style: "percent" }).format(pct() / 100)})`, "−" + esc(eur(s.off))) : "";
function offerText() { const o = offer(); return !o ? "" : `<p class="mlook"><b>${t("Opening offer: {pct}% off everything", { pct: o.pct })}</b><br>${t("Until {date}, midnight Ibiza time.", { date: new Date(o.until - 1000).toLocaleDateString(LOC, { timeZone: "Europe/Madrid", weekday: "long", day: "numeric", month: "long" }) })} ${t("You can use either the offer or a voucher, not both.")}</p>`; }
// {v, off, credit, pay} for an order of this sum: first the voucher, then the credit
function paid(sum) { const v = voucher(), off = v ? Math.min(worth(v), sum) : 0, c = useCredit ? Math.min(wallet(), sum - off) : 0; return { v, off, credit: c, pay: sum - off - c }; }
const vName = v => t({ shop: "€10 shop voucher", shop15: "€15 shop voucher", shop5: "€5 shop voucher", shop10: "€10 shop voucher" }[v.prize]);
const vDate = v => v.charge ? " · " + new Date(v.charge + "T12:00:00Z").toLocaleDateString(LOC, { timeZone: "UTC", day: "numeric", month: "short" }) : "";
function voucherPick() {
  const l = vouchers(), v = voucher(); if (!l.length) return "";
  return `<div class="mland"><label for="mVoucher">${t("Voucher")}</label><select id="mVoucher">${l.map(x => `<option value="${esc(x.id)}"${x === v ? " selected" : ""}>${esc(vName(x) + vDate(x))}</option>`).join("")}<option value=""${v ? "" : " selected"}>${offer() ? t("Opening offer: {pct}% off everything", { pct: offer().pct }) : t("No voucher")}</option></select>
    <p class="mute small">${t(offer() ? "You can use either the offer or a voucher, not both." : "Only one voucher can be used per order.")}</p></div>`;
}

// how much is missing for free shipping, shown in the bar, the cart and beside the address
const freeInfo = goods => { const f = freeFrom(LAND); return !f ? "" : `<div class="mfree"><p>${goods >= f ? "✓ " + t("Your order ships for free.")
  : t("Only {amount} to go for free shipping", { amount: `<b>${esc(eur(f - goods))}</b>` })}</p><span><i style="width:${Math.min(100, goods / f * 100)}%"></i></span></div>`; };
const row = (a, b, c = "") => `<tr class="${c}"><td>${a}</td><td>${b}</td></tr>`;

// "shop" with the products, "cart", "address" with the payment, or "orders"
let view = "shop";
function go(v) {
  if (LOOK && v === "address") return;
  view = v; drawCart();
  const box = $("#miniShop"), top = v === "shop" && !sent ? $("#mShop") : box;
  if (box.getBoundingClientRect().top < 0 || v !== "shop") top.scrollIntoView({ block: "start" });
  $(v === "address" ? "#mStepAddress h2" : v === "cart" ? "#mStepCart h2" : v === "orders" ? "#mOrders h2" : "#mShopCard h2").focus({ preventScroll: true });
}

function drawCart() {
  if (view === "orders" ? !bought().length : !CART.length || !LAND) view = "shop";
  const bad = CART.some(i => noShip(i.p)); if (bad && view === "address") view = "cart"; // has to be removed first
  $('#mStepCart [data-go="address"]').disabled = bad || LOOK;
  $("#mShopCard").classList.toggle("hidden", view !== "shop");
  $("#mOrders").classList.toggle("hidden", view !== "orders");
  $("#mStepCart").classList.toggle("hidden", view !== "cart");
  $("#mStepAddress").classList.toggle("hidden", view !== "address");
  $("#mSent").classList.toggle("hidden", !sent); drawLand();
  const { goods } = total(CART), n = CART.reduce((a, i) => a + i.qty, 0), bar = $("#mBar");
  bar.classList.toggle("hidden", view !== "shop" || !n);
  bar.innerHTML = n ? `<div><button type="button" class="btn" data-go="cart">${t("Your cart")} (${n}) · ${esc(eur(goods))}</button></div>${freeInfo(goods)}` : "";
  if (view === "cart") {
    $("#mItems").innerHTML = CART.map((x, i) => { const pic = preview(x.p, x.color, x.logo ? "" : ACC.name, x.size);
      return `<li class="mline"><span class="mthumb">${pic.slice(0, pic.indexOf("</svg>") + 6)}</span><span class="mwhat">${esc(what(x))}<small class="mute">${esc(eur(total([{ ...x, qty: 1 }]).goods))}</small>${noShip(x.p) ? `<small class="merr">${t("We can't ship this item to your delivery country.")}</small>` : ""}</span>
      <span class="mqty"><button type="button" data-i="${i}" data-d="-1" aria-label="${esc(x.qty > 1 ? "−1" : t("Remove"))}">−</button><b>${x.qty}</b><button type="button" data-i="${i}" data-d="1" aria-label="+1"${x.qty >= SHOP.maxQty ? " disabled" : ""}>+</button>
        <button type="button" class="mdel" data-i="${i}" data-d="0">${t("Remove")}</button></span>
      <b class="msumline">${esc(eur(total([x]).goods))}</b></li>`; }).join("");
    $("#mCartSum").innerHTML = freeInfo(goods) + `<table class="msum">${row(t("Subtotal"), esc(eur(goods)), "sum")}${offRow(total(CART, "", pct()))}${voucher() ? row(esc(vName(voucher())), "−" + esc(eur(worth(voucher())))) : ""}</table>` + voucherPick();
  }
  if (view === "address") { if (!$("#mForm")) addressForm(); drawSum(); }
}

// only built once, so nothing typed gets lost
function addressForm() {
  const old = ORDERS.find(o => o.ship)?.ship || {}, last = old.country === LAND ? old : { name: old.name, phone: old.phone }; // an old address only fits its own country
  const f = (id, text, auto, req = true, max = 100) => `<div><label for="m_${id}">${text}</label><input id="m_${id}" name="${id}" autocomplete="shipping ${auto}" maxlength="${max}"${req ? " required" : ""} value="${esc(last[id] || "")}"></div>`;
  $("#mAddress").innerHTML = `<form id="mForm" onsubmit="return false">
      <label for="m_country">${t("Country")}</label><select id="m_country" name="country" autocomplete="shipping country" required><option value=""></option>${landOptions()}</select>
      ${f("name", t("First and last name"), "name")}${f("address1", t("Street and house number"), "address-line1")}${f("address2", t("Address line 2 (optional)"), "address-line2", false)}
      <div class="row">${f("zip", t("Postcode"), "postal-code", false, 20)}${f("city", t("City"), "address-level2")}</div>
      <div id="mState" class="hidden"><label for="m_state">${t("State / province")}</label><select id="m_state" name="state" autocomplete="shipping address-level1"></select></div>
      ${f("phone", t("Phone (optional, for the courier)"), "tel", false, 30)}</form>
    <label class="mcredit hidden" id="mCredit"><input type="checkbox" checked> <span></span></label><div id="mSum"></div>
    <p class="mute small hidden" id="mCustoms">${t("Outside the EU, customs fees may apply on delivery.")}</p>
    <p class="mute small">${t("Everything is made only for you, so we can't take it back or exchange it. If something arrives damaged or misprinted, write to residents@ibizastardustradio.com.")}</p>
    ${payWallet ? `<button type="button" class="btn paycard hidden" data-stripe aria-label="${payWallet === "apple-pay" ? "Apple Pay" : "Google Pay"}"><img src="../img/pay/${payWallet}.svg" alt="" class="wal"></button>` : ""}<button type="button" class="btn ghost paycard hidden" data-stripe id="mCard" aria-label="${esc(t("Pay by card"))}">${payIcons()}</button><div id="mPP" style="max-width:360px;margin-top:12px"></div><button type="button" class="btn hidden" id="mFree">${t("Order now")}</button><p class="msg" id="mMsg" role="status"></p>`;
  const states = keep => { const c = $("#m_country").value, l = STATES[c];
    $("#mState").classList.toggle("hidden", !l);
    $("#m_state").innerHTML = l ? `<option value=""></option>` + l.split(" ").map(x => `<option${keep === x ? " selected" : ""}>${x}</option>`).join("") : "";
    $("#mCustoms").classList.toggle("hidden", !c || SHOP.eu.includes(c)); };
  states(last.state);
  $("#m_country").addEventListener("change", e => { setLand(e.target.value); drawLand(); states(); if (CART.some(i => noShip(i.p))) return go("cart"); drawSum(); });
  $("#mCredit input").checked = useCredit; $("#mCredit input").addEventListener("change", e => { useCredit = e.target.checked; drawSum(); });
  $("#mFree").addEventListener("click", async e => { // everything paid with credit
    const to = address(), b = e.target; if (!to) return;
    b.disabled = true; say("");
    try { ref = fsM.doc(fsM.collection(db, "merchOrders")); await fsM.setDoc(ref, order(CART.map(i => ({ ...i })), to, "")); finished(true); }
    catch (err) { b.disabled = false; say(t("Could not load right now. Please try again later."), "err"); }
  });
  stripeBtns().forEach(b => b.addEventListener("click", cardPay));
  const box = $("#mPP");
  // card payments only while the Mac mini is there to make the payment link (scripts/merch_orders.py card_run)
  fsM.getDoc(fsM.doc(db, "public", "merchCard")).then(d => { const seen = d.data()?.seen; CARD = !!seen && Date.now() - seen.toMillis() < 6 * 6e4; }, () => { CARD = false; })
    .then(() => { if ($("#mPP") === box) { drawSum(); paypal(); } });
}

// The cheapest way for us on top (Dragan 01.01.2027): Apple Pay on iPhone and iPad or Google Pay on Android, then card, then PayPal. The first
// two both open Stripe's page for this order, which has the button of the wallet on top.
const payWallet = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? "apple-pay"
  : /Android/.test(navigator.userAgent) && /Chrome\//.test(navigator.userAgent) ? "google-pay" : "";
const payIcons = () => ["visa", "mastercard", "amex", "diners", "discover", "jcb", "unionpay"].map(n => `<img src="../img/pay/${n}.svg" alt="">`).join("");
const stripeBtns = () => document.querySelectorAll("#mAddress [data-stripe]");

// The order is saved first; the Mac mini answers within seconds with a payment link for exactly this order (order.payUrl). In the browser
// Stripe's page replaces this one and comes back to paid.html; our apps open it in Safari or Chrome, this page stays and sees the payment.
async function cardPay() {
  const to = address(), lock = on => stripeBtns().forEach(b => { b.disabled = on; }); if (!to || !CART.length) return;
  const items = CART.map(i => ({ ...i })), doc = { ...order(items, to, ""), card: true }, same = JSON.stringify([items, to, doc.credit, doc.voucher, doc.promo]);
  lock(true); say(t("Loading…"));
  try {
    if (open?.same !== same) { // the same order again after going back: same link, so it can't be paid twice
      open?.off(); const o = open = { same, off() {} };
      const id = fsM.doc(fsM.collection(db, "merchOrders")); await fsM.setDoc(id, doc);
      o.url = await inTime(new Promise((ok, no) => { o.off = fsM.onSnapshot(id, d => { const x = d.data(); if (x?.payUrl) ok(x.payUrl); if (x?.payError) no(new Error("order"));
        if (x && (x.stripe || x.status !== "new") && open === o) { o.off(); open = null; ref = id; finished(); } }, no); }));
    }
    location.href = `${open.url}?prefilled_email=${encodeURIComponent(ME.email || "")}`;
    say(t("The payment page is open. As soon as you have paid, you will see it here."));
  } catch (err) { console.error(err); open?.off(); open = null; say(t("Could not load right now. Please try again later."), "err"); }
  lock(false);
}

const order = (items, ship, oid) => { const promo = !!pct(), p = paid(total(items, ship.country, pct()).total), c = p.off + p.credit;
  return { uid: ME.uid, slug: ACC.slug, name: ACC.name, items, ship, order: oid, status: "new", t: fsM.serverTimestamp(), ...(c ? { credit: c, ...(p.v ? { voucher: p.v.id } : {}) } : {}), ...(promo ? { promo } : {}) }; };
function finished(free) {
  $("#mSent p").textContent = free ? t("Thanks!") : t("Thanks! Your order is in. It goes to print as soon as the payment is confirmed.");
  DONE.push(ref.id); CART = []; pick = null; sent = true; $("#mAddress").innerHTML = ""; drawOrders(); go("shop"); }

function drawSum() {
  const s = total(CART, $("#m_country").value, pct()), p = paid(s.total || 0), free = s.total > 0 && !p.pay;
  $("#mCredit").classList.toggle("hidden", !wallet()); $("#mCredit span").textContent = `${t("Pay with my credit")} (${eur(wallet())})`;
  $("#mPP").classList.toggle("hidden", free); stripeBtns().forEach(b => b.classList.toggle("hidden", free || !CARD || !SHOP.ready || !(p.pay >= 50))); $("#mFree").classList.toggle("hidden", !free || !SHOP.ready);
  $("#mSum").innerHTML = freeInfo(s.goods) + `<table class="msum">${row(t("Subtotal"), esc(eur(s.goods)))}${offRow(s)}${s.total == null ? "" : row(t("Shipping"), esc(eur(s.ship)))
    + (s.vat ? row(t("VAT {pct}%", { pct: SHOP.vat }), esc(eur(s.vat)), "mute") : "") + row(t("Total"), esc(eur(s.total)), "sum") + (p.v ? row(esc(vName(p.v)), "−" + esc(eur(p.off))) : "") + (p.credit ? row(t("Your credit"), "−" + esc(eur(p.credit))) : "") + (p.pay < s.total ? row(t("To pay"), esc(eur(p.pay)), "sum") : "")}</table>`;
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
      ...(CARD ? { fundingSource: window.paypalMerch.FUNDING.PAYPAL } : {}), // PayPal's own card button would be a second one
      style: { shape: "pill", label: "pay" },
      onClick: (d, actions) => { to = address(); if (!to || !CART.length) return actions.reject(); say(""); return actions.resolve(); },
      createOrder: async (d, actions) => {
        ref = fsM.doc(fsM.collection(db, "merchOrders")); items = CART.map(i => ({ ...i }));
        const doc = order(items, to, "");
        oid = await actions.order.create({
          purchase_units: [{ custom_id: "merch:" + ref.id, description: "ISR merch", amount: { currency_code: "EUR", value: ((total(items, to.country, doc.promo ? SHOP.promo.pct : 0).total - (doc.credit || 0)) / 100).toFixed(2) } }],
          application_context: { shipping_preference: "NO_SHIPPING", brand_name: "Ibiza Stardust Radio" } });
        // saved before the payment, so a paid order never lacks its address; without a payment the server deletes it
        await fsM.setDoc(ref, { ...doc, order: oid });
        return oid;
      },
      onApprove: async (d, actions) => {
        try { await actions.order.capture(); } catch (e) { say(t("PayPal could not start. Please try again later."), "err"); return; }
        finished();
      },
      onError: () => say(t("PayPal could not start. Please try again later."), "err")
    }).render("#mPP");
  } catch (err) { pp = null; if ($("#mPP")) $("#mPP").innerHTML = `<p class="mute small">${t("Could not load right now. Please try again later.")}</p>`; }
}

export function stopMerch() { open?.off(); open = null; CARD = false; started = sent = false; view = "shop"; SHOP = null; CART = []; ORDERS = []; RUN++; shopNote(t("Loading…")); $("#oldShop")?.classList.add("hidden"); $("#oldShop")?.classList.remove("mold"); LOOK = false; $("#shopCredit")?.classList.remove("away"); SPINS = []; WALLET = 0; DONE = []; useCredit = true; LAND = ""; pick = null; }
