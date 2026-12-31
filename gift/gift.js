// Shop voucher as a gift for a resident (Dragan 27.12.2026): family and friends open the resident's link /gift/?to=<code>
// (refCodes/{code}, made in Mission Control, resident/gift.js), choose an amount, see the gift card with their message and
// photo (gift/card.js) and pay by card (Stripe) or with PayPal, no login needed. Either ISR emails the card to the DJ and the voucher is added right
// away, or it is a surprise: the card carries a code the DJ enters in Mission Control, and nobody tells them before.
// gifts/{id} (id = that code) is written before the payment; scripts/gifts.py checks it, credits the voucher and sends the
// emails. Limits and PayPal client come from public/giftShop, Stripe's payment link per amount from public/giftStripe.
import { auth, authM, db, fsM, st, stM, $, esc, shrink } from "../portal/fb.js";
import { toJpeg } from "../portal/photojpeg.js?v=1";
import { t, LANG, PAYPAL_LOCALE, languageMenu } from "./i18n.js?v=3";
import { drawCard, eur } from "./card.js?v=2";

// Stripe shows Apple Pay only in Safari / on iOS and Google Pay only in Chromium browsers, so only show the one that can work here.
const wallet = window.ApplePaySession ? "apple-pay" : /Chrome\//.test(navigator.userAgent) ? "google-pay" : "";
const payIcons = () => [wallet, "visa", "mastercard", "amex", "diners", "discover", "jcb", "unionpay"].filter(Boolean)
  .map((n) => `<img src="../img/pay/${n}.svg" alt=""${n === wallet ? ' class="wal"' : ""}>`).join("");

const main = $("#gift"), to = new URLSearchParams(location.search).get("to") || "";
languageMenu(null, $("#lang"));
document.title = `${t("Shop voucher")} · Ibiza Stardust Radio`;
const note = s => { main.innerHTML = `<div class="card"><p style="margin:0">${esc(s)}</p></div>`; };
const read = (col, id) => fsM.getDoc(fsM.doc(db, col, id)).then(d => d.exists() ? d.data() : null);
const ABC = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // without 0 O 1 I L
function newCode() {
  let s = ""; while (s.length < 12) for (const b of crypto.getRandomValues(new Uint8Array(24))) if (b < 248 && s.length < 12) s += ABC[b % 31];
  return "ISR-" + s.match(/.{4}/g).join("-");
}
// the gift paid by card is remembered while the giver is on Stripe's page, which comes back to /gift/?paid=1
const KEEP = "isr-gift", kept = () => { try { return JSON.parse(localStorage.getItem(KEEP)); } catch { return null; } };
const keep = x => { try { localStorage.setItem(KEEP, JSON.stringify(x)); } catch (e) { console.error(e); } };

// gift: {id, name, amount, self, url (the card)}
function done({ id, name, amount, self, url }) {
  main.innerHTML = `<div class="card"><h1 tabindex="-1" style="outline:none">${esc(t("Thank you for your gift!"))}</h1>
    <p style="margin-top:18px">${esc(self ? t("We won't tell {name} anything. The card gets a code that adds the voucher in Mission Control.", { name })
      : t("As soon as the payment is confirmed, the voucher for {amount} appears in {name}'s account, usually within a few minutes.", { amount: eur(amount), name }))}</p>
    <p>${esc(t("We send the gift card to you as well."))}</p>
    <img id="gCard" src="${esc(url)}" alt="${esc(t("Your gift card"))}">
    <div class="actions"><a class="btn" href="${esc(url)}" download="ISR-gift-card.jpg">${esc(t("Download the card"))}</a>${self ? `<button type="button" class="btn ghost" id="gSend">${esc(t("Send the card to {name} by email after all", { name }))}</button>` : ""}</div>
    <p class="msg" id="gMsg" role="status"></p>
    <p class="mute small">${esc(t("Questions about your gift? Write to info@ibizastardustradio.com."))}</p></div>`;
  $("#gSend")?.addEventListener("click", async e => { const b = e.target; b.disabled = true;
    try { await auth.authStateReady(); await fsM.updateDoc(fsM.doc(db, "gifts", id), { send: true });
      b.remove(); $("#gMsg").textContent = t("Done! {name} gets the card by email within a few minutes.", { name }); $("#gMsg").className = "msg ok"; }
    catch (err) { console.error(err); b.disabled = false; $("#gMsg").textContent = t("That didn't work. Please try again later."); $("#gMsg").className = "msg err"; } });
  main.querySelector("h1").focus(); scrollTo(0, 0);
}

async function start() {
  if (new URLSearchParams(location.search).get("paid")) {
    const k = kept(); if (!k) return note(t("Thank you for your gift!"));
    keep({ ...k, paid: true }); return done(k);
  }
  let who, shop, stripe;
  try { [who, shop, stripe] = await Promise.all([/^[\w-]{8,40}$/.test(to) ? read("refCodes", to) : null, read("public", "giftShop"), read("public", "giftStripe")]); }
  catch (e) { console.error(e); return note(t("Gifts aren't available right now. Please try again later.")); }
  if (!who) return note(t("This gift link isn't valid. Please ask for a new one."));
  const test = who.slug === "isr-test"; // the test login can also try a real payment of 1 €
  if (!shop?.clientId || !(shop.open || test)) return note(t("Gifts aren't available right now. Please try again later."));
  // card payments only while the Mac mini checks them (scripts/gifts.py stripe_run)
  const links = stripe?.seen && Date.now() - stripe.seen.toMillis() < 3 * 36e5 && stripe.links || {};
  const amounts = [...(test ? [1] : []), ...shop.amounts.map(Number)], min = +shop.min, max = +shop.max, name = who.name;
  main.innerHTML = `<span class="mute small">Ibiza Stardust Radio · ${esc(t("Shop voucher"))}</span>
    <h1>${esc(t("A gift for {name}", { name }))}</h1>
    <p>${esc(t("Give {name}, resident DJ at Ibiza Stardust Radio, a voucher for our shop with personal merch.", { name }))}${shop.shop ? "" : " " + esc(t("Our new shop opens soon."))}</p>
    <form class="card" id="gForm" novalidate>
      <fieldset style="margin:0"><legend>${esc(t("Choose an amount"))}</legend><div class="amts">${amounts.map(a =>
        `<label><input type="radio" name="amount" value="${a}"${a === 50 ? " checked" : ""}><span>${esc(eur(a))}</span></label>`).join("")}<label class="wide"><input type="radio" name="amount" value="other"><span>${esc(t("Other amount"))}</span></label></div></fieldset>
      <div id="gOther" class="hidden"><label for="gAmount">${esc(t("Whole euros, {min} to {max}", { min: eur(min), max: eur(max) }))}</label><input id="gAmount" type="number" inputmode="numeric" min="${min}" max="${max}" step="1"></div>
      <p class="mute small" style="margin:10px 0 0">${esc(t("VAT is included in the voucher amount."))}</p>
      <label for="gFrom">${esc(t("Your name (optional)"))}</label><input id="gFrom" maxlength="60" autocomplete="name">
      <label for="gText">${esc(t("Your message (optional)"))}</label><textarea id="gText" maxlength="300" rows="3" dir="auto"></textarea>
      <label for="gPhoto">${esc(t("Your photo for the card (optional)"))}</label><input id="gPhoto" type="file" accept="image/*,.heic">
      <button type="button" class="linkbtn hidden" id="gNoPhoto">${esc(t("Remove the photo"))}</button>
      <fieldset><legend>${esc(t("How should {name} get the gift?", { name }))}</legend>
        <label class="way"><input type="radio" name="way" value="mail" checked><span>${esc(t("Send the card to {name} by email right away", { name }))}</span></label>
        <label class="way"><input type="radio" name="way" value="self"><span>${esc(t("It's a surprise: I'll hand over the card myself"))}<small class="mute">${esc(t("We won't tell {name} anything. The card gets a code that adds the voucher in Mission Control.", { name }))}</small></span></label></fieldset>
      <h2 style="margin-top:30px">${esc(t("Your gift card"))}</h2><canvas id="gCard" role="img" aria-label="${esc(t("Your gift card"))}"></canvas>
      <label for="gMail">${esc(t("Your email"))}</label><p class="mute small hint">${esc(t("We send the gift card to you as well."))}</p>
      <input id="gMail" type="email" maxlength="120" autocomplete="email" required>
      <div style="max-width:360px;margin-top:22px"><button type="button" class="btn hidden" id="gPay" aria-label="${esc(t("Pay by card"))}">${payIcons()}</button><div id="gPP"></div></div>
      <p class="msg" id="gMsg" role="status"></p>
    </form>
    <p class="mute small">${esc(t("Questions about your gift? Write to info@ibizastardustradio.com."))} <a href="../legal/">${esc(t("Legal notice and privacy"))}</a></p>`;
  const form = $("#gForm"), say = s => { $("#gMsg").textContent = s; $("#gMsg").className = "msg err"; };
  const failed = () => say(t("The payment didn't go through. Please try again later."));
  let photo = null;
  const amount = () => { const v = form.elements.amount.value, a = v === "other" ? Number($("#gAmount").value) : +v;
    return amounts.includes(a) || Number.isInteger(a) && a >= min && a <= max ? a : 0; };
  const self = () => form.elements.way.value === "self";
  const card = code => ({ name, amount: amount() || min, from: $("#gFrom").value.trim(), message: $("#gText").value.trim(), photo, code });
  // one drawing at a time, always ending with the latest state
  let busy = false, again = false;
  async function show() {
    if (busy) { again = true; return; } busy = true;
    do { again = false; await drawCard($("#gCard"), card(self() ? "ISR-••••-••••-••••" : "")).catch(e => console.error(e)); } while (again);
    busy = false;
  }
  function changed() {
    $("#gOther").classList.toggle("hidden", form.elements.amount.value !== "other");
    show();
  }
  form.addEventListener("submit", e => e.preventDefault());
  form.addEventListener("input", changed);
  const setPhoto = p => { photo = p; $("#gNoPhoto").classList.toggle("hidden", !p); if (!p) $("#gPhoto").value = ""; show(); };
  $("#gPhoto").addEventListener("change", async e => { const f = e.target.files[0]; if (!f) return setPhoto(null);
    const p = await toJpeg(f).then(j => shrink(j, 1800)).then(createImageBitmap).catch(() => null);
    if (!p) say(t("This photo can't be used. Please choose another one.")); else $("#gMsg").textContent = "";
    setPhoto(p); });
  $("#gNoPhoto").addEventListener("click", () => setPhoto(null));
  const back = kept(); // came back from Stripe without paying: nothing has to be typed again, except the photo
  if (back?.to === to && !back.paid) {
    const preset = amounts.includes(back.amount);
    form.elements.amount.value = preset ? back.amount : "other"; if (!preset) $("#gAmount").value = back.amount;
    form.elements.way.value = back.self ? "self" : "mail";
    $("#gFrom").value = back.from; $("#gText").value = back.message; $("#gMail").value = back.email;
  }
  changed();

  const ready = () => {
    $("#gMsg").textContent = "";
    if (!amount()) { say(t("Please choose an amount from {min} to {max}.", { min: eur(min), max: eur(max) })); $("#gAmount").focus(); return false; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test($("#gMail").value.trim())) { say(t("Please check your email address.")); $("#gMail").focus(); return false; }
    return true;
  };
  // Saved before the payment, so a paid gift always finds its resident; without a payment the server deletes it. From here on
  // nothing changes any more: what is typed while the payment is open doesn't count. order(id, amount) gives the PayPal order.
  async function save(pay, order) {
    const id = newCode(), now = card(self() ? id : ""), send = !self(), email = $("#gMail").value.trim(), c = document.createElement("canvas");
    const oid = await order(id, now.amount);
    await auth.authStateReady(); // a DJ who is logged in stays logged in
    const u = auth.currentUser || (await authM.signInAnonymously(auth)).user;
    await drawCard(c, now);
    // not toBlob: browsers put it off for seconds while the PayPal window is in front
    const url = c.toDataURL("image/jpeg", .9), blob = await (await fetch(url)).blob();
    const path = `gifts/${u.uid}/${id}.jpg`;
    await stM.uploadBytes(stM.ref(st, path), blob, { contentType: "image/jpeg" });
    await fsM.setDoc(fsM.doc(db, "gifts", id), { code: to, amount: now.amount, from: now.from, message: now.message, email, lang: LANG, send, card: path,
      by: u.uid, pay, order: oid, status: "new", t: fsM.serverTimestamp() });
    return { id, name, amount: now.amount, self: !send, url, order: oid, from: now.from, message: now.message, email, to };
  }

  const byCard = Object.keys(links).length > 0, pay = $("#gPay");
  pay.classList.toggle("hidden", !byCard);
  pay.addEventListener("click", async () => {
    if (!ready()) return;
    const link = links[amount()]; if (!link) return failed(); // not made yet, a few minutes after the first start
    pay.disabled = true;
    try {
      const g = await save("card", () => ""); keep(g);
      location.href = `${link}?client_reference_id=${g.id}&prefilled_email=${encodeURIComponent(g.email)}`;
    } catch (e) { console.error(e); pay.disabled = false; failed(); }
  });
  addEventListener("pageshow", () => { pay.disabled = false; });

  let gift = null; // what is being paid with PayPal right now
  try {
    await new Promise((ok, bad) => { const s = document.createElement("script"); s.onload = ok; s.onerror = bad;
      s.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(shop.clientId)}&intent=capture&currency=EUR${PAYPAL_LOCALE ? "&locale=" + PAYPAL_LOCALE : ""}`;
      document.head.appendChild(s); });
    await window.paypal.Buttons({
      ...(byCard ? { fundingSource: window.paypal.FUNDING.PAYPAL } : {}), // PayPal's own card button would be a second one
      style: { shape: "pill", label: "pay" },
      onClick: (d, actions) => ready() ? actions.resolve() : actions.reject(),
      createOrder: async (d, actions) => {
        gift = await save("paypal", (id, amount) => actions.order.create({
          purchase_units: [{ custom_id: "gift:" + id, description: "ISR shop voucher", amount: { currency_code: "EUR", value: amount.toFixed(2) } }],
          application_context: { shipping_preference: "NO_SHIPPING", brand_name: "Ibiza Stardust Radio" } }));
        return gift.order;
      },
      onApprove: async (d, actions) => {
        try { await actions.order.capture(); } catch (e) { console.error(e); return failed(); }
        done(gift);
      },
      onError: e => { console.error(e); failed(); }
    }).render("#gPP");
  } catch (e) { console.error(e); if (!byCard) say(t("Gifts aren't available right now. Please try again later.")); }
}
start();
