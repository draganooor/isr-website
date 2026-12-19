// Mission Control in the resident's language (Dragan, 13.12.2026): the language follows the browser (navigator.languages),
// English when none of ours fits. A small menu in the header lets the DJ change it; that choice is kept in this browser.
// Only ISR's own texts are translated. What DJs write themselves (bios, captions, titles, chat messages) is never touched.
// Times stay Ibiza time everywhere, only the words around them change.
// Keys are the English texts; resident/lang.js holds the translations. A missing translation simply shows the English text.
// Languages of our residents (Dragan, 13.12.2026): whenever a resident comes from a language area we don't have yet, add it
// (one file resident/lang-xx.js, an array in the order of resident/lang-keys.js, plus the entries below).
import { STR } from "./lang.js?v=40";
import { KEYS } from "./lang-keys.js?v=39";

import { LANGS, LANG, LOC, PAYPAL_LOCALE, makeT, languageMenu, useLang, langOptions, LANG_IN_URL } from "../portal/i18n.js?v=12";
export { LANGS, LANG, LOC, PAYPAL_LOCALE, languageMenu, useLang, langOptions, LANG_IN_URL };
const ORDER = ["de", "es", "it", "fr", "pt", "nl"]; // column order in lang.js
const FILES = ["da", "cs", "el", "et", "fi", "hu", "bg", "hr", "bs", "sr", "tr", "ja",
  "pl", "ro", "sk", "sl", "mk", "sq", "sv", "no", "lt", "lv", "ru", "uk", "ca", "ar", "he", "zh", "ko", "hi", "id", "vi", "th"]; // one file each: resident/lang-xx.js
// (LANGS, browser detection and the language menu are shared with the guest pages: portal/i18n.js)
const col = ORDER.indexOf(LANG);
// English text → translation for the chosen language (empty for English)
const MAP = {};
if (col >= 0) for (const [k, row] of Object.entries(STR)) { if (row[col]) MAP[k] = row[col]; }
else if (FILES.includes(LANG)) {
  const { T } = await import(`./lang-${LANG}.js?v=40`).catch(() => ({ T: [] }));
  KEYS.forEach((k, i) => { if (T[i]) MAP[k] = T[i]; });
}
export const { t, tn, translatePage } = makeT(MAP);
