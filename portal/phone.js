// "Which phone do you have?" (Dragan 27.12.2026): every resident answers once with one tap when Mission Control opens.
// The window can't be closed without an answer. Android: the new ISR app is on Google Play, with a button to it.
// iPhone: we remember it; once the new iPhone app is in the App Store set READY.ios = true, then everyone who answered
// iPhone sees the same "it's here" window once.
// residentPhone/{uid}: phone ("android" | "ios"), told (has seen "it's here"), app (has opened Mission Control in the new
// app), slug, name, t. Only ISR reads the list (admin/signups.js). In the new app itself nobody is asked.
// The test login keeps its answer in this browser only (until the next test reset).
import { db, fsM, esc } from "./fb.js";

export const READY = { android: true, ios: false };
const STORE = {
  android: ["Android", "Google Play", "https://play.google.com/store/apps/details?id=com.icreo.ibizastardustradio1"],
  ios: ["iPhone", "App Store", "https://apps.apple.com/app/ibiza-stardust-radio/id6444895307"],
};

// [question, "it's here", what to do, button, iPhone: later], written by Claude in all languages of Mission Control
export const TEXT = {
  en: ["Which phone do you have?", "The new ISR app ({phone}) is here", "Mission Control is built in, and the radio keeps playing when you lock your screen. If you already have our app, please update it. Then open it and log in.", "Open {store}", "Thank you! The new iPhone app isn't ready yet. We'll let you know here as soon as it is."],
  de: ["Welches Handy hast du?", "Die neue ISR-App ({phone}) ist da", "Mission Control ist eingebaut, und das Radio läuft weiter, wenn du den Bildschirm sperrst. Wenn du unsere App schon hast, aktualisiere sie bitte. Öffne sie dann und logge dich ein.", "{store} öffnen", "Danke! Die neue iPhone-App ist noch nicht fertig. Wir sagen dir hier Bescheid, sobald es so weit ist."],
  es: ["¿Qué móvil tienes?", "La nueva app de ISR ({phone}) ya está aquí", "Mission Control viene integrado y la radio sigue sonando cuando bloqueas la pantalla. Si ya tienes nuestra app, actualízala. Después ábrela e inicia sesión.", "Abrir {store}", "¡Gracias! La nueva app para iPhone todavía no está lista. Te avisaremos aquí en cuanto lo esté."],
  it: ["Che telefono hai?", "La nuova app ISR ({phone}) è arrivata", "Mission Control è integrato e la radio continua a suonare quando blocchi lo schermo. Se hai già la nostra app, aggiornala. Poi aprila e accedi.", "Apri {store}", "Grazie! La nuova app per iPhone non è ancora pronta. Ti avviseremo qui appena lo sarà."],
  fr: ["Quel téléphone as-tu ?", "La nouvelle app ISR ({phone}) est arrivée", "Mission Control est intégré et la radio continue quand tu verrouilles l'écran. Si tu as déjà notre app, mets-la à jour. Ensuite, ouvre-la et connecte-toi.", "Ouvrir {store}", "Merci ! La nouvelle app iPhone n'est pas encore prête. Nous te préviendrons ici dès qu'elle le sera."],
  pt: ["Que telemóvel tens?", "A nova app da ISR ({phone}) já chegou", "O Mission Control está integrado e a rádio continua a tocar quando bloqueias o ecrã. Se já tens a nossa app, atualiza-a. Depois abre-a e inicia sessão.", "Abrir {store}", "Obrigado! A nova app para iPhone ainda não está pronta. Avisamos-te aqui assim que estiver."],
  nl: ["Welke telefoon heb je?", "De nieuwe ISR-app ({phone}) is er", "Mission Control zit erin en de radio speelt door als je je scherm vergrendelt. Heb je onze app al, werk hem dan bij. Open hem daarna en log in.", "{store} openen", "Bedankt! De nieuwe iPhone-app is nog niet klaar. We laten het je hier weten zodra hij er is."],
  da: ["Hvilken telefon har du?", "Den nye ISR-app ({phone}) er her", "Mission Control er indbygget, og radioen spiller videre, når du låser skærmen. Har du allerede vores app, så opdater den. Åbn den derefter, og log ind.", "Åbn {store}", "Tak! Den nye iPhone-app er ikke klar endnu. Vi giver dig besked her, så snart den er."],
  cs: ["Jaký máš telefon?", "Nová aplikace ISR ({phone}) je tady", "Mission Control je její součástí a rádio hraje dál, i když zamkneš obrazovku. Pokud už naši aplikaci máš, aktualizuj ji. Pak ji otevři a přihlas se.", "Otevřít {store}", "Díky! Nová aplikace pro iPhone ještě není hotová. Jakmile bude, dáme ti tady vědět."],
  el: ["Τι κινητό έχεις;", "Η νέα εφαρμογή ISR ({phone}) είναι εδώ", "Το Mission Control είναι ενσωματωμένο και το ραδιόφωνο συνεχίζει να παίζει όταν κλειδώνεις την οθόνη. Αν έχεις ήδη την εφαρμογή μας, ενημέρωσέ την. Μετά άνοιξέ την και συνδέσου.", "Άνοιγμα {store}", "Ευχαριστούμε! Η νέα εφαρμογή για iPhone δεν είναι ακόμα έτοιμη. Θα σε ενημερώσουμε εδώ μόλις είναι."],
  et: ["Milline telefon sul on?", "Uus ISR-i äpp ({phone}) on kohal", "Mission Control on sisse ehitatud ja raadio mängib edasi ka siis, kui ekraani lukustad. Kui meie äpp on sul juba olemas, uuenda seda. Seejärel ava see ja logi sisse.", "Ava {store}", "Aitäh! Uus iPhone'i äpp pole veel valmis. Anname sulle siin teada kohe, kui see valmis on."],
  fi: ["Mikä puhelin sinulla on?", "Uusi ISR-sovellus ({phone}) on täällä", "Mission Control on mukana, ja radio soi edelleen, kun lukitset näytön. Jos sinulla on jo sovelluksemme, päivitä se. Avaa se sitten ja kirjaudu sisään.", "Avaa {store}", "Kiitos! Uusi iPhone-sovellus ei ole vielä valmis. Ilmoitamme sinulle täällä heti, kun se on."],
  hu: ["Milyen telefonod van?", "Itt az új ISR-alkalmazás ({phone})", "A Mission Control be van építve, és a rádió akkor is szól tovább, ha lezárod a képernyőt. Ha már megvan az alkalmazásunk, frissítsd. Utána nyisd meg, és jelentkezz be.", "{store} megnyitása", "Köszönjük! Az új iPhone-alkalmazás még nincs kész. Itt szólunk, amint elkészült."],
  bg: ["Какъв телефон имаш?", "Новото приложение на ISR ({phone}) е тук", "Mission Control е вграден, а радиото продължава да свири, когато заключиш екрана. Ако вече имаш приложението ни, обнови го. След това го отвори и влез в профила си.", "Отвори {store}", "Благодарим! Новото приложение за iPhone още не е готово. Ще ти съобщим тук веднага щом стане."],
  hr: ["Koji mobitel imaš?", "Nova ISR aplikacija ({phone}) je stigla", "Mission Control je ugrađen, a radio svira i dalje kad zaključaš zaslon. Ako već imaš našu aplikaciju, ažuriraj je. Zatim je otvori i prijavi se.", "Otvori {store}", "Hvala! Nova aplikacija za iPhone još nije gotova. Javit ćemo ti ovdje čim bude."],
  bs: ["Koji mobitel imaš?", "Nova ISR aplikacija ({phone}) je stigla", "Mission Control je ugrađen, a radio svira i dalje kad zaključaš ekran. Ako već imaš našu aplikaciju, ažuriraj je. Zatim je otvori i prijavi se.", "Otvori {store}", "Hvala! Nova aplikacija za iPhone još nije gotova. Javit ćemo ti ovdje čim bude."],
  sr: ["Koji telefon imaš?", "Nova ISR aplikacija ({phone}) je stigla", "Mission Control je ugrađen, a radio svira i dalje kad zaključaš ekran. Ako već imaš našu aplikaciju, ažuriraj je. Zatim je otvori i prijavi se.", "Otvori {store}", "Hvala! Nova aplikacija za iPhone još nije gotova. Javićemo ti ovde čim bude."],
  tr: ["Hangi telefonu kullanıyorsun?", "Yeni ISR uygulaması ({phone}) geldi", "Mission Control uygulamanın içinde ve ekranı kilitlediğinde radyo çalmaya devam ediyor. Uygulamamız sende zaten varsa lütfen güncelle. Sonra aç ve giriş yap.", "{store} uygulamasını aç", "Teşekkürler! Yeni iPhone uygulaması henüz hazır değil. Hazır olur olmaz sana buradan haber vereceğiz."],
  ja: ["お使いのスマートフォンはどちらですか？", "新しいISRアプリ（{phone}）が登場しました", "Mission Controlが組み込まれていて、画面をロックしてもラジオは流れ続けます。すでにアプリをお持ちの場合は更新してください。その後、アプリを開いてログインしてください。", "{store}を開く", "ありがとうございます！新しいiPhoneアプリはまだ準備中です。完成したらここでお知らせします。"],
  pl: ["Jaki masz telefon?", "Nowa aplikacja ISR ({phone}) już jest", "Mission Control jest wbudowane, a radio gra dalej, gdy zablokujesz ekran. Jeśli masz już naszą aplikację, zaktualizuj ją. Potem otwórz ją i zaloguj się.", "Otwórz {store}", "Dziękujemy! Nowa aplikacja na iPhone'a nie jest jeszcze gotowa. Damy ci tu znać, gdy tylko będzie."],
  ro: ["Ce telefon ai?", "Noua aplicație ISR ({phone}) este aici", "Mission Control este integrat, iar radioul continuă să cânte când blochezi ecranul. Dacă ai deja aplicația noastră, actualizeaz-o. Apoi deschide-o și conectează-te.", "Deschide {store}", "Mulțumim! Noua aplicație pentru iPhone nu este gata încă. Te anunțăm aici imediat ce este."],
  sk: ["Aký máš telefón?", "Nová aplikácia ISR ({phone}) je tu", "Mission Control je jej súčasťou a rádio hrá ďalej, aj keď zamkneš obrazovku. Ak už našu aplikáciu máš, aktualizuj ju. Potom ju otvor a prihlás sa.", "Otvoriť {store}", "Ďakujeme! Nová aplikácia pre iPhone ešte nie je hotová. Hneď ako bude, dáme ti tu vedieť."],
  sl: ["Kateri telefon imaš?", "Nova aplikacija ISR ({phone}) je tu", "Mission Control je vgrajen, radio pa igra naprej, ko zakleneš zaslon. Če našo aplikacijo že imaš, jo posodobi. Nato jo odpri in se prijavi.", "Odpri {store}", "Hvala! Nova aplikacija za iPhone še ni pripravljena. Tukaj ti sporočimo, takoj ko bo."],
  mk: ["Кој телефон го имаш?", "Новата ISR апликација ({phone}) е тука", "Mission Control е вграден, а радиото продолжува да свири кога ќе го заклучиш екранот. Ако веќе ја имаш нашата апликација, ажурирај ја. Потоа отвори ја и најави се.", "Отвори {store}", "Благодариме! Новата апликација за iPhone сè уште не е готова. Ќе ти јавиме тука штом биде."],
  sq: ["Çfarë telefoni ke?", "Aplikacioni i ri ISR ({phone}) është këtu", "Mission Control është i integruar dhe radioja vazhdon të luajë kur kyç ekranin. Nëse e ke tashmë aplikacionin tonë, përditësoje. Pastaj hape dhe hyr në llogari.", "Hap {store}", "Faleminderit! Aplikacioni i ri për iPhone nuk është ende gati. Do të të njoftojmë këtu sapo të jetë."],
  sv: ["Vilken telefon har du?", "Den nya ISR-appen ({phone}) är här", "Mission Control är inbyggt och radion fortsätter spela när du låser skärmen. Om du redan har vår app, uppdatera den. Öppna den sedan och logga in.", "Öppna {store}", "Tack! Den nya iPhone-appen är inte klar än. Vi meddelar dig här så snart den är det."],
  no: ["Hvilken telefon har du?", "Den nye ISR-appen ({phone}) er her", "Mission Control er innebygd, og radioen spiller videre når du låser skjermen. Har du allerede appen vår, så oppdater den. Åpne den deretter og logg inn.", "Åpne {store}", "Takk! Den nye iPhone-appen er ikke klar ennå. Vi sier fra her så snart den er det."],
  lt: ["Kokį telefoną turi?", "Naujoji ISR programėlė ({phone}) jau čia", "Mission Control yra integruotas, o radijas groja toliau, kai užrakini ekraną. Jei jau turi mūsų programėlę, atnaujink ją. Tada atidaryk ją ir prisijunk.", "Atidaryti {store}", "Ačiū! Naujoji iPhone programėlė dar neparengta. Pranešime tau čia, kai tik ji bus paruošta."],
  lv: ["Kāds telefons tev ir?", "Jaunā ISR lietotne ({phone}) ir klāt", "Mission Control ir iebūvēts, un radio turpina skanēt, kad bloķē ekrānu. Ja mūsu lietotne tev jau ir, atjaunini to. Pēc tam atver to un piesakies.", "Atvērt {store}", "Paldies! Jaunā iPhone lietotne vēl nav gatava. Paziņosim tev šeit, tiklīdz tā būs."],
  ru: ["Какой у тебя телефон?", "Новое приложение ISR ({phone}) уже здесь", "Mission Control встроен, а радио продолжает играть, когда ты блокируешь экран. Если у тебя уже есть наше приложение, обнови его. Затем открой его и войди.", "Открыть {store}", "Спасибо! Новое приложение для iPhone ещё не готово. Мы сообщим тебе здесь, как только оно появится."],
  uk: ["Який у тебе телефон?", "Новий застосунок ISR ({phone}) уже тут", "Mission Control вбудовано, а радіо грає далі, коли ти блокуєш екран. Якщо в тебе вже є наш застосунок, онови його. Потім відкрий його й увійди.", "Відкрити {store}", "Дякуємо! Новий застосунок для iPhone ще не готовий. Ми повідомимо тебе тут, щойно він з'явиться."],
  ca: ["Quin mòbil tens?", "La nova app d'ISR ({phone}) ja és aquí", "Mission Control hi està integrat i la ràdio continua sonant quan bloqueges la pantalla. Si ja tens la nostra app, actualitza-la. Després obre-la i inicia sessió.", "Obre {store}", "Gràcies! La nova app per a iPhone encara no està a punt. T'avisarem aquí tan bon punt ho estigui."],
  ar: ["ما نوع هاتفك؟", "تطبيق ISR الجديد ({phone}) متاح الآن", "يتضمن التطبيق Mission Control، ويستمر الراديو في العمل عند قفل الشاشة. إذا كان تطبيقنا لديك بالفعل، فيرجى تحديثه، ثم فتحه وتسجيل الدخول.", "فتح {store}", "شكرًا لك! تطبيق iPhone الجديد ليس جاهزًا بعد. سنخبرك هنا فور جاهزيته."],
  he: ["איזה טלפון יש לך?", "אפליקציית ISR החדשה ({phone}) כאן", "Mission Control מובנה באפליקציה, והרדיו ממשיך לנגן גם כשהמסך נעול. אם האפליקציה שלנו כבר מותקנת אצלך, יש לעדכן אותה, ואז לפתוח אותה ולהתחבר.", "פתיחת {store}", "תודה! האפליקציה החדשה ל-iPhone עדיין לא מוכנה. נעדכן אותך כאן ברגע שתהיה."],
  zh: ["你用的是哪种手机？", "全新 ISR 应用（{phone}）来了", "应用内置 Mission Control，锁屏后电台也会继续播放。如果你已经安装了我们的应用，请先更新，然后打开并登录。", "打开 {store}", "谢谢！新的 iPhone 应用还没有准备好。一旦上线，我们会在这里通知你。"],
  ko: ["어떤 휴대폰을 사용하시나요?", "새로운 ISR 앱({phone})이 나왔습니다", "Mission Control이 내장되어 있고, 화면을 잠가도 라디오가 계속 재생됩니다. 이미 앱이 있다면 업데이트해 주세요. 그런 다음 앱을 열고 로그인하세요.", "{store} 열기", "감사합니다! 새로운 iPhone 앱은 아직 준비 중입니다. 준비되는 대로 여기에서 알려 드리겠습니다."],
  hi: ["आपके पास कौन सा फ़ोन है?", "नया ISR ऐप ({phone}) आ गया है", "Mission Control इसी में शामिल है और स्क्रीन लॉक करने पर भी रेडियो चलता रहता है। अगर हमारा ऐप आपके पास पहले से है, तो कृपया उसे अपडेट करें। फिर उसे खोलें और लॉग इन करें।", "{store} खोलें", "धन्यवाद! नया iPhone ऐप अभी तैयार नहीं है। तैयार होते ही हम आपको यहीं बताएँगे।"],
  id: ["Ponsel apa yang kamu pakai?", "Aplikasi ISR baru ({phone}) sudah hadir", "Mission Control sudah ada di dalamnya, dan radio tetap menyala saat layar dikunci. Jika kamu sudah punya aplikasi kami, perbarui dulu. Lalu buka dan masuk.", "Buka {store}", "Terima kasih! Aplikasi iPhone yang baru belum siap. Kami akan memberitahumu di sini begitu siap."],
  vi: ["Bạn dùng điện thoại nào?", "Ứng dụng ISR mới ({phone}) đã có mặt", "Mission Control được tích hợp sẵn và radio vẫn phát khi bạn khóa màn hình. Nếu đã có ứng dụng của chúng tôi, bạn hãy cập nhật. Sau đó mở ứng dụng và đăng nhập.", "Mở {store}", "Cảm ơn bạn! Ứng dụng iPhone mới chưa sẵn sàng. Chúng tôi sẽ báo cho bạn tại đây ngay khi có."],
  th: ["คุณใช้โทรศัพท์แบบไหน", "แอป ISR ใหม่ ({phone}) มาแล้ว", "มี Mission Control ในตัว และวิทยุยังเล่นต่อเมื่อคุณล็อกหน้าจอ หากมีแอปของเราอยู่แล้ว โปรดอัปเดต จากนั้นเปิดแอปและเข้าสู่ระบบ", "เปิด {store}", "ขอบคุณ! แอปใหม่สำหรับ iPhone ยังไม่พร้อม เราจะแจ้งให้คุณทราบที่นี่ทันทีที่พร้อม"],
};

// another window (language note, …) is open: wait until it is closed
const free = () => new Promise(ok => {
  if (!document.querySelector(".cpop:not(.hidden)")) return ok();
  const o = new MutationObserver(() => { if (!document.querySelector(".cpop:not(.hidden)")) { o.disconnect(); ok(); } });
  o.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
});

// true: a window was shown (no other news window in this visit)
export async function askPhone({ me, acc, t, LANG }) {
  const T = TEXT[LANG] || TEXT.en, key = `isr-phone-${me.uid}-${acc.testReset || 0}`;
  const ref = fsM.doc(db, "residentPhone", me.uid);
  let had = null;
  if (acc.test) { try { had = JSON.parse(localStorage.getItem(key) || "null"); } catch (e) {} }
  else {
    const d = await fsM.getDoc(ref).catch(() => null);
    if (!d) return false; // can't read: don't nag
    had = d.exists() ? d.data() : null;
  }
  const save = x => {
    had = { ...(had || {}), ...x };
    if (acc.test) { try { localStorage.setItem(key, JSON.stringify(had)); } catch (e) {} return; }
    fsM.setDoc(ref, { ...x, slug: acc.slug || "", name: acc.name || "", t: fsM.serverTimestamp() }, { merge: true }).catch(e => console.warn("phone", e));
  };

  // in the new app: they have it, nothing to ask or to tell
  const APP = window.ISRApp?.native ? window.ISRApp.platform : "";
  if (APP) {
    if (STORE[APP] && !had?.app) save({ app: true, ...(had?.phone ? {} : { phone: APP }), ...(!had?.phone || had.phone === APP ? { told: true } : {}) });
    return false;
  }
  if (had?.phone && (had.told || !READY[had.phone])) return false;
  await free();

  const box = document.createElement("div");
  box.className = "cpop"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true");
  const card = html => { box.innerHTML = `<div class="card">${html}</div>`; box.querySelector("button, a")?.focus({ preventScroll: true }); };
  const here = phone => {
    const [label, store, url] = STORE[phone], put = s => esc(s.replace("{phone}", label).replace("{store}", store));
    card(`<h3 style="margin:0 0 10px">${put(T[1])} 📱</h3><p style="margin:0 0 14px">${put(T[2])}</p>
      <div class="actions" style="flex-wrap:wrap"><a class="btn" href="${url}" target="_blank" rel="noopener" data-close>${put(T[3])}</a>
      <button type="button" class="btn ghost" data-close>${esc(t("Got it"))}</button></div>`);
  };
  box.addEventListener("click", e => {
    const p = e.target.closest("[data-phone]")?.dataset.phone;
    if (p) {
      save({ phone: p, told: READY[p] });
      if (READY[p]) here(p);
      else card(`<p style="margin:0 0 14px">${esc(T[4])}</p><div class="actions"><button type="button" class="btn" data-close>${esc(t("Got it"))}</button></div>`);
    } else if (e.target.closest("[data-close]")) box.remove();
  });
  if (had?.phone) { save({ told: true }); here(had.phone); }
  else card(`<h3 style="margin:0 0 14px">${esc(T[0])}</h3><div class="actions" style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
    <button type="button" class="btn" data-phone="android">Android</button><button type="button" class="btn" data-phone="ios">iPhone</button></div>`);
  document.body.appendChild(box);
  box.querySelector("button, a")?.focus({ preventScroll: true });
  return true;
}
