// Mission Control in the resident's language (Dragan, 13.12.2026): the language follows the browser (navigator.languages),
// English when none of ours fits. A small menu in the header lets the DJ change it; that choice is kept in this browser.
// Only ISR's own texts are translated. What DJs write themselves (bios, captions, titles, chat messages) is never touched.
// Times stay Ibiza time everywhere, only the words around them change.
// Keys are the English texts; resident/lang.js holds the translations. A missing translation simply shows the English text.
import { STR } from "./lang.js?v=1";

export const LANGS = { en: "English", de: "Deutsch", es: "Español", it: "Italiano", fr: "Français", pt: "Português", nl: "Nederlands" };
const ORDER = ["de", "es", "it", "fr", "pt", "nl"]; // column order in lang.js
const LOCALE = { en: "en-GB", de: "de-DE", es: "es-ES", it: "it-IT", fr: "fr-FR", pt: "pt-PT", nl: "nl-NL" };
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

// t("Hi {name}", { name }) → translated text with the values filled in
export function t(s, vars) {
  let out = s;
  if (col >= 0 && s != null) { const row = STR[String(s).trim()]; if (row && row[col]) out = String(s).replace(String(s).trim(), row[col]); }
  if (vars) out = String(out).replace(/\{(\w+)\}/g, (m, k) => k in vars ? vars[k] : m);
  return out;
}
// plural helper: tn(n, "{n} slot", "{n} slots")
export const tn = (n, one, many, vars = {}) => t(n === 1 ? one : many, { n, ...vars });

// the fixed texts in the page (index.html): text nodes and placeholder / aria-label / title, matched by their English text
export function translatePage(root = document.body) {
  document.documentElement.lang = LANG;
  if (col < 0) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement && /^(SCRIPT|STYLE|TEXTAREA)$/.test(n.parentElement.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
  for (const n of nodes) { const s = n.nodeValue.trim(); if (s && STR[s]?.[col]) n.nodeValue = n.nodeValue.replace(s, STR[s][col]); }
  for (const el of root.querySelectorAll("[placeholder],[aria-label],[title]"))
    for (const a of ["placeholder", "aria-label", "title"]) { const v = el.getAttribute(a); if (v && STR[v.trim()]?.[col]) el.setAttribute(a, STR[v.trim()][col]); }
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
