// Shared language handling for Mission Control (resident/) and the guest pages (guest/), Dragan 13.12.2026:
// the language follows the browser (navigator.languages), English when none of ours fits. ?lang=xx picks one and keeps it,
// ?lang=auto goes back to the browser language. The choice is kept in this browser (same key everywhere, so a DJ who picks a
// language in one area sees it in the other too). Only ISR's own texts are translated, all by hand and fixed in the code;
// what DJs write themselves (names, bios, captions, titles, chat messages) is never touched. Times stay Ibiza time.
export const LANGS = { en: "English", de: "Deutsch", es: "Español", it: "Italiano", fr: "Français", pt: "Português", nl: "Nederlands",
  da: "Dansk", cs: "Čeština", el: "Ελληνικά", et: "Eesti", fi: "Suomi", hu: "Magyar", bg: "Български",
  hr: "Hrvatski", bs: "Bosanski", sr: "Srpski", tr: "Türkçe", ja: "日本語",
  pl: "Polski", ro: "Română", sk: "Slovenčina", sl: "Slovenščina", mk: "Македонски", sq: "Shqip", sv: "Svenska", no: "Norsk",
  lt: "Lietuvių", lv: "Latviešu", ru: "Русский", uk: "Українська", ca: "Català", ar: "العربية", he: "עברית", zh: "中文",
  ko: "한국어", hi: "हिन्दी", id: "Bahasa Indonesia", vi: "Tiếng Việt", th: "ไทย" };
const LOCALE = { en: "en-GB", de: "de-DE", es: "es-ES", it: "it-IT", fr: "fr-FR", pt: "pt-PT", nl: "nl-NL",
  da: "da-DK", cs: "cs-CZ", el: "el-GR", et: "et-EE", fi: "fi-FI", hu: "hu-HU", bg: "bg-BG",
  hr: "hr-HR", bs: "bs-BA", sr: "sr-Latn-RS", tr: "tr-TR", ja: "ja-JP",
  pl: "pl-PL", ro: "ro-RO", sk: "sk-SK", sl: "sl-SI", mk: "mk-MK", sq: "sq-AL", sv: "sv-SE", no: "nb-NO", lt: "lt-LT", lv: "lv-LV",
  ru: "ru-RU", uk: "uk-UA", ca: "ca-ES", he: "he-IL", zh: "zh-CN", ko: "ko-KR", hi: "hi-IN", id: "id-ID", vi: "vi-VN",
  // Arabic with Western digits (Ibiza times in the texts are written that way too), Thai with our calendar year (not 2569)
  ar: "ar-u-nu-latn", th: "th-TH-u-ca-gregory" };
// right-to-left languages: the page is mirrored (<html dir="rtl">, see the end of portal/portal.css)
export const RTL = ["ar", "he"];
// browsers that name a language by another code
const ALIAS = { nb: "no", nn: "no", iw: "he", in: "id" };
// PayPal's checkout only knows some of these languages; the others get PayPal in English (an unknown locale stops the button)
const PAYPAL = { de: "de_DE", es: "es_ES", it: "it_IT", fr: "fr_FR", pt: "pt_PT", nl: "nl_NL", da: "da_DK", cs: "cs_CZ", el: "el_GR",
  fi: "fi_FI", hu: "hu_HU", tr: "tr_TR", ja: "ja_JP", pl: "pl_PL", sk: "sk_SK", sv: "sv_SE", no: "no_NO", ru: "ru_RU",
  he: "he_IL", zh: "zh_CN", ko: "ko_KR", id: "id_ID", th: "th_TH" };
const KEY = "isrLang";

function pick() {
  try {
    const q = new URLSearchParams(location.search).get("lang");
    if (q === "auto") localStorage.removeItem(KEY); else if (LANGS[q]) { localStorage.setItem(KEY, q); return q; }
  } catch (e) {}
  try { const s = localStorage.getItem(KEY); if (LANGS[s]) return s; } catch (e) {}
  for (const l of navigator.languages || [navigator.language || "en"]) {
    const c2 = String(l || "").toLowerCase().slice(0, 2), c = ALIAS[c2] || c2;
    if (LANGS[c]) return c;
  }
  return "en";
}
export const LANG = pick();
export const DIR = RTL.includes(LANG) ? "rtl" : "ltr";
try { document.documentElement.lang = LANG; document.documentElement.dir = DIR; } catch (e) {}
// Bosnian: some browsers claim it but have no Bosnian date or country names (they come out in English), then Croatian ones are used
const bsOk = () => { try { const v = new Intl.DisplayNames(["bs"], { type: "region" }).of("DE"); return !!v && v !== "DE" && v !== "Germany"; } catch (e) { return false; } };
export const LOC = LANG === "bs" && !bsOk() ? "hr-HR" : LOCALE[LANG];
export const PAYPAL_LOCALE = PAYPAL[LANG] || "";

// MAP: English text → translation for the chosen language (empty for English)
export function makeT(MAP) {
  const has = Object.keys(MAP).length > 0;
  // t("Hi {name}", { name }) → translated text with the values filled in
  const t = (s, vars) => {
    let out = s;
    if (has && s != null) { const k = String(s).trim(), v = MAP[k]; if (v) out = String(s).replace(k, v); }
    if (vars) out = String(out).replace(/\{(\w+)\}/g, (m, k) => k in vars ? vars[k] : m);
    return out;
  };
  // plural helper: tn(n, "{n} slot", "{n} slots")
  const tn = (n, one, many, vars = {}) => t(n === 1 ? one : many, { n, ...vars });
  // the fixed texts in the page: text nodes and placeholder / aria-label / title, matched by their English text
  const translatePage = (root = document.body) => {
    document.documentElement.lang = LANG; document.documentElement.dir = DIR;
    if (!has) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement && /^(SCRIPT|STYLE|TEXTAREA)$/.test(n.parentElement.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
    for (const n of nodes) { const s = n.nodeValue.trim(); if (s && MAP[s]) n.nodeValue = n.nodeValue.replace(s, MAP[s]); }
    for (const el of root.querySelectorAll("[placeholder],[aria-label],[title]"))
      for (const a of ["placeholder", "aria-label", "title"]) { const v = el.getAttribute(a); if (v && MAP[v.trim()]) el.setAttribute(a, MAP[v.trim()]); }
    document.title = t(document.title);
  };
  return { t, tn, translatePage };
}

// was the language given in the address (?lang=xx)? Then it is the DJ's own pick right now
export const LANG_IN_URL = (() => { try { return !!LANGS[new URLSearchParams(location.search).get("lang")]; } catch (e) { return false; } })();
// keep a language in this browser and show the page in it again; the address only carries ?lang= when the browser can't store it
export function useLang(code) {
  let kept = false;
  try { localStorage.setItem(KEY, code); kept = localStorage.getItem(KEY) === code; } catch (e) {}
  const u = new URL(location.href);
  if (kept) u.searchParams.delete("lang"); else u.searchParams.set("lang", code);
  // with a #… in the address (tap on a notification) the same address would not load again and Mission Control hung on "Loading…"
  if (u.href === location.href) location.reload(); else location.replace(u.href);
}
// the options of a language select: every language in its own name
export const langOptions = cur => Object.entries(LANGS).map(([k, v]) => `<option value="${k}"${k === cur ? " selected" : ""}>${v}</option>`).join("");

// the language menu: put in front of `where`, or at the end of `inside`. onPick(code) runs before the page reloads
// (Mission Control keeps the choice on the DJ's login, Dragan 19.12.2026), at most 4 seconds.
// ask(code), if given, runs first and may take as long as the DJ needs: it resolves to how the change is meant
// (e.g. "perm" / "session"), which onPick gets as its second argument, or to nothing to keep the language as it is.
export function languageMenu(where, inside, onPick, ask) {
  const sel = document.createElement("select");
  sel.className = "langpick"; sel.setAttribute("aria-label", "Language");
  sel.innerHTML = langOptions(LANG);
  sel.addEventListener("change", async () => {
    const v = sel.value;
    const how = ask ? await Promise.resolve(ask(v)).catch(() => null) : true;
    if (!how) { sel.value = LANG; return; }
    Promise.race([Promise.resolve(onPick ? onPick(v, how) : 0).catch(() => {}), new Promise(r => setTimeout(r, 4000))]).finally(() => useLang(v));
  });
  if (where) where.parentNode.insertBefore(sel, where); else if (inside) inside.appendChild(sel);
  return sel;
}
