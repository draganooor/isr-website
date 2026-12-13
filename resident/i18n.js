// Mission Control in the resident's language (Dragan, 13.12.2026): the language follows the browser (navigator.languages),
// English when none of ours fits. A small menu in the header lets the DJ change it; that choice is kept in this browser.
// Only ISR's own texts are translated. What DJs write themselves (bios, captions, titles, chat messages) is never touched.
// Times stay Ibiza time everywhere, only the words around them change.
// Keys are the English texts; resident/lang.js holds the translations. A missing translation simply shows the English text.
// Languages of our residents (Dragan, 13.12.2026): whenever a resident comes from a language area we don't have yet, add it
// (one file resident/lang-xx.js, an array in the order of resident/lang-keys.js, plus the entries below).
import { STR } from "./lang.js?v=5";
import { KEYS } from "./lang-keys.js?v=4";

export const LANGS = { en: "English", de: "Deutsch", es: "Español", it: "Italiano", fr: "Français", pt: "Português", nl: "Nederlands",
  da: "Dansk", cs: "Čeština", el: "Ελληνικά", et: "Eesti", fi: "Suomi", hu: "Magyar", bg: "Български",
  hr: "Hrvatski", bs: "Bosanski", sr: "Srpski", tr: "Türkçe", ja: "日本語" };
const ORDER = ["de", "es", "it", "fr", "pt", "nl"]; // column order in lang.js
const FILES = ["da", "cs", "el", "et", "fi", "hu", "bg", "hr", "bs", "sr", "tr", "ja"]; // one file each: resident/lang-xx.js
const LOCALE = { en: "en-GB", de: "de-DE", es: "es-ES", it: "it-IT", fr: "fr-FR", pt: "pt-PT", nl: "nl-NL",
  da: "da-DK", cs: "cs-CZ", el: "el-GR", et: "et-EE", fi: "fi-FI", hu: "hu-HU", bg: "bg-BG",
  hr: "hr-HR", bs: "bs-BA", sr: "sr-Latn-RS", tr: "tr-TR", ja: "ja-JP" };
const KEY = "isrLang";

function pick() {
  // ?lang=de (etc.) in the address picks a language and keeps it, ?lang=auto goes back to the browser language
  try {
    const q = new URLSearchParams(location.search).get("lang");
    if (q === "auto") localStorage.removeItem(KEY); else if (LANGS[q]) { localStorage.setItem(KEY, q); return q; }
  } catch (e) {}
  try { const s = localStorage.getItem(KEY); if (LANGS[s]) return s; } catch (e) {}
  for (const l of navigator.languages || [navigator.language || "en"]) {
    const c = String(l || "").toLowerCase().slice(0, 2);
    if (LANGS[c]) return c;
  }
  return "en";
}
export const LANG = pick();
export const LOC = LOCALE[LANG];
const col = ORDER.indexOf(LANG);
// English text → translation for the chosen language (empty for English)
const MAP = {};
if (col >= 0) for (const [k, row] of Object.entries(STR)) { if (row[col]) MAP[k] = row[col]; }
else if (FILES.includes(LANG)) {
  const { T } = await import(`./lang-${LANG}.js?v=4`);
  KEYS.forEach((k, i) => { if (T[i]) MAP[k] = T[i]; });
}
const has = Object.keys(MAP).length > 0;

// t("Hi {name}", { name }) → translated text with the values filled in
export function t(s, vars) {
  let out = s;
  if (has && s != null) { const k = String(s).trim(), v = MAP[k]; if (v) out = String(s).replace(k, v); }
  if (vars) out = String(out).replace(/\{(\w+)\}/g, (m, k) => k in vars ? vars[k] : m);
  return out;
}
// plural helper: tn(n, "{n} slot", "{n} slots")
export const tn = (n, one, many, vars = {}) => t(n === 1 ? one : many, { n, ...vars });

// the fixed texts in the page (index.html): text nodes and placeholder / aria-label / title, matched by their English text
export function translatePage(root = document.body) {
  document.documentElement.lang = LANG;
  if (!has) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement && /^(SCRIPT|STYLE|TEXTAREA)$/.test(n.parentElement.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
  for (const n of nodes) { const s = n.nodeValue.trim(); if (s && MAP[s]) n.nodeValue = n.nodeValue.replace(s, MAP[s]); }
  for (const el of root.querySelectorAll("[placeholder],[aria-label],[title]"))
    for (const a of ["placeholder", "aria-label", "title"]) { const v = el.getAttribute(a); if (v && MAP[v.trim()]) el.setAttribute(a, MAP[v.trim()]); }
  document.title = t(document.title);
}

// the language menu in the header
export function languageMenu(where) {
  const sel = document.createElement("select");
  sel.className = "langpick"; sel.setAttribute("aria-label", "Language");
  sel.innerHTML = Object.entries(LANGS).map(([k, v]) => `<option value="${k}"${k === LANG ? " selected" : ""}>${v}</option>`).join("");
  sel.addEventListener("change", () => { try { localStorage.setItem(KEY, sel.value); } catch (e) {} location.reload(); });
  where.parentNode.insertBefore(sel, where);
  return sel;
}
