// "Share my show" (02.01.2027): on the next booked slot, for all residents, also those without a page on the site. A text with day and
// Ibiza time that the DJ can change, and buttons for WhatsApp, Facebook, email, the phone's own share menu and copying (TikTok has
// no share address for websites). The link goes to the DJ's page (dj/<slug>/), or to the main page when there is none;
// "ref" tells the website statistics (Plausible) where a listener came from.
// [button, text, "copied" message, copy button], by hand in every language of Mission Control
import { LANG, t } from "./i18n.js?v=97";
import { esc } from "../portal/fb.js";

const TEXT = {
  en: ["Share my show", "🎧 My next show on Ibiza Stardust Radio: {day}, {hour} (Ibiza time). Tune in!", "Copied. Paste it into your post.", "Copy text (TikTok and others)"],
  de: ["Meine Show teilen", "🎧 Meine nächste Show auf Ibiza Stardust Radio: {day}, {hour} (Ibiza-Zeit). Hört rein!", "Kopiert. Füge es in deinen Beitrag ein.", "Text kopieren (TikTok und andere)"],
  es: ["Compartir mi show", "🎧 Mi próximo show en Ibiza Stardust Radio: {day}, {hour} (hora de Ibiza). ¡Escúchalo!", "Copiado. Pégalo en tu publicación.", "Copiar texto (TikTok y otras)"],
  it: ["Condividi il mio show", "🎧 Il mio prossimo show su Ibiza Stardust Radio: {day}, {hour} (ora di Ibiza). Ascoltatelo!", "Copiato. Incollalo nel tuo post.", "Copia testo (TikTok e altri)"],
  fr: ["Partager mon show", "🎧 Mon prochain show sur Ibiza Stardust Radio : {day}, {hour} (heure d’Ibiza). À vos écoutes !", "Copié. Colle-le dans ta publication.", "Copier le texte (TikTok et autres)"],
  pt: ["Partilhar o meu show", "🎧 O meu próximo show na Ibiza Stardust Radio: {day}, {hour} (hora de Ibiza). Ouçam!", "Copiado. Cola-o na tua publicação.", "Copiar texto (TikTok e outros)"],
  nl: ["Mijn show delen", "🎧 Mijn volgende show op Ibiza Stardust Radio: {day}, {hour} (Ibiza-tijd). Luister mee!", "Gekopieerd. Plak het in je bericht.", "Tekst kopiëren (TikTok en andere)"],
  da: ["Del mit show", "🎧 Mit næste show på Ibiza Stardust Radio: {day}, {hour} (Ibiza-tid). Lyt med!", "Kopieret. Sæt det ind i dit opslag.", "Kopiér tekst (TikTok og andre)"],
  cs: ["Sdílet moji show", "🎧 Moje příští show na Ibiza Stardust Radio: {day}, {hour} (ibizský čas). Nalaďte si ji!", "Zkopírováno. Vlož to do svého příspěvku.", "Kopírovat text (TikTok a další)"],
  el: ["Κοινοποίηση του show μου", "🎧 Το επόμενο show μου στο Ibiza Stardust Radio: {day}, {hour} (ώρα Ίμπιζας). Συντονιστείτε!", "Αντιγράφηκε. Επικόλλησέ το στην ανάρτησή σου.", "Αντιγραφή κειμένου (TikTok και άλλα)"],
  et: ["Jaga minu saadet", "🎧 Minu järgmine saade Ibiza Stardust Radios: {day}, {hour} (Ibiza aeg). Kuulake!", "Kopeeritud. Kleebi see oma postitusse.", "Kopeeri tekst (TikTok ja muud)"],
  fi: ["Jaa ohjelmani", "🎧 Seuraava ohjelmani Ibiza Stardust Radiossa: {day}, {hour} (Ibizan aikaa). Kuuntele!", "Kopioitu. Liitä se julkaisuusi.", "Kopioi teksti (TikTok ja muut)"],
  hu: ["Műsorom megosztása", "🎧 A következő műsorom az Ibiza Stardust Radión: {day}, {hour} (ibizai idő). Hallgassátok!", "Másolva. Illeszd be a bejegyzésedbe.", "Szöveg másolása (TikTok és mások)"],
  bg: ["Сподели моето шоу", "🎧 Следващото ми шоу по Ibiza Stardust Radio: {day}, {hour} (време в Ибиса). Слушайте!", "Копирано. Постави го в публикацията си.", "Копирай текста (TikTok и други)"],
  hr: ["Podijeli moj show", "🎧 Moj sljedeći show na Ibiza Stardust Radiju: {day}, {hour} (vrijeme na Ibizi). Slušajte!", "Kopirano. Zalijepi u svoju objavu.", "Kopiraj tekst (TikTok i drugi)"],
  bs: ["Podijeli moj show", "🎧 Moj sljedeći show na Ibiza Stardust Radiju: {day}, {hour} (vrijeme na Ibizi). Slušajte!", "Kopirano. Zalijepi u svoju objavu.", "Kopiraj tekst (TikTok i drugi)"],
  sr: ["Podeli moj šou", "🎧 Moj sledeći šou na Ibiza Stardust Radiju: {day}, {hour} (vreme na Ibici). Slušajte!", "Kopirano. Nalepi u svoju objavu.", "Kopiraj tekst (TikTok i drugi)"],
  tr: ["Show’umu paylaş", "🎧 Ibiza Stardust Radio’daki bir sonraki show’um: {day}, {hour} (İbiza saati). Dinleyin!", "Kopyalandı. Gönderine yapıştır.", "Metni kopyala (TikTok ve diğerleri)"],
  ja: ["自分の番組をシェア", "🎧 Ibiza Stardust Radioでの次回の番組：{day} {hour}（イビサ時間）。ぜひ聴いてください！", "コピーしました。投稿に貼り付けてください。", "テキストをコピー（TikTokなど）"],
  pl: ["Udostępnij mój show", "🎧 Mój następny show w Ibiza Stardust Radio: {day}, {hour} (czas na Ibizie). Posłuchajcie!", "Skopiowano. Wklej to do swojego posta.", "Kopiuj tekst (TikTok i inne)"],
  ro: ["Distribuie show-ul meu", "🎧 Următorul meu show la Ibiza Stardust Radio: {day}, {hour} (ora Ibizei). Ascultați!", "Copiat. Lipește-l în postarea ta.", "Copiază textul (TikTok și altele)"],
  sk: ["Zdieľať moju show", "🎧 Moja ďalšia show na Ibiza Stardust Radio: {day}, {hour} (ibizský čas). Nalaďte si ju!", "Skopírované. Vlož to do svojho príspevku.", "Kopírovať text (TikTok a ďalšie)"],
  sl: ["Deli moj šov", "🎧 Moj naslednji šov na Ibiza Stardust Radiu: {day}, {hour} (čas na Ibizi). Prisluhnite!", "Kopirano. Prilepi v svojo objavo.", "Kopiraj besedilo (TikTok in drugi)"],
  mk: ["Сподели го моето шоу", "🎧 Моето следно шоу на Ibiza Stardust Radio: {day}, {hour} (време на Ибица). Слушајте!", "Копирано. Залепи го во твојата објава.", "Копирај текст (TikTok и други)"],
  sq: ["Ndaj show-n tim", "🎧 Show-i im i radhës në Ibiza Stardust Radio: {day}, {hour} (ora e Ibizës). Dëgjojeni!", "U kopjua. Ngjite në postimin tënd.", "Kopjo tekstin (TikTok dhe të tjera)"],
  sv: ["Dela min show", "🎧 Min nästa show på Ibiza Stardust Radio: {day}, {hour} (Ibiza-tid). Lyssna!", "Kopierat. Klistra in det i ditt inlägg.", "Kopiera text (TikTok och andra)"],
  no: ["Del showet mitt", "🎧 Mitt neste show på Ibiza Stardust Radio: {day}, {hour} (Ibiza-tid). Lytt!", "Kopiert. Lim det inn i innlegget ditt.", "Kopier tekst (TikTok og andre)"],
  lt: ["Dalintis mano laida", "🎧 Kita mano laida per Ibiza Stardust Radio: {day}, {hour} (Ibisos laiku). Klausykite!", "Nukopijuota. Įklijuok į savo įrašą.", "Kopijuoti tekstą (TikTok ir kt.)"],
  lv: ["Dalīties ar manu šovu", "🎧 Mans nākamais šovs Ibiza Stardust Radio: {day}, {hour} (Ibizas laiks). Klausieties!", "Nokopēts. Ielīmē to savā ierakstā.", "Kopēt tekstu (TikTok un citi)"],
  ru: ["Поделиться моим шоу", "🎧 Моё следующее шоу на Ibiza Stardust Radio: {day}, {hour} (время Ибицы). Слушайте!", "Скопировано. Вставь это в свою публикацию.", "Копировать текст (TikTok и другие)"],
  uk: ["Поділитися моїм шоу", "🎧 Моє наступне шоу на Ibiza Stardust Radio: {day}, {hour} (час Ібіци). Слухайте!", "Скопійовано. Встав це у свій допис.", "Копіювати текст (TikTok та інші)"],
  ca: ["Comparteix el meu show", "🎧 El meu pròxim show a Ibiza Stardust Radio: {day}, {hour} (hora d’Eivissa). Escolteu-lo!", "Copiat. Enganxa-ho a la teva publicació.", "Copia el text (TikTok i altres)"],
  ar: ["مشاركة عرضي", "🎧 عرضي القادم على Ibiza Stardust Radio: {day}، {hour} (بتوقيت إيبيزا). استمعوا إليه!", "تم النسخ. الصقه في منشورك.", "نسخ النص (TikTok وغيره)"],
  he: ["שיתוף התוכנית שלי", "🎧 התוכנית הבאה שלי ב-Ibiza Stardust Radio: {day}, {hour} (שעון איביזה). בואו להאזין!", "הועתק. אפשר להדביק בפוסט שלך.", "העתקת הטקסט (TikTok ואחרים)"],
  zh: ["分享我的节目", "🎧 我在 Ibiza Stardust Radio 的下一场节目：{day} {hour}（伊维萨时间）。欢迎收听！", "已复制，请粘贴到你的帖子中。", "复制文字（TikTok 等）"],
  ko: ["내 쇼 공유하기", "🎧 Ibiza Stardust Radio 다음 쇼: {day} {hour} (이비자 시간). 많이 들어주세요!", "복사했습니다. 게시물에 붙여넣으세요.", "텍스트 복사 (TikTok 등)"],
  hi: ["मेरा शो शेयर करें", "🎧 Ibiza Stardust Radio पर मेरा अगला शो: {day}, {hour} (इबीसा समय)। ज़रूर सुनें!", "कॉपी हो गया। इसे अपनी पोस्ट में पेस्ट करें।", "टेक्स्ट कॉपी करें (TikTok और अन्य)"],
  id: ["Bagikan show saya", "🎧 Show saya berikutnya di Ibiza Stardust Radio: {day}, {hour} (waktu Ibiza). Dengarkan, ya!", "Disalin. Tempelkan di postinganmu.", "Salin teks (TikTok dan lainnya)"],
  vi: ["Chia sẻ show của tôi", "🎧 Show tiếp theo của tôi trên Ibiza Stardust Radio: {day}, {hour} (giờ Ibiza). Hãy đón nghe!", "Đã sao chép. Hãy dán vào bài đăng của bạn.", "Sao chép nội dung (TikTok và khác)"],
  th: ["แชร์โชว์ของฉัน", "🎧 โชว์ครั้งต่อไปของฉันทาง Ibiza Stardust Radio: {day} {hour} (เวลาอิบิซา) มาฟังกันนะ!", "คัดลอกแล้ว วางลงในโพสต์ของคุณได้เลย", "คัดลอกข้อความ (TikTok และอื่นๆ)"],
};
const [BTN, MSG, COPIED, COPY] = TEXT[LANG] || TEXT.en;
const SITE = "https://ibizastardustradio.com/";

export const shareButton = id => `<button type="button" class="btn" data-share="${esc(id)}" aria-expanded="false">${esc(BTN)}</button>`;

// does this DJ have a page on the site? Asked once, when the first panel opens
let page = null;
const hasPage = slug => page ||= fetch(`../dj/${encodeURIComponent(slug)}/`, { method: "HEAD" }).then(r => r.ok).catch(() => false);

// li = the slot in "Your booked slots", day and hour as shown there
export async function openShare(btn, { slug, day, hour }) {
  const li = btn.closest("li"), open = li.querySelector(".sharebox");
  if (open) { open.remove(); return btn.setAttribute("aria-expanded", "false"); }
  btn.setAttribute("aria-expanded", "true");
  const own = await hasPage(slug);
  if (li.querySelector(".sharebox")) return;
  const link = ref => own ? `${SITE}dj/${slug}/?ref=${ref}` : `${SITE}?ref=${ref}&utm_campaign=${encodeURIComponent(slug)}`;
  const box = document.createElement("div"); box.className = "sharebox";
  box.innerHTML = `<textarea rows="3" aria-label="${esc(BTN)}">${esc(MSG.replace("{day}", day).replace("{hour}", hour))}</textarea>
    <div class="mute small" dir="ltr">${esc((own ? `${SITE}dj/${slug}/` : SITE).replace("https://", ""))}</div>
    <div class="actions"><a class="btn ghost" data-to="whatsapp" target="_blank" rel="noopener">WhatsApp</a><a class="btn ghost" data-to="facebook" target="_blank" rel="noopener">Facebook</a><a class="btn ghost" data-to="email">${esc(t("Email"))}</a><button type="button" class="btn ghost" data-to="copy">${esc(COPY)}</button>${navigator.share ? `<button type="button" class="btn ghost" data-to="apps">${esc(t("Share"))}</button>` : ""}</div>
    <div class="small" role="status"></div>`;
  li.append(box);
  const ta = box.querySelector("textarea"), note = s => { box.querySelector("[role=status]").textContent = s; };
  const full = ref => `${ta.value.trim()}\n${link(ref)}`;
  const q = encodeURIComponent;
  const copy = text => (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => note(COPIED)).catch(() => { ta.select(); });
  box.addEventListener("click", e => {
    const b = e.target.closest("[data-to]"), to = b?.dataset.to;
    if (to) note("");
    if (to === "whatsapp") b.href = `https://wa.me/?text=${q(full("whatsapp"))}`;
    // Facebook only takes the link, so the text goes to the clipboard
    if (to === "facebook") { b.href = `https://www.facebook.com/sharer/sharer.php?u=${q(link("facebook"))}`; copy(ta.value.trim()); }
    if (to === "email") b.href = `mailto:?subject=${q("Ibiza Stardust Radio")}&body=${q(full("email"))}`;
    if (to === "copy") copy(full("social"));
    if (to === "apps") navigator.share({ text: ta.value.trim(), url: link("share") }).catch(() => {});
  });
  for (const a of box.querySelectorAll("a[data-to]")) a.href = "#"; // focusable by keyboard; the real address is set on the tap
}
