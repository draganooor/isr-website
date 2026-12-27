// Texts of the shop voucher as a gift (Dragan 27.12.2026) in every language of Mission Control: the public gift page
// (gift/) and the tab "Shop voucher" in Mission Control (resident/gift.js). Written by hand, fixed in the code.
// gift/lang/xx.js hold the translations in the order of KEYS; only ever append new texts at the end, in EVERY file.
import { LANGS, LANG, LOC, PAYPAL_LOCALE, makeT, languageMenu } from "../portal/i18n.js?v=13";
export { LANGS, LANG, LOC, PAYPAL_LOCALE, languageMenu };
export const KEYS = [
/*0*/ "Shop voucher",
/*1*/ "A gift for {name}",
/*2*/ "Give {name}, resident DJ at Ibiza Stardust Radio, a voucher for our shop with personal merch.",
/*3*/ "The voucher can also pay for other features, such as push messages or the show archive. Whatever isn't spent stays available.",
/*4*/ "Choose an amount",
/*5*/ "Your name (optional)",
/*6*/ "{name} will see who the gift is from.",
/*7*/ "Thank you for your gift!",
/*8*/ "As soon as PayPal confirms the payment, the voucher for {amount} appears in {name}'s account, usually within a few minutes.",
/*9*/ "This gift link isn't valid. Please ask for a new one.",
/*10*/ "Gifts aren't available right now. Please try again later.",
/*11*/ "The payment didn't go through. Please try again later.",
/*12*/ "Questions about your gift? Write to info@ibizastardustradio.com.",
/*13*/ "Would your family or friends like to give you something? Send them your personal link. They choose an amount and pay with PayPal, and you get the shop voucher.",
/*14*/ "Your gift link",
/*15*/ "Gifts you received",
/*16*/ "Nobody has sent you a gift yet.",
/*17*/ "Gift from {name}",
/*18*/ "Gift",
];
const { T } = LANG === "en" ? { T: [] } : await import(`./lang/${LANG}.js?v=1`).catch(() => ({ T: [] }));
export const { t } = makeT(Object.fromEntries(KEYS.map((k, i) => [k, T[i]]).filter(x => x[1])));
