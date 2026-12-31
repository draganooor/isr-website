// "New" mark on tabs that were added recently (Dragan 28.12.2026): coloured button with a small label on its top edge.
// Shop voucher gets it with its opening, Invite friends right away. The ISR Shop says "Soon" while it is only a preview (Dragan 29.12.2026).
// Take a tab out of the markNew() calls in app.js when it is no longer new.
import { LANG } from "../portal/i18n.js?v=13";

const NEW = { en: "New", de: "Neu", es: "Nuevo", it: "Novità", fr: "Nouveau", pt: "Novo", nl: "Nieuw", da: "Nyt", cs: "Nové", el: "Νέο",
  et: "Uus", fi: "Uutta", hu: "Új", bg: "Ново", hr: "Novo", bs: "Novo", sr: "Novo", tr: "Yeni", ja: "新着", pl: "Nowość", ro: "Nou",
  sk: "Nové", sl: "Novo", mk: "Ново", sq: "E re", sv: "Nytt", no: "Nytt", lt: "Nauja", lv: "Jaunums", ru: "Новое", uk: "Нове", ca: "Nou",
  ar: "جديد", he: "חדש", zh: "新", ko: "신규", hi: "नया", id: "Baru", vi: "Mới", th: "ใหม่" };

const SOON = { en: "Soon", de: "Bald", es: "Pronto", it: "Presto", fr: "Bientôt", pt: "Em breve", nl: "Binnenkort", da: "Snart", cs: "Brzy", el: "Σύντομα", et: "Varsti", fi: "Pian", hu: "Hamarosan", bg: "Скоро", hr: "Uskoro", bs: "Uskoro", sr: "Uskoro", tr: "Yakında", ja: "近日公開", pl: "Wkrótce", ro: "În curând", sk: "Čoskoro", sl: "Kmalu", mk: "Наскоро", sq: "Së shpejti", sv: "Snart", no: "Snart", lt: "Netrukus", lv: "Drīzumā", ru: "Скоро", uk: "Скоро", ca: "Aviat", ar: "قريبًا", he: "בקרוב", zh: "即将推出", ko: "곧 공개", hi: "जल्द", id: "Segera", vi: "Sắp có", th: "เร็วๆ นี้" };

export const markNew = (...tabs) => tabs.forEach(x => { document.querySelector(`.tabs [data-tab="${x}"]`).dataset.new = NEW[LANG] || NEW.en; });
export const markSoon = x => { document.querySelector(`.tabs [data-tab="${x}"]`).dataset.new = SOON[LANG] || SOON.en; };
export const clearNew = () => document.querySelectorAll(".tabs [data-new]").forEach(b => { delete b.dataset.new; });
