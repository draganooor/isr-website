// "Which phone do you have?" (Dragan 27.12.2026): every resident answers once with one tap when Mission Control opens.
// The window can't be closed without an answer. Android: the new ISR app is on Google Play, with a button to it.
// iPhone: we remember it; once the new iPhone app is in the App Store set READY.ios = true, then everyone who answered
// iPhone sees the same "it's here" window once.
// residentPhone/{uid}: phone ("android" | "ios"), told (has seen "it's here"), app (has opened Mission Control in the new
// app), slug, name, t. Only ISR reads the list (admin/signups.js). In the new app itself nobody is asked.
// The test login keeps its answer in this browser only (until the next test reset).
import { db, fsM, esc } from "./fb.js";
import { t as g } from "../gift/i18n.js?v=3";

export const READY = { android: true, ios: true };
const STORE = {
  android: ["Android", "Google Play", "https://play.google.com/store/apps/details?id=com.icreo.ibizastardustradio1"],
  ios: ["iPhone", "App Store", "https://apps.apple.com/app/ibiza-stardust-radio/id6444895307"],
};

// [question, "it's here", what to do, button, iPhone: later], written by Claude in all languages of Mission Control
export const TEXT = {
  en: ["Which phone do you have?", "The new ISR app ({phone}) is here", "Mission Control is built in, and the radio keeps playing when you lock your screen. If you already have our app, please update it. Then open it and log in.", "Open {store}", "The new app is being finished right now. We'll let you know as soon as it's ready."],
  de: ["Welches Handy hast du?", "Die neue ISR-App ({phone}) ist da", "Mission Control ist eingebaut, und das Radio läuft weiter, wenn du den Bildschirm sperrst. Wenn du unsere App schon hast, aktualisiere sie bitte. Öffne sie dann und logge dich ein.", "{store} öffnen", "Die neue App wird gerade fertiggestellt. Wir sagen dir Bescheid, sobald sie fertig ist."],
  es: ["¿Qué móvil tienes?", "La nueva app de ISR ({phone}) ya está aquí", "Mission Control viene integrado y la radio sigue sonando cuando bloqueas la pantalla. Si ya tienes nuestra app, actualízala. Después ábrela e inicia sesión.", "Abrir {store}", "Estamos terminando la nueva app. Te avisaremos en cuanto esté lista."],
  it: ["Che telefono hai?", "La nuova app ISR ({phone}) è arrivata", "Mission Control è integrato e la radio continua a suonare quando blocchi lo schermo. Se hai già la nostra app, aggiornala. Poi aprila e accedi.", "Apri {store}", "Stiamo completando la nuova app. Ti avviseremo appena sarà pronta."],
  fr: ["Quel téléphone as-tu ?", "La nouvelle app ISR ({phone}) est arrivée", "Mission Control est intégré et la radio continue quand tu verrouilles l'écran. Si tu as déjà notre app, mets-la à jour. Ensuite, ouvre-la et connecte-toi.", "Ouvrir {store}", "Nous finalisons en ce moment la nouvelle app. Nous te préviendrons dès qu'elle sera prête."],
  pt: ["Que telemóvel tens?", "A nova app da ISR ({phone}) já chegou", "O Mission Control está integrado e a rádio continua a tocar quando bloqueias o ecrã. Se já tens a nossa app, atualiza-a. Depois abre-a e inicia sessão.", "Abrir {store}", "Estamos a terminar a nova app. Avisamos-te assim que estiver pronta."],
  nl: ["Welke telefoon heb je?", "De nieuwe ISR-app ({phone}) is er", "Mission Control zit erin en de radio speelt door als je je scherm vergrendelt. Heb je onze app al, werk hem dan bij. Open hem daarna en log in.", "{store} openen", "De nieuwe app wordt op dit moment afgerond. We laten het je weten zodra hij klaar is."],
  da: ["Hvilken telefon har du?", "Den nye ISR-app ({phone}) er her", "Mission Control er indbygget, og radioen spiller videre, når du låser skærmen. Har du allerede vores app, så opdater den. Åbn den derefter, og log ind.", "Åbn {store}", "Den nye app er ved at blive gjort færdig. Vi giver dig besked, så snart den er klar."],
  cs: ["Jaký máš telefon?", "Nová aplikace ISR ({phone}) je tady", "Mission Control je její součástí a rádio hraje dál, i když zamkneš obrazovku. Pokud už naši aplikaci máš, aktualizuj ji. Pak ji otevři a přihlas se.", "Otevřít {store}", "Novou aplikaci právě dokončujeme. Dáme ti vědět, jakmile bude hotová."],
  el: ["Τι κινητό έχεις;", "Η νέα εφαρμογή ISR ({phone}) είναι εδώ", "Το Mission Control είναι ενσωματωμένο και το ραδιόφωνο συνεχίζει να παίζει όταν κλειδώνεις την οθόνη. Αν έχεις ήδη την εφαρμογή μας, ενημέρωσέ την. Μετά άνοιξέ την και συνδέσου.", "Άνοιγμα {store}", "Η νέα εφαρμογή ολοκληρώνεται αυτή τη στιγμή. Θα σε ενημερώσουμε μόλις είναι έτοιμη."],
  et: ["Milline telefon sul on?", "Uus ISR-i äpp ({phone}) on kohal", "Mission Control on sisse ehitatud ja raadio mängib edasi ka siis, kui ekraani lukustad. Kui meie äpp on sul juba olemas, uuenda seda. Seejärel ava see ja logi sisse.", "Ava {store}", "Uus äpp on just valmimas. Anname sulle teada kohe, kui see valmis on."],
  fi: ["Mikä puhelin sinulla on?", "Uusi ISR-sovellus ({phone}) on täällä", "Mission Control on mukana, ja radio soi edelleen, kun lukitset näytön. Jos sinulla on jo sovelluksemme, päivitä se. Avaa se sitten ja kirjaudu sisään.", "Avaa {store}", "Uutta sovellusta viimeistellään parhaillaan. Ilmoitamme sinulle heti, kun se on valmis."],
  hu: ["Milyen telefonod van?", "Itt az új ISR-alkalmazás ({phone})", "A Mission Control be van építve, és a rádió akkor is szól tovább, ha lezárod a képernyőt. Ha már megvan az alkalmazásunk, frissítsd. Utána nyisd meg, és jelentkezz be.", "{store} megnyitása", "Az új alkalmazást éppen most fejezzük be. Szólunk, amint elkészült."],
  bg: ["Какъв телефон имаш?", "Новото приложение на ISR ({phone}) е тук", "Mission Control е вграден, а радиото продължава да свири, когато заключиш екрана. Ако вече имаш приложението ни, обнови го. След това го отвори и влез в профила си.", "Отвори {store}", "В момента довършваме новото приложение. Ще ти съобщим веднага щом е готово."],
  hr: ["Koji mobitel imaš?", "Nova ISR aplikacija ({phone}) je stigla", "Mission Control je ugrađen, a radio svira i dalje kad zaključaš zaslon. Ako već imaš našu aplikaciju, ažuriraj je. Zatim je otvori i prijavi se.", "Otvori {store}", "Nova aplikacija se upravo dovršava. Javit ćemo ti čim bude gotova."],
  bs: ["Koji mobitel imaš?", "Nova ISR aplikacija ({phone}) je stigla", "Mission Control je ugrađen, a radio svira i dalje kad zaključaš ekran. Ako već imaš našu aplikaciju, ažuriraj je. Zatim je otvori i prijavi se.", "Otvori {store}", "Nova aplikacija se upravo dovršava. Javit ćemo ti čim bude gotova."],
  sr: ["Koji telefon imaš?", "Nova ISR aplikacija ({phone}) je stigla", "Mission Control je ugrađen, a radio svira i dalje kad zaključaš ekran. Ako već imaš našu aplikaciju, ažuriraj je. Zatim je otvori i prijavi se.", "Otvori {store}", "Nova aplikacija se upravo završava. Javićemo ti čim bude gotova."],
  tr: ["Hangi telefonu kullanıyorsun?", "Yeni ISR uygulaması ({phone}) geldi", "Mission Control uygulamanın içinde ve ekranı kilitlediğinde radyo çalmaya devam ediyor. Uygulamamız sende zaten varsa lütfen güncelle. Sonra aç ve giriş yap.", "{store} uygulamasını aç", "Yeni uygulama şu anda tamamlanıyor. Hazır olur olmaz sana haber vereceğiz."],
  ja: ["お使いのスマートフォンはどちらですか？", "新しいISRアプリ（{phone}）が登場しました", "Mission Controlが組み込まれていて、画面をロックしてもラジオは流れ続けます。すでにアプリをお持ちの場合は更新してください。その後、アプリを開いてログインしてください。", "{store}を開く", "新しいアプリは現在仕上げの段階です。完成したらお知らせします。"],
  pl: ["Jaki masz telefon?", "Nowa aplikacja ISR ({phone}) już jest", "Mission Control jest wbudowane, a radio gra dalej, gdy zablokujesz ekran. Jeśli masz już naszą aplikację, zaktualizuj ją. Potem otwórz ją i zaloguj się.", "Otwórz {store}", "Właśnie kończymy nową aplikację. Damy ci znać, gdy tylko będzie gotowa."],
  ro: ["Ce telefon ai?", "Noua aplicație ISR ({phone}) este aici", "Mission Control este integrat, iar radioul continuă să cânte când blochezi ecranul. Dacă ai deja aplicația noastră, actualizeaz-o. Apoi deschide-o și conectează-te.", "Deschide {store}", "Noua aplicație este în curs de finalizare. Te anunțăm imediat ce este gata."],
  sk: ["Aký máš telefón?", "Nová aplikácia ISR ({phone}) je tu", "Mission Control je jej súčasťou a rádio hrá ďalej, aj keď zamkneš obrazovku. Ak už našu aplikáciu máš, aktualizuj ju. Potom ju otvor a prihlás sa.", "Otvoriť {store}", "Novú aplikáciu práve dokončujeme. Dáme ti vedieť hneď, ako bude hotová."],
  sl: ["Kateri telefon imaš?", "Nova aplikacija ISR ({phone}) je tu", "Mission Control je vgrajen, radio pa igra naprej, ko zakleneš zaslon. Če našo aplikacijo že imaš, jo posodobi. Nato jo odpri in se prijavi.", "Odpri {store}", "Novo aplikacijo ravno dokončujemo. Sporočimo ti, takoj ko bo pripravljena."],
  mk: ["Кој телефон го имаш?", "Новата ISR апликација ({phone}) е тука", "Mission Control е вграден, а радиото продолжува да свири кога ќе го заклучиш екранот. Ако веќе ја имаш нашата апликација, ажурирај ја. Потоа отвори ја и најави се.", "Отвори {store}", "Новата апликација токму сега се довршува. Ќе ти јавиме штом биде готова."],
  sq: ["Çfarë telefoni ke?", "Aplikacioni i ri ISR ({phone}) është këtu", "Mission Control është i integruar dhe radioja vazhdon të luajë kur kyç ekranin. Nëse e ke tashmë aplikacionin tonë, përditësoje. Pastaj hape dhe hyr në llogari.", "Hap {store}", "Aplikacioni i ri po përfundohet tani. Do të të njoftojmë sapo të jetë gati."],
  sv: ["Vilken telefon har du?", "Den nya ISR-appen ({phone}) är här", "Mission Control är inbyggt och radion fortsätter spela när du låser skärmen. Om du redan har vår app, uppdatera den. Öppna den sedan och logga in.", "Öppna {store}", "Den nya appen håller på att färdigställas. Vi meddelar dig så snart den är klar."],
  no: ["Hvilken telefon har du?", "Den nye ISR-appen ({phone}) er her", "Mission Control er innebygd, og radioen spiller videre når du låser skjermen. Har du allerede appen vår, så oppdater den. Åpne den deretter og logg inn.", "Åpne {store}", "Den nye appen er i ferd med å bli ferdigstilt. Vi sier fra så snart den er klar."],
  lt: ["Kokį telefoną turi?", "Naujoji ISR programėlė ({phone}) jau čia", "Mission Control yra integruotas, o radijas groja toliau, kai užrakini ekraną. Jei jau turi mūsų programėlę, atnaujink ją. Tada atidaryk ją ir prisijunk.", "Atidaryti {store}", "Naujoji programėlė šiuo metu baigiama kurti. Pranešime tau, kai tik ji bus paruošta."],
  lv: ["Kāds telefons tev ir?", "Jaunā ISR lietotne ({phone}) ir klāt", "Mission Control ir iebūvēts, un radio turpina skanēt, kad bloķē ekrānu. Ja mūsu lietotne tev jau ir, atjaunini to. Pēc tam atver to un piesakies.", "Atvērt {store}", "Jaunā lietotne šobrīd tiek pabeigta. Paziņosim tev, tiklīdz tā būs gatava."],
  ru: ["Какой у тебя телефон?", "Новое приложение ISR ({phone}) уже здесь", "Mission Control встроен, а радио продолжает играть, когда ты блокируешь экран. Если у тебя уже есть наше приложение, обнови его. Затем открой его и войди.", "Открыть {store}", "Мы как раз завершаем работу над новым приложением. Мы сообщим тебе, как только оно будет готово."],
  uk: ["Який у тебе телефон?", "Новий застосунок ISR ({phone}) уже тут", "Mission Control вбудовано, а радіо грає далі, коли ти блокуєш екран. Якщо в тебе вже є наш застосунок, онови його. Потім відкрий його й увійди.", "Відкрити {store}", "Ми саме завершуємо роботу над новим застосунком. Ми повідомимо тебе, щойно він буде готовий."],
  ca: ["Quin mòbil tens?", "La nova app d'ISR ({phone}) ja és aquí", "Mission Control hi està integrat i la ràdio continua sonant quan bloqueges la pantalla. Si ja tens la nostra app, actualitza-la. Després obre-la i inicia sessió.", "Obre {store}", "Estem acabant la nova app. T'avisarem tan bon punt estigui a punt."],
  ar: ["ما نوع هاتفك؟", "تطبيق ISR الجديد ({phone}) متاح الآن", "يتضمن التطبيق Mission Control، ويستمر الراديو في العمل عند قفل الشاشة. إذا كان تطبيقنا لديك بالفعل، فيرجى تحديثه، ثم فتحه وتسجيل الدخول.", "فتح {store}", "نضع الآن اللمسات الأخيرة على التطبيق الجديد. سنخبرك فور جاهزيته."],
  he: ["איזה טלפון יש לך?", "אפליקציית ISR החדשה ({phone}) כאן", "Mission Control מובנה באפליקציה, והרדיו ממשיך לנגן גם כשהמסך נעול. אם האפליקציה שלנו כבר מותקנת אצלך, יש לעדכן אותה, ואז לפתוח אותה ולהתחבר.", "פתיחת {store}", "האפליקציה החדשה נמצאת ממש עכשיו בשלבי סיום. נעדכן אותך ברגע שתהיה מוכנה."],
  zh: ["你用的是哪种手机？", "全新 ISR 应用（{phone}）来了", "应用内置 Mission Control，锁屏后电台也会继续播放。如果你已经安装了我们的应用，请先更新，然后打开并登录。", "打开 {store}", "新应用正在收尾阶段。一旦完成，我们会通知你。"],
  ko: ["어떤 휴대폰을 사용하시나요?", "새로운 ISR 앱({phone})이 나왔습니다", "Mission Control이 내장되어 있고, 화면을 잠가도 라디오가 계속 재생됩니다. 이미 앱이 있다면 업데이트해 주세요. 그런 다음 앱을 열고 로그인하세요.", "{store} 열기", "새로운 앱을 마무리하고 있습니다. 준비되는 대로 알려 드리겠습니다."],
  hi: ["आपके पास कौन सा फ़ोन है?", "नया ISR ऐप ({phone}) आ गया है", "Mission Control इसी में शामिल है और स्क्रीन लॉक करने पर भी रेडियो चलता रहता है। अगर हमारा ऐप आपके पास पहले से है, तो कृपया उसे अपडेट करें। फिर उसे खोलें और लॉग इन करें।", "{store} खोलें", "नए ऐप को अभी अंतिम रूप दिया जा रहा है। तैयार होते ही हम आपको बताएँगे।"],
  id: ["Ponsel apa yang kamu pakai?", "Aplikasi ISR baru ({phone}) sudah hadir", "Mission Control sudah ada di dalamnya, dan radio tetap menyala saat layar dikunci. Jika kamu sudah punya aplikasi kami, perbarui dulu. Lalu buka dan masuk.", "Buka {store}", "Aplikasi baru sedang dalam tahap penyelesaian. Kami akan memberitahumu begitu siap."],
  vi: ["Bạn dùng điện thoại nào?", "Ứng dụng ISR mới ({phone}) đã có mặt", "Mission Control được tích hợp sẵn và radio vẫn phát khi bạn khóa màn hình. Nếu đã có ứng dụng của chúng tôi, bạn hãy cập nhật. Sau đó mở ứng dụng và đăng nhập.", "Mở {store}", "Ứng dụng mới đang được hoàn thiện. Chúng tôi sẽ báo cho bạn ngay khi hoàn tất."],
  th: ["คุณใช้โทรศัพท์แบบไหน", "แอป ISR ใหม่ ({phone}) มาแล้ว", "มี Mission Control ในตัว และวิทยุยังเล่นต่อเมื่อคุณล็อกหน้าจอ หากมีแอปของเราอยู่แล้ว โปรดอัปเดต จากนั้นเปิดแอปและเข้าสู่ระบบ", "เปิด {store}", "แอปใหม่กำลังอยู่ในขั้นตอนสุดท้าย เราจะแจ้งให้คุณทราบทันทีที่พร้อม"],
};

// what the iPhone app doesn't have (Dragan 31.12.2026): [in the browser, inside the iPhone app, the third item]. Apple forbids
// pointing to our website inside the app (guidelines 3.1.1(a), 3.1.3), so the second text must stay neutral.
export const HINT = {
  en: ["Not in the iPhone app, only in Mission Control on our website:", "Not available in the iPhone app:", "Buy push credits"],
  de: ["Nicht in der iPhone-App, nur in Mission Control auf unserer Website:", "In der iPhone-App nicht verfügbar:", "Push-Credits kaufen"],
  es: ["No está en la app para iPhone, solo en Mission Control en nuestra web:", "No disponible en la app para iPhone:", "Comprar créditos push"],
  it: ["Non nell'app per iPhone, solo in Mission Control sul nostro sito:", "Non disponibile nell'app per iPhone:", "Acquistare crediti push"],
  fr: ["Pas dans l'app iPhone, seulement dans Mission Control sur notre site :", "Non disponible dans l'app iPhone :", "Acheter des crédits push"],
  pt: ["Não está na app para iPhone, só no Mission Control no nosso site:", "Não disponível na app para iPhone:", "Comprar créditos push"],
  nl: ["Niet in de iPhone-app, alleen in Mission Control op onze website:", "Niet beschikbaar in de iPhone-app:", "Pushcredits kopen"],
  da: ["Ikke i iPhone-appen, kun i Mission Control på vores hjemmeside:", "Ikke tilgængeligt i iPhone-appen:", "Køb af push-credits"],
  cs: ["Není v aplikaci pro iPhone, jen v Mission Control na našem webu:", "V aplikaci pro iPhone není dostupné:", "Nákup push kreditů"],
  el: ["Όχι στην εφαρμογή για iPhone, μόνο στο Mission Control στον ιστότοπό μας:", "Μη διαθέσιμα στην εφαρμογή για iPhone:", "Αγορά push credits"],
  et: ["Pole iPhone'i äpis, ainult Mission Controlis meie veebilehel:", "Pole iPhone'i äpis saadaval:", "Push-krediidi ostmine"],
  fi: ["Ei iPhone-sovelluksessa, vain Mission Controlissa verkkosivuillamme:", "Ei käytettävissä iPhone-sovelluksessa:", "Push-krediittien ostaminen"],
  hu: ["Az iPhone-alkalmazásban nincs, csak a Mission Controlban a weboldalunkon:", "Az iPhone-alkalmazásban nem érhető el:", "Push-kredit vásárlása"],
  bg: ["Не в приложението за iPhone, а само в Mission Control на нашия сайт:", "Не е налично в приложението за iPhone:", "Купуване на push кредити"],
  hr: ["Nije u aplikaciji za iPhone, samo u Mission Controlu na našoj web stranici:", "Nije dostupno u aplikaciji za iPhone:", "Kupnja push kredita"],
  bs: ["Nije u aplikaciji za iPhone, samo u Mission Controlu na našoj web stranici:", "Nije dostupno u aplikaciji za iPhone:", "Kupovina push kredita"],
  sr: ["Nije u aplikaciji za iPhone, samo u Mission Controlu na našem sajtu:", "Nije dostupno u aplikaciji za iPhone:", "Kupovina push kredita"],
  tr: ["iPhone uygulamasında yok, yalnızca web sitemizdeki Mission Control'de:", "iPhone uygulamasında kullanılamıyor:", "Push kredisi satın alma"],
  ja: ["iPhoneアプリにはなく、ウェブサイトのMission Controlでのみ利用できます：", "iPhoneアプリではご利用いただけません：", "プッシュクレジットの購入"],
  pl: ["Nie w aplikacji na iPhone'a, tylko w Mission Control na naszej stronie:", "Niedostępne w aplikacji na iPhone'a:", "Zakup kredytów push"],
  ro: ["Nu în aplicația pentru iPhone, doar în Mission Control pe site-ul nostru:", "Indisponibil în aplicația pentru iPhone:", "Cumpărarea de credite push"],
  sk: ["Nie je v aplikácii pre iPhone, len v Mission Control na našom webe:", "V aplikácii pre iPhone nie je dostupné:", "Nákup push kreditov"],
  sl: ["Ni v aplikaciji za iPhone, samo v Mission Control na naši spletni strani:", "V aplikaciji za iPhone ni na voljo:", "Nakup push kreditov"],
  mk: ["Не во апликацијата за iPhone, само во Mission Control на нашата веб-страница:", "Не е достапно во апликацијата за iPhone:", "Купување push кредити"],
  sq: ["Jo në aplikacionin për iPhone, vetëm në Mission Control në faqen tonë:", "Nuk është i disponueshëm në aplikacionin për iPhone:", "Blerja e krediteve push"],
  sv: ["Inte i iPhone-appen, bara i Mission Control på vår webbplats:", "Finns inte i iPhone-appen:", "Köp av push-krediter"],
  no: ["Ikke i iPhone-appen, bare i Mission Control på nettsiden vår:", "Ikke tilgjengelig i iPhone-appen:", "Kjøp av push-kreditter"],
  lt: ["Ne „iPhone“ programėlėje, o tik „Mission Control“ mūsų svetainėje:", "„iPhone“ programėlėje nepasiekiama:", "„Push“ kreditų pirkimas"],
  lv: ["Nav iPhone lietotnē, tikai Mission Control mūsu vietnē:", "iPhone lietotnē nav pieejams:", "Push kredītu iegāde"],
  ru: ["Нет в приложении для iPhone, только в Mission Control на нашем сайте:", "Недоступно в приложении для iPhone:", "Покупка push-кредитов"],
  uk: ["Немає в застосунку для iPhone, лише в Mission Control на нашому сайті:", "Недоступно в застосунку для iPhone:", "Купівля push-кредитів"],
  ca: ["No és a l'app per a iPhone, només a Mission Control al nostre web:", "No disponible a l'app per a iPhone:", "Comprar crèdits push"],
  ar: ["غير متاح في تطبيق iPhone، بل فقط في Mission Control على موقعنا:", "غير متاح في تطبيق iPhone:", "شراء أرصدة الإشعارات"],
  he: ["לא באפליקציה לאייפון, רק ב-Mission Control באתר שלנו:", "לא זמין באפליקציה לאייפון:", "קניית קרדיטים להודעות פוש"],
  zh: ["iPhone 应用中没有，仅在我们网站的 Mission Control 中提供：", "iPhone 应用中不提供：", "购买推送点数"],
  ko: ["iPhone 앱에는 없고 웹사이트의 Mission Control에서만 이용할 수 있습니다:", "iPhone 앱에서 사용할 수 없음:", "푸시 크레딧 구매"],
  hi: ["iPhone ऐप में नहीं, केवल हमारी वेबसाइट पर Mission Control में:", "iPhone ऐप में उपलब्ध नहीं:", "पुश क्रेडिट खरीदना"],
  id: ["Tidak ada di aplikasi iPhone, hanya di Mission Control di situs web kami:", "Tidak tersedia di aplikasi iPhone:", "Membeli kredit push"],
  vi: ["Không có trong ứng dụng iPhone, chỉ có trong Mission Control trên trang web của chúng tôi:", "Không có trong ứng dụng iPhone:", "Mua tín dụng push"],
  th: ["ไม่มีในแอปสำหรับ iPhone มีเฉพาะใน Mission Control บนเว็บไซต์ของเรา:", "ไม่มีในแอปสำหรับ iPhone:", "ซื้อเครดิตพุช"],
};

// another window (language note, …) is open: wait until it is closed
const free = () => new Promise(ok => {
  if (!document.querySelector(".cpop:not(.hidden)")) return ok();
  const o = new MutationObserver(() => { if (!document.querySelector(".cpop:not(.hidden)")) { o.disconnect(); ok(); } });
  o.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
});

// true: a window was shown (no other news window in this visit)
export async function askPhone({ me, acc, t, LANG }) {
  const H = HINT[LANG] || HINT.en;
  const hint = lead => `<p class="small" style="margin:0 0 14px">${esc(lead)} ${[t("Your Show Archive"), g("Shop voucher"), H[2]].map(x => `<b>${esc(x)}</b>`).join(" · ")}</p>`;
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

  // in the new app: they have it, nothing to ask. iPhone: once on this phone, what the app doesn't have; "told" stays open there,
  // so that the browser still says once where to find it
  const APP = window.ISRApp?.native ? window.ISRApp.platform : "", seen = `isr-ios-hint-${me.uid}-${acc.testReset || 0}`;
  if (APP) {
    let first = false;
    if (APP === "ios") try { first = !localStorage.getItem(seen); } catch (e) {}
    if (STORE[APP] && !had?.app) save({ app: true, ...(had?.phone ? {} : { phone: APP }), ...(APP !== "ios" && (!had?.phone || had.phone === APP) ? { told: true } : {}) });
    if (!first) return false;
    if (had?.app && had.told && had.phone === "ios") save({ told: false }); // opened the app before this hint existed
  } else if (had?.phone && (had.told || !READY[had.phone])) return false;
  await free();

  const box = document.createElement("div");
  box.className = "cpop"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true");
  const card = html => { box.innerHTML = `<div class="card">${html}</div>`; box.querySelector("button, a")?.focus({ preventScroll: true }); };
  const here = phone => {
    const [label, store, url] = STORE[phone], put = s => esc(s.replace("{phone}", label).replace("{store}", store));
    card(`<h3 style="margin:0 0 10px">${put(T[1])} 📱</h3><p style="margin:0 0 14px">${put(T[2])}</p>${phone === "ios" ? hint(H[0]) : ""}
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
  if (APP) {
    try { localStorage.setItem(seen, "1"); } catch (e) {}
    card(`<h3 style="margin:0 0 10px">${esc(T[1].replace("{phone}", "iPhone"))} 📱</h3>${hint(H[1])}<div class="actions"><button type="button" class="btn" data-close>${esc(t("Got it"))}</button></div>`);
  } else if (had?.phone) { save({ told: true }); here(had.phone); }
  else card(`<h3 style="margin:0 0 14px">${esc(T[0])}</h3><div class="actions" style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
    <button type="button" class="btn" data-phone="android">Android</button><button type="button" class="btn" data-phone="ios">iPhone</button></div>`);
  document.body.appendChild(box);
  box.querySelector("button, a")?.focus({ preventScroll: true });
  return true;
}
