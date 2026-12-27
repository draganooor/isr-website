// Shop voucher as a gift for a resident (Dragan 27.12.2026): family and friends open the resident's link /gift/?to=<code>
// (refCodes/{code}, made in Mission Control, resident/gift.js), choose an amount and pay with PayPal, no login needed.
// gifts/{id} is written with the PayPal order (custom_id "gift:" + id) before the payment; scripts/gifts.py checks PayPal
// and adds the amount to the resident's credit. Amounts and PayPal client come from public/giftShop.
import { db, fsM, $, esc } from "../portal/fb.js";
import { t, LOC, PAYPAL_LOCALE, languageMenu } from "./i18n.js?v=1";

const eur = x => new Intl.NumberFormat(LOC, { style: "currency", currency: "EUR", minimumFractionDigits: 0 }).format(x);
const main = $("#gift"), code = new URLSearchParams(location.search).get("to") || "";
languageMenu(null, $("#lang"));
document.title = `${t("Shop voucher")} · Ibiza Stardust Radio`;
const note = s => { main.innerHTML = `<div class="card"><p style="margin:0">${esc(s)}</p></div>`; };
const read = (col, id) => fsM.getDoc(fsM.doc(db, col, id)).then(d => d.exists() ? d.data() : null);

async function start() {
  let to, shop;
  try { [to, shop] = await Promise.all([/^[\w-]{8,40}$/.test(code) ? read("refCodes", code) : null, read("public", "giftShop")]); }
  catch (e) { console.error(e); return note(t("Gifts aren't available right now. Please try again later.")); }
  if (!to) return note(t("This gift link isn't valid. Please ask for a new one."));
  const test = to.slug === "isr-test"; // the test login can also try a real payment of 1 €
  if (!shop?.clientId || !(shop.open || test)) return note(t("Gifts aren't available right now. Please try again later."));
  const amounts = [...(test ? [1] : []), ...shop.amounts.map(Number)], name = to.name;
  main.innerHTML = `<span class="mute small">Ibiza Stardust Radio · ${esc(t("Shop voucher"))}</span>
    <h1>${esc(t("A gift for {name}", { name }))}</h1>
    <p>${esc(t("Give {name}, resident DJ at Ibiza Stardust Radio, a voucher for our shop with personal merch.", { name }))}</p>
    <p class="mute small">${esc(t("The voucher can also pay for other features, such as push messages or the show archive. Whatever isn't spent stays available."))}</p>
    <form class="card" id="gForm">
      <fieldset style="margin:0"><legend>${esc(t("Choose an amount"))}</legend><div class="amts">${amounts.map(a =>
        `<label><input type="radio" name="amount" value="${a}"${a === 50 ? " checked" : ""}><span>${esc(eur(a))}</span></label>`).join("")}</div></fieldset>
      <label for="gFrom">${esc(t("Your name (optional)"))}</label>
      <p class="mute small hint">${esc(t("{name} will see who the gift is from.", { name }))}</p>
      <input id="gFrom" maxlength="60" autocomplete="name">
      <div id="gPP" style="max-width:360px;margin-top:22px"></div>
      <p class="msg" id="gMsg" role="status"></p>
    </form>
    <p class="mute small">${esc(t("Questions about your gift? Write to info@ibizastardustradio.com."))}</p>`;
  const form = $("#gForm"), say = s => { $("#gMsg").textContent = s; $("#gMsg").className = "msg err"; };
  form.addEventListener("submit", e => e.preventDefault());
  const failed = () => say(t("The payment didn't go through. Please try again later."));
  let amount = 0;
  try {
    await new Promise((ok, bad) => { const s = document.createElement("script"); s.onload = ok; s.onerror = bad;
      s.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(shop.clientId)}&intent=capture&currency=EUR${PAYPAL_LOCALE ? "&locale=" + PAYPAL_LOCALE : ""}`;
      document.head.appendChild(s); });
    await window.paypal.Buttons({
      style: { shape: "pill", label: "pay" },
      createOrder: async (d, actions) => {
        $("#gMsg").textContent = "";
        amount = +form.elements.amount.value;
        const ref = fsM.doc(fsM.collection(db, "gifts"));
        const order = await actions.order.create({
          purchase_units: [{ custom_id: "gift:" + ref.id, description: "ISR shop voucher", amount: { currency_code: "EUR", value: amount.toFixed(2) } }],
          application_context: { shipping_preference: "NO_SHIPPING", brand_name: "Ibiza Stardust Radio" } });
        // saved before the payment, so a paid gift always finds its resident; without a payment the server deletes it
        await fsM.setDoc(ref, { code, amount, from: $("#gFrom").value.trim(), order, status: "new", t: fsM.serverTimestamp() });
        return order;
      },
      onApprove: async (d, actions) => {
        try { await actions.order.capture(); } catch (e) { console.error(e); return failed(); }
        main.innerHTML = `<div class="card" role="status"><h1 tabindex="-1">${esc(t("Thank you for your gift!"))}</h1>
          <p style="margin-top:18px">${esc(t("As soon as PayPal confirms the payment, the voucher for {amount} appears in {name}'s account, usually within a few minutes.", { amount: eur(amount), name }))}</p>
          <p class="mute small">${esc(t("Questions about your gift? Write to info@ibizastardustradio.com."))}</p></div>`;
        main.querySelector("h1").focus(); scrollTo(0, 0);
      },
      onError: e => { console.error(e); failed(); }
    }).render("#gPP");
  } catch (e) { console.error(e); say(t("Gifts aren't available right now. Please try again later.")); }
}
start();
