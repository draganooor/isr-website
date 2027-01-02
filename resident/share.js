// "Share my show" (02.01.2027): on the next booked slot, for all residents, also those without a page on the site. Opens WhatsApp
// (only WhatsApp, Dragan 02.01.2027) with a text with day and Ibiza time, which the DJ can still change there. The link goes to
// the DJ's page (dj/<slug>/), or straight to the radio (main page) when there is none; "ref" shows in the website statistics.
// [button, text], by hand in every language of Mission Control
import { LANG } from "./i18n.js?v=97";
import { esc } from "../portal/fb.js";

const TEXT = {
  en: ["Share my show", "🎧 My next show on Ibiza Stardust Radio: {day}, {hour} (Ibiza time). Tune in!"],
  de: ["Meine Show teilen", "🎧 Meine nächste Show auf Ibiza Stardust Radio: {day}, {hour} (Ibiza-Zeit). Hört rein!"],
  es: ["Compartir mi show", "🎧 Mi próximo show en Ibiza Stardust Radio: {day}, {hour} (hora de Ibiza). ¡Escúchalo!"],
  it: ["Condividi il mio show", "🎧 Il mio prossimo show su Ibiza Stardust Radio: {day}, {hour} (ora di Ibiza). Ascoltatelo!"],
  fr: ["Partager mon show", "🎧 Mon prochain show sur Ibiza Stardust Radio : {day}, {hour} (heure d’Ibiza). À vos écoutes !"],
  pt: ["Partilhar o meu show", "🎧 O meu próximo show na Ibiza Stardust Radio: {day}, {hour} (hora de Ibiza). Ouçam!"],
  nl: ["Mijn show delen", "🎧 Mijn volgende show op Ibiza Stardust Radio: {day}, {hour} (Ibiza-tijd). Luister mee!"],
  da: ["Del mit show", "🎧 Mit næste show på Ibiza Stardust Radio: {day}, {hour} (Ibiza-tid). Lyt med!"],
  cs: ["Sdílet moji show", "🎧 Moje příští show na Ibiza Stardust Radio: {day}, {hour} (ibizský čas). Nalaďte si ji!"],
  el: ["Κοινοποίηση του show μου", "🎧 Το επόμενο show μου στο Ibiza Stardust Radio: {day}, {hour} (ώρα Ίμπιζας). Συντονιστείτε!"],
  et: ["Jaga minu saadet", "🎧 Minu järgmine saade Ibiza Stardust Radios: {day}, {hour} (Ibiza aeg). Kuulake!"],
  fi: ["Jaa ohjelmani", "🎧 Seuraava ohjelmani Ibiza Stardust Radiossa: {day}, {hour} (Ibizan aikaa). Kuuntele!"],
  hu: ["Műsorom megosztása", "🎧 A következő műsorom az Ibiza Stardust Radión: {day}, {hour} (ibizai idő). Hallgassátok!"],
  bg: ["Сподели моето шоу", "🎧 Следващото ми шоу по Ibiza Stardust Radio: {day}, {hour} (време в Ибиса). Слушайте!"],
  hr: ["Podijeli moj show", "🎧 Moj sljedeći show na Ibiza Stardust Radiju: {day}, {hour} (vrijeme na Ibizi). Slušajte!"],
  bs: ["Podijeli moj show", "🎧 Moj sljedeći show na Ibiza Stardust Radiju: {day}, {hour} (vrijeme na Ibizi). Slušajte!"],
  sr: ["Podeli moj šou", "🎧 Moj sledeći šou na Ibiza Stardust Radiju: {day}, {hour} (vreme na Ibici). Slušajte!"],
  tr: ["Show’umu paylaş", "🎧 Ibiza Stardust Radio’daki bir sonraki show’um: {day}, {hour} (İbiza saati). Dinleyin!"],
  ja: ["自分の番組をシェア", "🎧 Ibiza Stardust Radioでの次回の番組：{day} {hour}（イビサ時間）。ぜひ聴いてください！"],
  pl: ["Udostępnij mój show", "🎧 Mój następny show w Ibiza Stardust Radio: {day}, {hour} (czas na Ibizie). Posłuchajcie!"],
  ro: ["Distribuie show-ul meu", "🎧 Următorul meu show la Ibiza Stardust Radio: {day}, {hour} (ora Ibizei). Ascultați!"],
  sk: ["Zdieľať moju show", "🎧 Moja ďalšia show na Ibiza Stardust Radio: {day}, {hour} (ibizský čas). Nalaďte si ju!"],
  sl: ["Deli moj šov", "🎧 Moj naslednji šov na Ibiza Stardust Radiu: {day}, {hour} (čas na Ibizi). Prisluhnite!"],
  mk: ["Сподели го моето шоу", "🎧 Моето следно шоу на Ibiza Stardust Radio: {day}, {hour} (време на Ибица). Слушајте!"],
  sq: ["Ndaj show-n tim", "🎧 Show-i im i radhës në Ibiza Stardust Radio: {day}, {hour} (ora e Ibizës). Dëgjojeni!"],
  sv: ["Dela min show", "🎧 Min nästa show på Ibiza Stardust Radio: {day}, {hour} (Ibiza-tid). Lyssna!"],
  no: ["Del showet mitt", "🎧 Mitt neste show på Ibiza Stardust Radio: {day}, {hour} (Ibiza-tid). Lytt!"],
  lt: ["Dalintis mano laida", "🎧 Kita mano laida per Ibiza Stardust Radio: {day}, {hour} (Ibisos laiku). Klausykite!"],
  lv: ["Dalīties ar manu šovu", "🎧 Mans nākamais šovs Ibiza Stardust Radio: {day}, {hour} (Ibizas laiks). Klausieties!"],
  ru: ["Поделиться моим шоу", "🎧 Моё следующее шоу на Ibiza Stardust Radio: {day}, {hour} (время Ибицы). Слушайте!"],
  uk: ["Поділитися моїм шоу", "🎧 Моє наступне шоу на Ibiza Stardust Radio: {day}, {hour} (час Ібіци). Слухайте!"],
  ca: ["Comparteix el meu show", "🎧 El meu pròxim show a Ibiza Stardust Radio: {day}, {hour} (hora d’Eivissa). Escolteu-lo!"],
  ar: ["مشاركة عرضي", "🎧 عرضي القادم على Ibiza Stardust Radio: {day}، {hour} (بتوقيت إيبيزا). استمعوا إليه!"],
  he: ["שיתוף התוכנית שלי", "🎧 התוכנית הבאה שלי ב-Ibiza Stardust Radio: {day}, {hour} (שעון איביזה). בואו להאזין!"],
  zh: ["分享我的节目", "🎧 我在 Ibiza Stardust Radio 的下一场节目：{day} {hour}（伊维萨时间）。欢迎收听！"],
  ko: ["내 쇼 공유하기", "🎧 Ibiza Stardust Radio 다음 쇼: {day} {hour} (이비자 시간). 많이 들어주세요!"],
  hi: ["मेरा शो शेयर करें", "🎧 Ibiza Stardust Radio पर मेरा अगला शो: {day}, {hour} (इबीसा समय)। ज़रूर सुनें!"],
  id: ["Bagikan show saya", "🎧 Show saya berikutnya di Ibiza Stardust Radio: {day}, {hour} (waktu Ibiza). Dengarkan, ya!"],
  vi: ["Chia sẻ show của tôi", "🎧 Show tiếp theo của tôi trên Ibiza Stardust Radio: {day}, {hour} (giờ Ibiza). Hãy đón nghe!"],
  th: ["แชร์โชว์ของฉัน", "🎧 โชว์ครั้งต่อไปของฉันทาง Ibiza Stardust Radio: {day} {hour} (เวลาอิบิซา) มาฟังกันนะ!"],
};
const [BTN, MSG] = TEXT[LANG] || TEXT.en;
const SITE = "https://ibizastardustradio.com/";

// does this DJ have a page on the site? Asked once
let page = null;
const hasPage = slug => page ||= fetch(`../dj/${encodeURIComponent(slug)}/`, { method: "HEAD" }).then(r => r.ok).catch(() => false);

// day and hour as shown in "Your booked slots"
const address = (own, { slug, day, hour }) => "https://wa.me/?text=" + encodeURIComponent(MSG.replace("{day}", day).replace("{hour}", hour) + "\n"
  + (own ? `${SITE}dj/${slug}/?ref=whatsapp` : `${SITE}?ref=whatsapp`));
export const shareButton = x => `<a class="btn" data-share href="${esc(address(false, x))}" target="_blank" rel="noopener">${esc(BTN)} (WhatsApp)</a>`;
// after the list is drawn: the link goes to the DJ's own page if there is one
export const linkShare = (box, x) => hasPage(x.slug).then(own => { const a = box.querySelector("[data-share]"); if (a && own) a.href = address(true, x); });
