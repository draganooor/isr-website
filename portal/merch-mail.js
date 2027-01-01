// The two emails of an order in the ISR Shop (scripts/merch_orders.py): "merch-paid" confirms it once it is paid, "merch-sent"
// comes with the tracking links. Articles and sums are worded like in the shop, with the texts of Mission Control (resident/lang*.js).
import { render } from "./guest-mail.js?v=5";
import { localeOf } from "./mail-text.js?v=3";
import { names } from "../resident/merch-names.js?v=3";
import { KEYS } from "../resident/lang-keys.js?v=92";

const SIX = ["de", "es", "it", "fr", "pt", "nl"], MAPS = {};
export async function loadShopLang(lang) {
  if (lang === "en" || MAPS[lang]) return;
  try {
    if (SIX.includes(lang)) { const { STR } = await import("../resident/lang.js?v=94"); MAPS[lang] = Object.fromEntries(Object.entries(STR).map(([k, r]) => [k, r[SIX.indexOf(lang)]])); }
    else { const { T } = await import(`../resident/lang-${lang}.js?v=90`); MAPS[lang] = Object.fromEntries(KEYS.map((k, i) => [k, T[i]])); }
  } catch (e) { console.error("shop language", lang, "not loaded, English instead"); }
}
const words = lang => (s, vars = {}) => ((MAPS[lang] || {})[s] || s).replace(/\{(\w+)\}/g, (m, k) => k in vars ? vars[k] : m);
const NOTE = "Everything is made only for you, so we can't take it back or exchange it. If something arrives damaged or misprinted, write to residents@ibizastardustradio.com.";
const FOOT = "You got this email because you placed an order in the ISR Shop.";
const shop = (site, t) => [`${site}resident/#merch`, "Open Mission Control"];

// items: as in the order, each with sum (cents, net); pay: {goods, off, ship, vat, total}, credit and rest in cents.
// ship: the address, only in the email itself, never in the web version (portal/mails.js)
export function merchPaidMail({ name, nr, items, pay, pct, credit = 0, ship, site, lang = "en", other }) {
  const t = words(lang), { what } = names(t), line = s => String(s || "").replace(/\s+/g, " ").trim();
  const eur = c => new Intl.NumberFormat(localeOf(lang), { style: "currency", currency: "EUR", numberingSystem: "latn" }).format(c / 100);
  const rows = [...items.map(i => [`${i.qty} × ${what(i)}`, eur(i.sum)]), null, [t("Subtotal"), eur(pay.goods)], ...(pay.off ? [[t("Opening offer"), "−" + eur(pay.off)]] : []), [t("Shipping"), eur(pay.ship)],
    ...(pay.vat ? [[t("VAT {pct}%", { pct }), eur(pay.vat)]] : []), [t("Total"), eur(pay.total), true], ...(credit ? [[t("Your credit"), "−" + eur(credit)], ...(pay.total > credit ? [["PayPal", eur(pay.total - credit), true]] : [])] : [])];
  const address = ship ? [ship.name, ship.address1, ship.address2, [ship.zip, ship.city].map(line).filter(Boolean).join(" "), ship.state, new Intl.DisplayNames([localeOf(lang)], { type: "region" }).of(ship.country)].map(line).filter(Boolean).join("\n") : "";
  return render("Your order {nr} is confirmed", `Hi {name},

thank you for your order {nr}. It is paid and now goes to print. We will email you the tracking link as soon as your parcel is on its way.

[rows]
${ship ? "\n## {addressTitle}\n\n{address}\n" : ""}
{note}

[mc-button]`, site, { mc: [...shop(site, t), true] }, "ISR Shop", "Thanks for your order!",
  { theme: "gold", rows, vars: { name, nr, address, addressTitle: t("Shipping address"), note: t(NOTE) }, lang, other, footer: FOOT });
}

// track: tracking addresses of the parcels that are new; more: other articles of the order are still in production
export function merchSentMail({ name, nr, items, track = [], more = false, site, lang = "en", other }) {
  const t = words(lang), { what } = names(t), links = Object.fromEntries(track.map((u, i) => ["track" + i, [u, t("Track your parcel"), true]]));
  return render("Your order {nr} is on its way", `Hi {name},

${more ? "good news: the first part of your order {nr} has been shipped. The rest comes in another parcel, and you will get another email when it is on its way." : "good news: your order {nr} has been shipped."}

[rows]

${Object.keys(links).map(k => `[${k}-button]\n\n`).join("")}[mc-button]`, site, { ...links, mc: [...shop(site, t), !track.length] }, "ISR Shop", "Your parcel is on its way",
  { theme: "gold", rows: items.map(i => [`${i.qty} × ${what(i)}`, ""]), vars: { name, nr }, lang, other, footer: FOOT });
}
