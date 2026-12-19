// The guest pages (submission form and booking page) in the visitor's language, exactly like Mission Control
// (Dragan, 13.12.2026): same languages, same browser detection, same menu, shared choice (portal/i18n.js).
// Translations are written by hand and fixed in the code: guest/lang/xx.js, one object per language,
// "English text": "translation". A missing translation simply shows the English text.
// Never translated: what the DJ types (names, mix title, caption) and the values that go to ISR (country, experience).
// New or changed English texts in guest/ must be added to EVERY guest/lang/xx.js.
import { LANGS, LANG, LOC, makeT, languageMenu } from "../portal/i18n.js?v=10";
export { LANGS, LANG, LOC, languageMenu };
const MAP = LANG === "en" ? {} : (await import(`./lang/${LANG}.js?v=3`).catch(() => ({ G: {} }))).G;
export const { t, tn, translatePage } = makeT(MAP);
