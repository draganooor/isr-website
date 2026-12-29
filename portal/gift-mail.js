// The two emails of a shop voucher bought as a gift (Dragan 27.12.2026, gift/, sent by scripts/gifts.py): the card to the
// resident, and a copy to the person who bought it. card: address of the picture; code: only for a surprise;
// shop: the ISR Shop takes orders (otherwise the email says that it opens soon).
import { render } from "./guest-mail.js?v=5";

const eur = (x, lang) => new Intl.NumberFormat(Intl.NumberFormat.supportedLocalesOf(lang === "no" ? "nb" : lang).length ? lang === "no" ? "nb" : lang : "en-GB",
  { style: "currency", currency: "EUR", minimumFractionDigits: 0, numberingSystem: "latn" }).format(x);

export function giftMail({ name, amount, from, message, card, site, shop, lang = "en", other }) {
  return render("You've got a gift 🎁", `Hi {name},

you have received a gift: a shop voucher for {amount}.${from ? "\n\nGift from {from}" : ""}${message ? "\n\n“{message}”" : ""}

The amount is already in Mission Control under “Shop voucher”. You can also use it for other features, such as push messages or your show archive. Whatever you don't spend stays available.${shop ? "" : "\n\nOur new shop opens soon."}`,
  site, { mc: [`${site}resident/`, "Open Mission Control", true] }, "Shop voucher", "You've got a gift 🎁",
  { theme: "gold", card, vars: { name, from, message, amount: eur(amount, lang) }, lang, other, footer: "You got this email because you are a Resident DJ of Ibiza Stardust Radio." });
}

// sent: ISR emailed the card to the resident too; otherwise it is a surprise and the card carries the code
export function giftCopyMail({ name, amount, card, code, sent, site, lang = "en", other }) {
  return render("Your gift card for {name}", `Hi,

thank you for your gift! This is your card for {name}: a shop voucher for {amount}.

${sent ? "We have also sent the card to {name} by email." : "{name} doesn't know about it yet. Print the card or pass it on yourself: the code on it adds the voucher in Mission Control."}${code ? "\n\nCode: {code}" : ""}

Questions about your gift? Write to info@ibizastardustradio.com.`,
  site, {}, "Shop voucher", "Thank you for your gift!",
  { theme: "gold", card, vars: { name, code, amount: eur(amount, lang) }, lang, other, footer: "You got this email because you bought a gift on ibizastardustradio.com." });
}
