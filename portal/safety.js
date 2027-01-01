// Report a message and block a person in the community (30.12.2026; Apple asks for both in apps with a chat, App Review
// Guidelines 1.2). Used by portal/community.js in Mission Control, in the browser and in the apps.
//   communityReports/{id}   a reported message, only ISR reads it (admin page, tab Community)
//   communityBlocks/{uid}   {uids: {other uid: name}}: whose messages this login doesn't want to see; only for itself
// Blocking is silent: the other person is not told and can go on writing, this login just doesn't see it or get pushes for it
// (scripts/community_push.py).
import { db, fsM } from "./fb.js";

// [Report, question, thanks, Block, Unblock, block question], written by Claude in all languages of Mission Control
export const TEXT = {
  en: ["Report", "Report this message to Ibiza Stardust Radio?", "Thank you. We'll look at the message.", "Block", "Unblock", "Block {name}? You won't see their messages any more."],
  de: ["Melden", "Diese Nachricht an Ibiza Stardust Radio melden?", "Danke. Wir sehen uns die Nachricht an.", "Blockieren", "Nicht mehr blockieren", "{name} blockieren? Du siehst dann keine Nachrichten mehr von diesem DJ."],
  es: ["Denunciar", "¿Denunciar este mensaje a Ibiza Stardust Radio?", "Gracias. Revisaremos el mensaje.", "Bloquear", "Desbloquear", "¿Bloquear a {name}? Dejarás de ver sus mensajes."],
  it: ["Segnala", "Segnalare questo messaggio a Ibiza Stardust Radio?", "Grazie. Controlleremo il messaggio.", "Blocca", "Sblocca", "Bloccare {name}? Non vedrai più i suoi messaggi."],
  fr: ["Signaler", "Signaler ce message à Ibiza Stardust Radio ?", "Merci. Nous allons examiner le message.", "Bloquer", "Débloquer", "Bloquer {name} ? Tu ne verras plus ses messages."],
  pt: ["Denunciar", "Denunciar esta mensagem à Ibiza Stardust Radio?", "Obrigado. Vamos analisar a mensagem.", "Bloquear", "Desbloquear", "Bloquear {name}? Deixas de ver as suas mensagens."],
  nl: ["Melden", "Dit bericht melden bij Ibiza Stardust Radio?", "Bedankt. We bekijken het bericht.", "Blokkeren", "Deblokkeren", "{name} blokkeren? Je ziet dan geen berichten meer van deze dj."],
  da: ["Anmeld", "Vil du anmelde denne besked til Ibiza Stardust Radio?", "Tak. Vi ser på beskeden.", "Bloker", "Fjern blokering", "Vil du blokere {name}? Du ser ikke længere beskeder fra denne DJ."],
  cs: ["Nahlásit", "Nahlásit tuto zprávu Ibiza Stardust Radiu?", "Děkujeme. Na zprávu se podíváme.", "Blokovat", "Odblokovat", "Zablokovat {name}? Zprávy tohoto DJ už neuvidíš."],
  el: ["Αναφορά", "Να αναφερθεί αυτό το μήνυμα στο Ibiza Stardust Radio;", "Ευχαριστούμε. Θα εξετάσουμε το μήνυμα.", "Αποκλεισμός", "Κατάργηση αποκλεισμού", "Αποκλεισμός: {name}; Δεν θα βλέπεις πλέον τα μηνύματά του/της."],
  et: ["Teata", "Kas teatada sellest sõnumist Ibiza Stardust Radiole?", "Aitäh. Vaatame sõnumi üle.", "Blokeeri", "Tühista blokeering", "Kas blokeerida {name}? Sa ei näe enam selle DJ sõnumeid."],
  fi: ["Ilmoita", "Ilmoitetaanko tästä viestistä Ibiza Stardust Radiolle?", "Kiitos. Tarkistamme viestin.", "Estä", "Poista esto", "Estetäänkö {name}? Et näe enää tämän DJ:n viestejä."],
  hu: ["Jelentés", "Jelented ezt az üzenetet az Ibiza Stardust Radiónak?", "Köszönjük. Megnézzük az üzenetet.", "Letiltás", "Letiltás feloldása", "Letiltod: {name}? Többé nem látod az üzeneteit."],
  bg: ["Докладвай", "Да докладваме ли това съобщение на Ibiza Stardust Radio?", "Благодарим. Ще прегледаме съобщението.", "Блокирай", "Отблокирай", "Да блокираме ли {name}? Вече няма да виждаш съобщенията на този DJ."],
  hr: ["Prijavi", "Prijaviti ovu poruku Ibiza Stardust Radiju?", "Hvala. Pogledat ćemo poruku.", "Blokiraj", "Odblokiraj", "Blokirati {name}? Više nećeš vidjeti poruke ovog DJ-a."],
  bs: ["Prijavi", "Prijaviti ovu poruku Ibiza Stardust Radiju?", "Hvala. Pogledat ćemo poruku.", "Blokiraj", "Odblokiraj", "Blokirati {name}? Više nećeš vidjeti poruke ovog DJ-a."],
  sr: ["Prijavi", "Prijaviti ovu poruku Ibiza Stardust Radiju?", "Hvala. Pogledaćemo poruku.", "Blokiraj", "Odblokiraj", "Blokirati {name}? Više nećeš videti poruke ovog DJ-a."],
  tr: ["Bildir", "Bu mesaj Ibiza Stardust Radio'ya bildirilsin mi?", "Teşekkürler. Mesajı inceleyeceğiz.", "Engelle", "Engeli kaldır", "{name} engellensin mi? Artık mesajlarını görmeyeceksin."],
  ja: ["報告", "このメッセージをIbiza Stardust Radioに報告しますか？", "ありがとうございます。メッセージを確認します。", "ブロック", "ブロックを解除", "{name}をブロックしますか？このDJのメッセージは表示されなくなります。"],
  pl: ["Zgłoś", "Zgłosić tę wiadomość do Ibiza Stardust Radio?", "Dziękujemy. Sprawdzimy tę wiadomość.", "Zablokuj", "Odblokuj", "Zablokować {name}? Nie będziesz już widzieć wiadomości tego DJ-a."],
  ro: ["Raportează", "Raportezi acest mesaj către Ibiza Stardust Radio?", "Mulțumim. Vom verifica mesajul.", "Blochează", "Deblochează", "Blochezi pe {name}? Nu vei mai vedea mesajele acestui DJ."],
  sk: ["Nahlásiť", "Nahlásiť túto správu Ibiza Stardust Radiu?", "Ďakujeme. Na správu sa pozrieme.", "Blokovať", "Odblokovať", "Zablokovať {name}? Správy tohto DJ už neuvidíš."],
  sl: ["Prijavi", "Želiš to sporočilo prijaviti Ibiza Stardust Radiu?", "Hvala. Sporočilo bomo pregledali.", "Blokiraj", "Odblokiraj", "Želiš blokirati {name}? Sporočil tega DJ-ja ne boš več videl/-a."],
  mk: ["Пријави", "Да се пријави оваа порака на Ibiza Stardust Radio?", "Благодариме. Ќе ја погледнеме пораката.", "Блокирај", "Одблокирај", "Да се блокира {name}? Повеќе нема да ги гледаш пораките од овој DJ."],
  sq: ["Raporto", "Ta raportosh këtë mesazh te Ibiza Stardust Radio?", "Faleminderit. Do ta shohim mesazhin.", "Blloko", "Zhblloko", "Ta bllokosh {name}? Nuk do t'i shohësh më mesazhet e këtij DJ-i."],
  sv: ["Anmäl", "Vill du anmäla det här meddelandet till Ibiza Stardust Radio?", "Tack. Vi tittar på meddelandet.", "Blockera", "Avblockera", "Vill du blockera {name}? Du ser inte längre den här DJ:ns meddelanden."],
  no: ["Rapporter", "Vil du rapportere denne meldingen til Ibiza Stardust Radio?", "Takk. Vi ser på meldingen.", "Blokker", "Fjern blokkering", "Vil du blokkere {name}? Du ser ikke lenger meldinger fra denne DJ-en."],
  lt: ["Pranešti", "Pranešti apie šią žinutę Ibiza Stardust Radio?", "Ačiū. Peržiūrėsime žinutę.", "Blokuoti", "Atblokuoti", "Blokuoti {name}? Nebematysi šio DJ žinučių."],
  lv: ["Ziņot", "Vai ziņot par šo ziņu Ibiza Stardust Radio?", "Paldies. Mēs apskatīsim ziņu.", "Bloķēt", "Atbloķēt", "Vai bloķēt {name}? Tu vairs neredzēsi šī DJ ziņas."],
  ru: ["Пожаловаться", "Пожаловаться на это сообщение в Ibiza Stardust Radio?", "Спасибо. Мы посмотрим это сообщение.", "Заблокировать", "Разблокировать", "Заблокировать {name}? Ты больше не будешь видеть сообщения этого диджея."],
  uk: ["Поскаржитися", "Поскаржитися на це повідомлення до Ibiza Stardust Radio?", "Дякуємо. Ми переглянемо повідомлення.", "Заблокувати", "Розблокувати", "Заблокувати {name}? Ти більше не бачитимеш повідомлень цього діджея."],
  ca: ["Denuncia", "Vols denunciar aquest missatge a Ibiza Stardust Radio?", "Gràcies. Revisarem el missatge.", "Bloqueja", "Desbloqueja", "Vols bloquejar {name}? Ja no veuràs els seus missatges."],
  ar: ["إبلاغ", "هل تريد الإبلاغ عن هذه الرسالة إلى Ibiza Stardust Radio؟", "شكرًا لك. سنراجع الرسالة.", "حظر", "إلغاء الحظر", "هل تريد حظر {name}؟ لن تظهر لك رسائله بعد الآن."],
  he: ["דיווח", "לדווח על ההודעה הזאת ל-Ibiza Stardust Radio?", "תודה. נבדוק את ההודעה.", "חסימה", "ביטול חסימה", "לחסום את {name}? ההודעות של הדי ג'יי הזה לא יוצגו לך יותר."],
  zh: ["举报", "要向 Ibiza Stardust Radio 举报这条消息吗？", "谢谢。我们会查看这条消息。", "屏蔽", "取消屏蔽", "要屏蔽 {name} 吗？你将不再看到这位 DJ 的消息。"],
  ko: ["신고", "이 메시지를 Ibiza Stardust Radio에 신고할까요?", "감사합니다. 메시지를 확인하겠습니다.", "차단", "차단 해제", "{name} 님을 차단할까요? 이 DJ의 메시지가 더 이상 보이지 않습니다."],
  hi: ["रिपोर्ट करें", "क्या इस संदेश की रिपोर्ट Ibiza Stardust Radio को करनी है?", "धन्यवाद। हम इस संदेश को देखेंगे।", "ब्लॉक करें", "अनब्लॉक करें", "{name} को ब्लॉक करें? आपको इस DJ के संदेश अब नहीं दिखेंगे।"],
  id: ["Laporkan", "Laporkan pesan ini ke Ibiza Stardust Radio?", "Terima kasih. Kami akan memeriksa pesannya.", "Blokir", "Buka blokir", "Blokir {name}? Kamu tidak akan melihat pesannya lagi."],
  vi: ["Báo cáo", "Báo cáo tin nhắn này cho Ibiza Stardust Radio?", "Cảm ơn bạn. Chúng tôi sẽ xem tin nhắn này.", "Chặn", "Bỏ chặn", "Chặn {name}? Bạn sẽ không còn thấy tin nhắn của DJ này nữa."],
  th: ["รายงาน", "รายงานข้อความนี้ถึง Ibiza Stardust Radio ไหม", "ขอบคุณ เราจะตรวจสอบข้อความนี้", "บล็อก", "เลิกบล็อก", "บล็อก {name} ไหม คุณจะไม่เห็นข้อความของดีเจคนนี้อีก"],
};

// onChange: the list of blocked people changed (or arrived), draw again
export function startSafety({ me, acc, LANG, unsub, onChange }) {
  const T = TEXT[LANG] || TEXT.en, ref = fsM.doc(db, "communityBlocks", me.uid);
  let uids = {};
  unsub.push(fsM.onSnapshot(ref, d => { uids = (d.exists() && d.data().uids) || {}; onChange(); }, () => {}));
  const name = (s, n) => s.replace("{name}", () => n);
  return {
    T,
    blocked: uid => !!uid && Object.prototype.hasOwnProperty.call(uids, uid),
    blockText: n => name(T[5], n),
    set: (uid, n, on) => fsM.setDoc(ref, { uids: { [uid]: on ? String(n || "").slice(0, 100) : fsM.deleteField() }, t: fsM.serverTimestamp() }, { merge: true }),
    report: (m, ch) => fsM.addDoc(fsM.collection(db, "communityReports"), { by: me.uid, byName: acc.name || "", uid: m.uid || "", slug: m.slug || "",
      name: m.name || "", ch, msg: m.id, text: String(m.text || (m.ig ? [m.ig.url, m.ig.cap].filter(Boolean).join("\n") : "")).slice(0, 2000), img: m.img?.url || "", t: fsM.serverTimestamp() }),
  };
}
