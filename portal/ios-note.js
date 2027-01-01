// iPhone app only (Dragan 31.12.2026): what Apple doesn't let us sell inside the app (show archive, shop voucher, push credits)
// is hidden by app-bridge.js. Here the DJs read, right where they look for it, that it isn't in the iPhone app.
// App Review Guidelines 3.1.1(a) and 3.1.3: outside the US store the app must not point to other ways to buy. So no price,
// no link, no button and no "on our website" in these texts, please keep it that way.
import { LANG } from "./i18n.js?v=13";

// [show archive, shop voucher, push messages of guests | push credits of residents], written by Claude
export const TEXT = {
  en: ["This feature is not available in the iPhone app.", "Push credits can't be bought in the iPhone app."],
  de: ["Diese Funktion gibt es in der iPhone-App nicht.", "Push-Credits kann man in der iPhone-App nicht kaufen."],
  es: ["Esta función no está disponible en la app para iPhone.", "Los créditos push no se pueden comprar en la app para iPhone."],
  it: ["Questa funzione non è disponibile nell'app per iPhone.", "I crediti push non si possono acquistare nell'app per iPhone."],
  fr: ["Cette fonction n'est pas disponible dans l'app iPhone.", "Les crédits push ne peuvent pas être achetés dans l'app iPhone."],
  pt: ["Esta função não está disponível na app para iPhone.", "Os créditos push não podem ser comprados na app para iPhone."],
  nl: ["Deze functie is niet beschikbaar in de iPhone-app.", "Pushcredits kun je niet kopen in de iPhone-app."],
  da: ["Denne funktion findes ikke i iPhone-appen.", "Push-credits kan ikke købes i iPhone-appen."],
  cs: ["Tato funkce není v aplikaci pro iPhone dostupná.", "Push kredity nelze v aplikaci pro iPhone koupit."],
  el: ["Αυτή η λειτουργία δεν είναι διαθέσιμη στην εφαρμογή για iPhone.", "Δεν είναι δυνατή η αγορά push credits στην εφαρμογή για iPhone."],
  et: ["See funktsioon pole iPhone'i äpis saadaval.", "Push-krediiti ei saa iPhone'i äpis osta."],
  fi: ["Tämä toiminto ei ole käytettävissä iPhone-sovelluksessa.", "Push-krediittejä ei voi ostaa iPhone-sovelluksessa."],
  hu: ["Ez a funkció nem érhető el az iPhone-alkalmazásban.", "Push-kreditet nem lehet vásárolni az iPhone-alkalmazásban."],
  bg: ["Тази функция не е налична в приложението за iPhone.", "Push кредити не могат да се купят в приложението за iPhone."],
  hr: ["Ova funkcija nije dostupna u aplikaciji za iPhone.", "Push kredite nije moguće kupiti u aplikaciji za iPhone."],
  bs: ["Ova funkcija nije dostupna u aplikaciji za iPhone.", "Push kredite nije moguće kupiti u aplikaciji za iPhone."],
  sr: ["Ova funkcija nije dostupna u aplikaciji za iPhone.", "Push kredite nije moguće kupiti u aplikaciji za iPhone."],
  tr: ["Bu özellik iPhone uygulamasında kullanılamıyor.", "Push kredileri iPhone uygulamasında satın alınamıyor."],
  ja: ["この機能はiPhoneアプリではご利用いただけません。", "プッシュクレジットはiPhoneアプリでは購入できません。"],
  pl: ["Ta funkcja nie jest dostępna w aplikacji na iPhone'a.", "Kredytów push nie można kupić w aplikacji na iPhone'a."],
  ro: ["Această funcție nu este disponibilă în aplicația pentru iPhone.", "Creditele push nu pot fi cumpărate în aplicația pentru iPhone."],
  sk: ["Táto funkcia nie je v aplikácii pre iPhone dostupná.", "Push kredity sa v aplikácii pre iPhone nedajú kúpiť."],
  sl: ["Ta funkcija v aplikaciji za iPhone ni na voljo.", "Push kreditov v aplikaciji za iPhone ni mogoče kupiti."],
  mk: ["Оваа функција не е достапна во апликацијата за iPhone.", "Push кредити не можат да се купат во апликацијата за iPhone."],
  sq: ["Ky funksion nuk është i disponueshëm në aplikacionin për iPhone.", "Kreditet push nuk mund të blihen në aplikacionin për iPhone."],
  sv: ["Den här funktionen finns inte i iPhone-appen.", "Push-krediter kan inte köpas i iPhone-appen."],
  no: ["Denne funksjonen er ikke tilgjengelig i iPhone-appen.", "Push-kreditter kan ikke kjøpes i iPhone-appen."],
  lt: ["Ši funkcija „iPhone“ programėlėje nepasiekiama.", "„Push“ kreditų „iPhone“ programėlėje nusipirkti negalima."],
  lv: ["Šī funkcija iPhone lietotnē nav pieejama.", "Push kredītus iPhone lietotnē nevar iegādāties."],
  ru: ["Эта функция недоступна в приложении для iPhone.", "Push-кредиты нельзя купить в приложении для iPhone."],
  uk: ["Ця функція недоступна в застосунку для iPhone.", "Push-кредити не можна купити в застосунку для iPhone."],
  ca: ["Aquesta funció no està disponible a l'app per a iPhone.", "Els crèdits push no es poden comprar a l'app per a iPhone."],
  ar: ["هذه الميزة غير متاحة في تطبيق iPhone.", "لا يمكن شراء أرصدة الإشعارات في تطبيق iPhone."],
  he: ["התכונה הזו לא זמינה באפליקציה לאייפון.", "אי אפשר לקנות קרדיטים להודעות פוש באפליקציה לאייפון."],
  zh: ["iPhone 应用中不提供此功能。", "iPhone 应用中无法购买推送点数。"],
  ko: ["이 기능은 iPhone 앱에서 사용할 수 없습니다.", "푸시 크레딧은 iPhone 앱에서 구매할 수 없습니다."],
  hi: ["यह सुविधा iPhone ऐप में उपलब्ध नहीं है।", "पुश क्रेडिट iPhone ऐप में नहीं खरीदे जा सकते।"],
  id: ["Fitur ini tidak tersedia di aplikasi iPhone.", "Kredit push tidak bisa dibeli di aplikasi iPhone."],
  vi: ["Tính năng này không có trong ứng dụng iPhone.", "Không thể mua tín dụng push trong ứng dụng iPhone."],
  th: ["ฟีเจอร์นี้ไม่มีในแอปสำหรับ iPhone", "ไม่สามารถซื้อเครดิตพุชในแอปสำหรับ iPhone ได้"],
};

if (window.ISRApp?.native && window.ISRApp.platform === "ios") {
  const [feature, credits] = TEXT[LANG] || TEXT.en;
  const p = (text, cls) => { const e = document.createElement("div"); e.className = "iosnote " + cls; const x = document.createElement("p"); x.style.margin = "0"; x.textContent = text; e.append(x); return e; };
  const panel = n => document.querySelector(`[data-panel="${n}"]`);
  for (const n of ["archive", "gift"]) panel(n)?.prepend(p(feature, "card"));
  panel("push")?.prepend(p(feature, "card guestonly")); // guests pay for every push message
  const c = p(credits, "rescredit"); c.style.cssText = "margin-top:16px;padding:14px 16px;border-radius:14px;background:#fffaf0;border:1px solid var(--line)";
  document.querySelector("#pushBook")?.after(c); // residents: the credits they have can be spent
  document.documentElement.classList.add("ios-notes"); // from now on app-bridge.js shows the tabs with these notes
}
