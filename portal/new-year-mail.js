// New Year's greeting to all Resident DJs (Dragan 01.01.2027, scripts/new_year.py), in the language each DJ picked in Mission Control.
// Greeting line, footer and links use the translations of the other mails (portal/mail-lang/); the texts here were written by Claude.
import { render } from "./guest-mail.js?v=6";
import { dirOf } from "./mail-text.js?v=3";
import { TR as INVITE } from "./preview-mail-i18n.js";

// [subject and headline, thanks, wish]
export const NEW_YEAR = {
  en: ["Happy New Year", "Thank you for your music and for being part of Ibiza Stardust Radio.", "We wish you a healthy and happy 2027, full of music and unforgettable moments."],
  de: ["Frohes neues Jahr", "Danke für deine Musik und dafür, dass du Teil von Ibiza Stardust Radio bist.", "Wir wünschen dir ein gesundes und glückliches 2027 voller Musik und unvergesslicher Momente."],
  es: ["Feliz Año Nuevo", "Gracias por tu música y por formar parte de Ibiza Stardust Radio.", "Te deseamos un 2027 lleno de salud, felicidad, música y momentos inolvidables."],
  it: ["Buon anno", "Grazie per la tua musica e per far parte di Ibiza Stardust Radio.", "Ti auguriamo un 2027 pieno di salute, felicità, musica e momenti indimenticabili."],
  fr: ["Bonne année", "Merci pour ta musique et merci de faire partie d'Ibiza Stardust Radio.", "Nous te souhaitons une année 2027 pleine de santé, de bonheur, de musique et de moments inoubliables."],
  pt: ["Feliz Ano Novo", "Obrigado pela tua música e por fazeres parte da Ibiza Stardust Radio.", "Desejamos-te um 2027 cheio de saúde, felicidade, música e momentos inesquecíveis."],
  nl: ["Gelukkig nieuwjaar", "Bedankt voor je muziek en dat je deel uitmaakt van Ibiza Stardust Radio.", "We wensen je een gezond en gelukkig 2027 vol muziek en onvergetelijke momenten."],
  da: ["Godt nytår", "Tak for din musik og for at være en del af Ibiza Stardust Radio.", "Vi ønsker dig et sundt og lykkeligt 2027 fyldt med musik og uforglemmelige øjeblikke."],
  cs: ["Šťastný nový rok", "Děkujeme za tvou hudbu a za to, že jsi součástí Ibiza Stardust Radio.", "Přejeme ti zdravý a šťastný rok 2027 plný hudby a nezapomenutelných okamžiků."],
  el: ["Καλή χρονιά", "Σε ευχαριστούμε για τη μουσική σου και που είσαι μέρος του Ibiza Stardust Radio.", "Σου ευχόμαστε ένα 2027 γεμάτο υγεία, ευτυχία, μουσική και αξέχαστες στιγμές."],
  et: ["Head uut aastat", "Aitäh sinu muusika eest ja selle eest, et oled osa Ibiza Stardust Radiost.", "Soovime sulle tervet ja õnnelikku 2027. aastat, täis muusikat ja unustamatuid hetki."],
  fi: ["Hyvää uutta vuotta", "Kiitos musiikistasi ja siitä, että olet osa Ibiza Stardust Radiota.", "Toivotamme sinulle tervettä ja onnellista vuotta 2027, täynnä musiikkia ja unohtumattomia hetkiä."],
  hu: ["Boldog új évet", "Köszönjük a zenédet, és hogy az Ibiza Stardust Radio része vagy.", "Egészségben és boldogságban gazdag 2027-et kívánunk, tele zenével és felejthetetlen pillanatokkal."],
  bg: ["Честита Нова година", "Благодарим ти за музиката и че си част от Ibiza Stardust Radio.", "Пожелаваме ти здрава и щастлива 2027 година, изпълнена с музика и незабравими моменти."],
  hr: ["Sretna Nova godina", "Hvala ti na tvojoj glazbi i što si dio Ibiza Stardust Radija.", "Želimo ti zdravu i sretnu 2027. godinu, punu glazbe i nezaboravnih trenutaka."],
  bs: ["Sretna Nova godina", "Hvala ti na tvojoj muzici i što si dio Ibiza Stardust Radija.", "Želimo ti zdravu i sretnu 2027. godinu, punu muzike i nezaboravnih trenutaka."],
  sr: ["Srećna Nova godina", "Hvala ti na tvojoj muzici i što si deo Ibiza Stardust Radija.", "Želimo ti zdravu i srećnu 2027. godinu, punu muzike i nezaboravnih trenutaka."],
  tr: ["Mutlu yıllar", "Müziğin için ve Ibiza Stardust Radio'nun bir parçası olduğun için teşekkür ederiz.", "Sana sağlıklı, mutlu, müzik ve unutulmaz anlarla dolu bir 2027 dileriz."],
  ja: ["明けましておめでとうございます", "あなたの音楽と、Ibiza Stardust Radioの一員でいてくださることに感謝します。", "2027年が健康と幸せ、音楽、そして忘れられない瞬間に満ちた一年になりますように。"],
  pl: ["Szczęśliwego Nowego Roku", "Dziękujemy za Twoją muzykę i za to, że jesteś częścią Ibiza Stardust Radio.", "Życzymy Ci zdrowego i szczęśliwego roku 2027, pełnego muzyki i niezapomnianych chwil."],
  ro: ["Un An Nou fericit", "Îți mulțumim pentru muzica ta și pentru că faci parte din Ibiza Stardust Radio.", "Îți dorim un 2027 plin de sănătate, fericire, muzică și momente de neuitat."],
  sk: ["Šťastný nový rok", "Ďakujeme za tvoju hudbu a za to, že si súčasťou Ibiza Stardust Radio.", "Prajeme ti zdravý a šťastný rok 2027 plný hudby a nezabudnuteľných chvíľ."],
  sl: ["Srečno novo leto", "Hvala ti za tvojo glasbo in ker si del Ibiza Stardust Radia.", "Želimo ti zdravo in srečno leto 2027, polno glasbe in nepozabnih trenutkov."],
  mk: ["Среќна Нова година", "Ти благодариме за твојата музика и што си дел од Ibiza Stardust Radio.", "Ти посакуваме здрава и среќна 2027 година, полна со музика и незаборавни моменти."],
  sq: ["Gëzuar Vitin e Ri", "Faleminderit për muzikën tënde dhe që je pjesë e Ibiza Stardust Radio.", "Të urojmë një vit 2027 me shëndet e lumturi, plot muzikë dhe çaste të paharrueshme."],
  sv: ["Gott nytt år", "Tack för din musik och för att du är en del av Ibiza Stardust Radio.", "Vi önskar dig ett friskt och lyckligt 2027, fyllt av musik och oförglömliga stunder."],
  no: ["Godt nytt år", "Takk for musikken din og for at du er en del av Ibiza Stardust Radio.", "Vi ønsker deg et friskt og lykkelig 2027, fylt med musikk og uforglemmelige øyeblikk."],
  lt: ["Laimingų Naujųjų metų", "Ačiū už tavo muziką ir už tai, kad esi Ibiza Stardust Radio dalis.", "Linkime tau sveikų ir laimingų 2027 metų, kupinų muzikos ir nepamirštamų akimirkų."],
  lv: ["Laimīgu Jauno gadu", "Paldies par tavu mūziku un par to, ka esi daļa no Ibiza Stardust Radio.", "Novēlam tev veselīgu un laimīgu 2027. gadu, pilnu mūzikas un neaizmirstamu mirkļu."],
  ru: ["С Новым годом", "Спасибо за твою музыку и за то, что ты часть Ibiza Stardust Radio.", "Желаем тебе здоровья и счастья в 2027 году, много музыки и незабываемых моментов."],
  uk: ["З Новим роком", "Дякуємо за твою музику і за те, що ти частина Ibiza Stardust Radio.", "Бажаємо тобі здоров'я і щастя у 2027 році, багато музики та незабутніх моментів."],
  ca: ["Bon any nou", "Gràcies per la teva música i per formar part d'Ibiza Stardust Radio.", "Et desitgem un 2027 ple de salut, felicitat, música i moments inoblidables."],
  ar: ["سنة جديدة سعيدة", "شكرًا على موسيقاك وعلى كونك جزءًا من Ibiza Stardust Radio.", "نتمنى لك عام 2027 مليئًا بالصحة والسعادة والموسيقى واللحظات التي لا تُنسى."],
  he: ["שנה אזרחית טובה", "תודה על המוזיקה שלך ועל היותך חלק מ-Ibiza Stardust Radio.", "אנחנו מאחלים לך שנת 2027 מלאה בבריאות, אושר, מוזיקה ורגעים בלתי נשכחים."],
  zh: ["新年快乐", "感谢你的音乐，也感谢你成为 Ibiza Stardust Radio 的一员。", "祝你在2027年健康快乐，充满音乐与难忘的时刻。"],
  ko: ["새해 복 많이 받으세요", "당신의 음악에, 그리고 Ibiza Stardust Radio와 함께해 주셔서 감사합니다.", "건강과 행복, 음악, 그리고 잊지 못할 순간들로 가득한 2027년이 되시길 바랍니다."],
  hi: ["नया साल मुबारक", "आपके संगीत के लिए और Ibiza Stardust Radio का हिस्सा होने के लिए धन्यवाद।", "हम आपके लिए स्वास्थ्य, खुशी, संगीत और यादगार पलों से भरे 2027 की कामना करते हैं।"],
  id: ["Selamat Tahun Baru", "Terima kasih atas musikmu dan karena telah menjadi bagian dari Ibiza Stardust Radio.", "Semoga tahun 2027-mu sehat dan bahagia, penuh musik dan momen tak terlupakan."],
  vi: ["Chúc mừng năm mới", "Cảm ơn bạn vì âm nhạc của bạn và vì đã là một phần của Ibiza Stardust Radio.", "Chúc bạn một năm 2027 mạnh khỏe, hạnh phúc, tràn đầy âm nhạc và những khoảnh khắc khó quên."],
  th: ["สวัสดีปีใหม่", "ขอบคุณสำหรับเสียงเพลงของคุณ และที่เป็นส่วนหนึ่งของ Ibiza Stardust Radio", "ขอให้ปี 2027 ของคุณเต็มไปด้วยสุขภาพที่ดี ความสุข เสียงเพลง และช่วงเวลาที่น่าจดจำ"],
};

// unsub: token of the DJ's unsubscribe link (contact list, scripts/contacts.py), never kept in the web version (portal/mails.js)
export function newYearMail({ name, site, unsub = "", lang = "en", other }) {
  const [title, thanks, wish] = NEW_YEAR[lang] || NEW_YEAR.en, dir = dirOf(lang);
  const m = render(title, `Hi {name},

${thanks}

${wish}

Ibiza Stardust Radio`, site, {}, "", title, {
    theme: "gold", footer: "You got this email because you are a Resident DJ of Ibiza Stardust Radio.", lang, other, vars: { name } });
  // the greeting card look: the fireworks picture (with the ISR logo) instead of the round logo, everything centered
  const card = `<tr><td style="padding:0;line-height:0;font-size:0"><img src="${site}img/new-year-2027.jpg" width="600" alt="2027" style="display:block;border:0;width:100%;max-width:600px;height:auto;border-radius:20px 20px 0 0;font:300 48px/80px Helvetica,Arial,sans-serif;color:#fbbe48"></td></tr>`;
  let html = m.html.replace(/<tr><td align="center" style="padding:36px 32px 8px 32px"><img [^>]*><\/td><\/tr>/, () => card)
    .replaceAll(`font:300 28px/34px`, `font:300 34px/42px`)
    .replaceAll(`color:#e8e2d8;text-align:${dir === "rtl" ? "right" : "left"}`, "color:#e8e2d8;text-align:center");
  return { subject: `${title} ✨`, ...withUnsub({ html, text: m.text }, { unsub, site, lang }) };
}
// the DJ's own unsubscribe link as the last line of the small print (gold layout)
export function withUnsub({ html, text, ...m }, { unsub, site, lang }) {
  if (unsub) {
    const href = `${site}mail/unsubscribe/?t=${encodeURIComponent(unsub)}&lang=${lang}`, label = INVITE[lang]?.unsub_link || "Unsubscribe";
    html = html.replace(/<\/td><\/tr><\/table>\s*<\/td><\/tr><\/table><\/body>/, end => `<br><a href="${href.replace(/&/g, "&amp;")}" style="color:#8d857a">${label}</a>${end}`);
    text += `\n\n${label}: ${href}`;
  }
  return { ...m, html, text };
}
