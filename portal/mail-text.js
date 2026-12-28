// The language of ISR's mails (Dragan 25.12.2026): every mail has the link "Read this email in another language" on top
// (always in English, Dragan), which opens the web version (mail/index.html) in any of the 40 languages.
// Texts: portal/mail-lang/keys.js (English) and portal/mail-lang/xx.js (same order).
import { KEYS } from "./mail-lang/keys.js?v=3";

export const MAIL_LANGS = ["en", "de", "es", "it", "fr", "pt", "nl", "da", "cs", "el", "et", "fi", "hu", "bg", "hr", "bs", "sr", "tr", "ja", "pl",
  "ro", "sk", "sl", "mk", "sq", "sv", "no", "lt", "lv", "ru", "uk", "ca", "ar", "he", "zh", "ko", "hi", "id", "vi", "th"];
const RTL = ["ar", "he"];
export const dirOf = lang => RTL.includes(lang) ? "rtl" : "ltr";
export const OTHER = "Read this email in another language";

const INDEX = new Map(KEYS.map((k, i) => [k, i])), LOADED = {};
// before a mail is made in another language (mail makers themselves are synchronous)
export async function loadMailLang(lang) {
  if (lang === "en" || LOADED[lang] || !MAIL_LANGS.includes(lang)) return;
  try { LOADED[lang] = (await import(`./mail-lang/${lang}.js?v=3`)).M; } catch (e) { console.error("mail language", lang, "not loaded, English instead"); }
}
const norm = s => s.replace(/[ \t\u00a0]+/g, " ").trim();
const one = (s, L) => { const i = INDEX.get(norm(s)); return i === undefined ? null : L[i] || null; };
// a paragraph as a whole, else line by line ("• ", "- " and "## " in front are kept); unknown texts stay as they are
export function tr(s, lang) {
  const L = LOADED[lang], src = String(s ?? "");
  if (!L) return src;
  return src.split(/(\n{2,})/).map(p => one(p.trim(), L) ?? p.split("\n").map(l => {
    const m = l.match(/^(\s*(?:•|-|##)\s+|\s*)(.*?)\s*$/);
    return m[1] + (one(m[2], L) ?? m[2]);
  }).join("\n")).join("");
}
// paragraphs of a text ISR edited on the admin page that have no translation yet (they go out in English)
export const untranslated = text => String(text || "").replace("from 9am - 11am", "from 7am - 11am").split(/\n+/).map(l => l.replace(/^\s*(?:•|-|##)\s+/, "").trim())
  .filter(l => l && !INDEX.has(norm(l)) && !/^\[\w+-button\]$/.test(l) && /[a-z]{3,} [a-z]{2,} [a-z]/i.test(l));

// "Tuesday, 30 March 2027" / "Tuesday, December 15, 11 PM" (written by the scripts in English) in the mail's language
const LOCALE = { zh: "zh-CN", no: "nb-NO", sr: "sr-Latn-RS", ar: "ar-u-nu-latn", th: "th-TH-u-ca-gregory" };
export const localeOf = lang => { const l = LOCALE[lang] || lang; return Intl.DateTimeFormat.supportedLocalesOf(l).length ? l : lang === "bs" ? "hr" : "en-GB"; };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const M = MONTHS.join("|"), DATE = new RegExp(`(${DAYS.join("|")}), (?:(\\d{1,2}) (${M}) (\\d{4})|(${M}) (\\d{1,2}))(?:, (\\d{1,2}) (AM|PM))?`, "g");
export function dates(s, lang) {
  if (lang === "en" || !LOADED[lang]) return String(s ?? "");
  return String(s ?? "").replace(/(\d{2}:\d{2}) and (?=[A-Z])/g, "$1; ").replace(DATE, (all, wd, d1, m1, y, m2, d2, h, ap) => {
    const mon = MONTHS.indexOf(m1 || m2), day = +(d1 || d2), now = new Date().getUTCFullYear();
    const year = y ? +y : [now, now + 1, now - 1].find(x => new Date(Date.UTC(x, mon, day)).getUTCDay() === DAYS.indexOf(wd));
    if (!year) return all;
    const t = new Intl.DateTimeFormat(localeOf(lang), { weekday: "long", day: "numeric", month: "long", ...(y ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(Date.UTC(year, mon, day)));
    return h ? `${t}, ${String(+h % 12 + (ap === "PM" ? 12 : 0)).padStart(2, "0")}:00` : t;
  });
}
