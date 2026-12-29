// "New" mark on tabs that were added recently (Dragan 28.12.2026): coloured button with a small label on its top edge.
// ISR Shop and Shop voucher get it together with the opening of the mini shop (resident/app.js), Invite friends right away.
// Take a tab out of the markNew() calls in app.js when it is no longer new.
import { LANG } from "../portal/i18n.js?v=13";

const NEW = { en: "New", de: "Neu", es: "Nuevo", it: "Novità", fr: "Nouveau", pt: "Novo", nl: "Nieuw", da: "Nyt", cs: "Nové", el: "Νέο",
  et: "Uus", fi: "Uutta", hu: "Új", bg: "Ново", hr: "Novo", bs: "Novo", sr: "Novo", tr: "Yeni", ja: "新着", pl: "Nowość", ro: "Nou",
  sk: "Nové", sl: "Novo", mk: "Ново", sq: "E re", sv: "Nytt", no: "Nytt", lt: "Nauja", lv: "Jaunums", ru: "Новое", uk: "Нове", ca: "Nou",
  ar: "جديد", he: "חדש", zh: "新", ko: "신규", hi: "नया", id: "Baru", vi: "Mới", th: "ใหม่" };

export const markNew = (...tabs) => tabs.forEach(x => { document.querySelector(`.tabs [data-tab="${x}"]`).dataset.new = NEW[LANG] || NEW.en; });
export const clearNew = () => document.querySelectorAll(".tabs [data-new]").forEach(b => { delete b.dataset.new; });
