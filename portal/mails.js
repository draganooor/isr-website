// Every mail of ISR to a DJ, by kind: used by the scripts (scripts/render_mail.mjs), the admin page and the web version of
// the mails (mail/index.html), which the link "Read this email in another language" on top of every mail opens.
// The web version needs what the mail was made from: mailweb/{random id} {kind, args, until}, readable only with the id
// (firestore.rules). Personal links (login, booking, password) are NOT kept there: their keys are cut out and only
// travel behind the # of the address in the DJ's own mail, which no browser sends to any server.
import { guestMail, declineMail, supporterMail, residentMail, bookedMail, reminderMail, otherLink, otherText } from "./guest-mail.js?v=6";
import { trackAcceptMail } from "./track-mail.js?v=8";
import { welcomeMail } from "./welcome-mail.js?v=6";
import { verifyMail, passwordMail, requestDeclineMail } from "./access-mail.js?v=6";
import { declinedMail, extraSlotMail } from "./notice-mail.js?v=7";
import { giftMail, giftCopyMail } from "./gift-mail.js?v=5";
import { photoStandardMail } from "./photo-standard-mail.js?v=7";
import { agencyRequestMail } from "./agency-mail.js?v=2";
import { newYearMail } from "./new-year-mail.js?v=2";
import { loadMailLang, dirOf, MAIL_LANGS } from "./mail-text.js?v=3";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// announcement of the residents' chat by mail (scripts/community_announce.py); tr: {language: text}, made by the chat's translation
function announceMail({ text, src, tr = {}, site, lang = "en", other = "" }) {
  const body = lang !== src && tr[lang] || text, dir = lang === src || tr[lang] ? dirOf(lang) : "ltr";
  const first = body.split("\n").map(l => l.trim()).find(Boolean) || "";
  const inner = body.trim().split(/\n\s*\n/).filter(p => p.trim()).map(p => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  return { subject: "Ibiza Stardust Radio · " + [...first].slice(0, 90).join(""), text: `${otherText(other)}${body}\n\nIbiza Stardust Radio`,
    html: `${otherLink(other, "#222222")}<div dir="${dir}" style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;font-size:16px;line-height:1.5;color:#222;max-width:560px">`
      + `${inner}<p style="margin:22px 0 4px"><a href="${esc(site)}resident/#community-announcements" style="color:#222">Mission Control</a></p><p style="margin:18px 0 0">Ibiza Stardust Radio</p></div>` };
}

// cfg: the texts saved on the admin page (config/guestMail, config/trackMail)
const cfgMail = f => a => f(a.cfg, a);
const MAKE = { accept: cfgMail(guestMail), decline: cfgMail(declineMail), supporter: cfgMail(supporterMail), resident: cfgMail(residentMail),
  booked: cfgMail(bookedMail), reminder: cfgMail(reminderMail), trackAccept: cfgMail(trackAcceptMail), welcome: welcomeMail, verify: verifyMail,
  password: passwordMail, "access-declined": requestDeclineMail, declined: declinedMail, extraSlot: extraSlotMail, photo2: photoStandardMail, announce: announceMail, "new-year": newYearMail, gift: giftMail, "gift-copy": giftCopyMail, "agency-request": agencyRequestMail };
// the shop's mails bring the texts of Mission Control along, so they are only loaded when one is made
async function loadLang(kind, lang) {
  if (/^merch-/.test(kind) && !MAKE[kind]) { SHOP = await import("./merch-mail.js?v=8"); MAKE["merch-paid"] = SHOP.merchPaidMail; MAKE["merch-sent"] = SHOP.merchSentMail; MAKE["merch-open"] = SHOP.merchOpenMail; }
  await Promise.all([loadMailLang(lang), SHOP && /^merch-/.test(kind) && SHOP.loadShopLang(lang)]);
}
let SHOP = null;
// only the admin texts this mail uses go into its web version
const CFG = { accept: /^(subject|text|guest|donate)/, decline: /^decline/, supporter: /^supporter/, resident: /^resident/, booked: /^booked/, reminder: /^reminder/, trackAccept: /^accept/ };

// ---- personal keys in links: cut out of the stored data, put back from the address
const SECRET = /([?&](?:guest|invite|verify|reset|k)=)([A-Za-z0-9_-]{8,})/g;
export function hideKeys(json) {
  const keys = [];
  return { json: json.replace(SECRET, (m, p, k) => { let i = keys.indexOf(k); if (i < 0) i = keys.push(k) - 1; return `${p}{{${i}}}`; }), keys };
}
export const showKeys = (json, keys) => json.replace(/\{\{(\d+)\}\}/g, (m, i) => /^[A-Za-z0-9_-]+$/.test(keys[i] || "") ? keys[i] : "");

function webArgs(kind, args) {
  const { lang, email, ...a } = args;  // the web version never shows the address
  if (CFG[kind]) a.cfg = Object.fromEntries(Object.entries(a.cfg || {}).filter(([k, v]) => CFG[kind].test(k) && v));
  if (kind === "supporter") {  // which tier it was stays between ISR and the calendar
    const link = a.tier === "high" ? a.cfg.supporterHighLink : a.cfg.supporterLowLink;
    delete a.cfg.supporterLowLink; if (link) a.cfg.supporterHighLink = link; a.tier = "high";
  }
  if (kind === "gift-copy" && a.code) { delete a.code; delete a.card; }  // the code is worth money: only in the mail itself
  if (kind === "new-year" || kind === "merch-open") delete a.unsub;  // the DJ's own unsubscribe link: only in the mail itself
  if (/^merch-/.test(kind)) { delete a.ship; delete a.track; }  // where the DJ lives stays in the mail itself
  return a;
}
const newId = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))).replace(/\+/g, "-").replace(/\//g, "_");

// → {subject, html, text, web: {id, kind, args}}; web goes to mailweb/{id} (portal/mail-queue.js, FS.add in scripts/paypal_donations.py)
// webId: this web version exists already (one for all recipients of an announcement)
export async function makeMail(kind, args, webId = "") {
  const lang = MAIL_LANGS.includes(args.lang) ? args.lang : "en";
  await loadLang(kind, lang);
  const make = MAKE[kind];
  if (!make) throw new Error("unknown mail: " + kind);
  const id = webId || newId(), { json, keys } = hideKeys(JSON.stringify(webArgs(kind, args)));
  const m = make({ ...args, lang, other: `${args.site}mail/?m=${id}${keys.length ? "#" + keys.join(".") : ""}` });
  return webId ? m : { ...m, web: { id, kind, args: json } };
}
// the web version itself (mail/index.html): no link on top, any language
export async function webMail(kind, json, keys, lang) {
  await loadLang(kind, lang);
  return MAKE[kind]({ ...JSON.parse(showKeys(json, keys)), lang, other: "" });
}
