// Notices to Resident DJs about their membership, in the gold resident look (sent from ISR's resident address
// through the "Trigger Email" extension, like the other resident mails). Used by scripts/send_declined_notice.py.
import { render } from "./guest-mail.js?v=6";
import { dates } from "./mail-text.js?v=3";

// missed: how many payments in a row failed (1 = "your last payment")
// slots: ["Tuesday, December 15, 11 PM", …] in Ibiza time; deadline: "Saturday, December 12"
export function declinedMail({ name, slots, deadline, site, missed = 1, lang = "en", other }) {
  const count = lang === "en" ? ["", "", "two", "three", "four"][missed] || missed : missed;
  return render(`A quick note about your Ibiza Stardust Radio residency`,
    `Hi {name},

Thank you for being a resident at Ibiza Stardust Radio, we really enjoy having your shows on air.

Patreon has let us know that ${missed > 1 ? "your last {count} payments" : "your last payment"} didn't go through. This is often just an expired card or a bank issue, so it's usually quick to fix.

You currently have these shows booked (Ibiza time):

{list}

Please check your payment details on Patreon by {deadline}. Once your membership is active again, your shows stay as they are. If it isn't active by then, we'll need to release these slots for other residents.

If you have any questions, just reply to this email.

Best regards,
Ibiza Stardust Radio`,
    site, {}, "Residency", "A quick heads-up", {
      theme: "gold", footer: "You got this email because you are a Resident DJ of Ibiza Stardust Radio.", lang, other,
      vars: { name, count, list: slots.map(s => `- ${dates(s, lang)}`).join("\n"), deadline: dates(deadline, lang) } });
}

// A guest who became a resident (Dragan 31.12.2026, scripts/guest_reminders.py): one extra slot instead of the guest slot.
// date: the cancelled guest slot ("Tuesday, 16 March 2027, 09:00 – 10:00"), empty if none was booked yet
export function extraSlotMail({ name, date = "", site, lang = "en", other }) {
  const head = "Your guest slot is now an extra Resident slot";
  return render(head, `Hi {name},

${date ? "you're a Resident DJ now, so we have cancelled your guest slot on {date} (Ibiza time). Instead, you get one extra Resident slot in your tier, on top of your regular slots."
    : "you're a Resident DJ now, so your guest booking link is no longer valid. Instead, you get one extra Resident slot in your tier, on top of your regular slots."}

Book it in Mission Control whenever it suits you. It stays yours as long as you are a Resident.

[book-button]

Best regards,
Ibiza Stardust Radio`,
    site, { book: [`${site}resident/`, "Book your slot", true] }, "Residency", head, {
      theme: "gold", footer: "You got this email because you are a Resident DJ of Ibiza Stardust Radio.", lang, other,
      vars: { name, date: dates(date, lang) } });
}

// Page hidden until the DJ uploads a good photo (Dragan 19.12.2026, list in photo-hidden.json). Sent once per DJ by
// scripts/photo_notice.py, in the DJ's Mission Control language (Dragan: "write to everyone in their language";
// translations written by hand). The page comes back by itself as soon as a good photo is in.
// [subject, headline, greeting ("{name}"), paragraph 1, paragraph 2, button]
const PHOTO = {
  en: ["Your ISR page needs a new photo", "A new photo, please", "Hi {name},",
    "the photo on your Ibiza Stardust Radio page doesn't meet our quality standard, so we've hidden your page for now.",
    "Please log in to Mission Control, open \"Your page\" and upload up to 5 photos: real portraits, sharp, with your face clearly visible and your whole head in the picture. Your page goes back online automatically as soon as a good photo is in, and we use your best photo for your show posters.",
    "Open Mission Control"],
  de: ["Deine ISR-Seite braucht ein neues Foto", "Bitte ein neues Foto", "Hi {name},",
    "das Foto auf deiner Seite bei Ibiza Stardust Radio entspricht nicht unserem Qualitätsanspruch, deshalb haben wir deine Seite vorerst ausgeblendet.",
    "Bitte logge dich in Mission Control ein, öffne „Your page“ und lade bis zu 5 Fotos hoch: echte Porträts, scharf, mit gut sichtbarem Gesicht und dem ganzen Kopf im Bild. Deine Seite ist automatisch wieder online, sobald ein gutes Foto drin ist, und dein bestes Foto nehmen wir für deine Show-Poster.",
    "Mission Control öffnen"],
  es: ["Tu página de ISR necesita una foto nueva", "Una foto nueva, por favor", "Hola {name}:",
    "la foto de tu página en Ibiza Stardust Radio no cumple nuestro estándar de calidad, así que hemos ocultado tu página por ahora.",
    "Entra en Mission Control, abre \"Your page\" y sube hasta 5 fotos: retratos de verdad, nítidos, con la cara bien visible y toda la cabeza en la imagen. Tu página vuelve a estar online automáticamente en cuanto haya una buena foto, y usaremos tu mejor foto para los pósters de tus shows.",
    "Abrir Mission Control"],
  it: ["La tua pagina ISR ha bisogno di una nuova foto", "Una nuova foto, per favore", "Ciao {name},",
    "la foto della tua pagina su Ibiza Stardust Radio non rispetta il nostro standard di qualità, quindi per ora abbiamo nascosto la tua pagina.",
    "Accedi a Mission Control, apri \"Your page\" e carica fino a 5 foto: veri ritratti, nitidi, con il volto ben visibile e tutta la testa nell'immagine. La tua pagina torna online automaticamente appena c'è una buona foto, e useremo la tua foto migliore per i poster dei tuoi show.",
    "Apri Mission Control"],
  fr: ["Ta page ISR a besoin d'une nouvelle photo", "Une nouvelle photo, s'il te plaît", "Salut {name},",
    "la photo de ta page sur Ibiza Stardust Radio ne correspond pas à notre niveau de qualité, nous avons donc masqué ta page pour le moment.",
    "Connecte-toi à Mission Control, ouvre « Your page » et ajoute jusqu'à 5 photos : de vrais portraits, nets, avec ton visage bien visible et toute la tête dans l'image. Ta page revient en ligne automatiquement dès qu'une bonne photo est là, et nous utilisons ta meilleure photo pour les posters de tes shows.",
    "Ouvrir Mission Control"],
  pt: ["A tua página da ISR precisa de uma foto nova", "Uma foto nova, por favor", "Olá {name},",
    "a foto da tua página na Ibiza Stardust Radio não cumpre o nosso padrão de qualidade, por isso escondemos a tua página por agora.",
    "Entra no Mission Control, abre \"Your page\" e carrega até 5 fotos: retratos verdadeiros, nítidos, com o rosto bem visível e a cabeça inteira na imagem. A tua página volta a ficar online automaticamente assim que houver uma boa foto, e usamos a tua melhor foto nos pósteres dos teus shows.",
    "Abrir o Mission Control"],
  nl: ["Je ISR-pagina heeft een nieuwe foto nodig", "Graag een nieuwe foto", "Hoi {name},",
    "de foto op je pagina bij Ibiza Stardust Radio voldoet niet aan onze kwaliteitsnorm, daarom hebben we je pagina voorlopig verborgen.",
    "Log in bij Mission Control, open \"Your page\" en upload tot 5 foto's: echte portretten, scherp, met je gezicht goed zichtbaar en je hele hoofd in beeld. Je pagina staat automatisch weer online zodra er een goede foto is, en je beste foto gebruiken we voor de posters van je shows.",
    "Mission Control openen"],
  da: ["Din ISR-side har brug for et nyt foto", "Et nyt foto, tak", "Hej {name},",
    "fotoet på din side hos Ibiza Stardust Radio lever ikke op til vores kvalitetskrav, så vi har skjult din side indtil videre.",
    "Log ind i Mission Control, åbn \"Your page\" og upload op til 5 fotos: rigtige portrætter, skarpe, hvor dit ansigt tydeligt kan ses og hele hovedet er med. Din side kommer automatisk online igen, så snart der er et godt foto, og vi bruger dit bedste foto til plakaterne for dine shows.",
    "Åbn Mission Control"],
  cs: ["Tvoje stránka na ISR potřebuje novou fotku", "Novou fotku, prosím", "Ahoj {name},",
    "fotka na tvé stránce na Ibiza Stardust Radio nesplňuje naše nároky na kvalitu, proto jsme tvou stránku zatím skryli.",
    "Přihlas se do Mission Control, otevři „Your page“ a nahraj až 5 fotek: skutečné portréty, ostré, s dobře viditelným obličejem a celou hlavou v záběru. Jakmile tam bude dobrá fotka, tvoje stránka bude automaticky znovu online a tvou nejlepší fotku použijeme na plakáty tvých show.",
    "Otevřít Mission Control"],
  el: ["Η σελίδα σου στο ISR χρειάζεται νέα φωτογραφία", "Μια νέα φωτογραφία, παρακαλώ", "Γεια σου {name},",
    "η φωτογραφία στη σελίδα σου στο Ibiza Stardust Radio δεν πληροί τα πρότυπα ποιότητάς μας, γι' αυτό κρύψαμε τη σελίδα σου προς το παρόν.",
    "Συνδέσου στο Mission Control, άνοιξε το \"Your page\" και ανέβασε έως 5 φωτογραφίες: αληθινά πορτρέτα, καθαρά, με το πρόσωπό σου να φαίνεται καλά και ολόκληρο το κεφάλι μέσα στην εικόνα. Η σελίδα σου επιστρέφει αυτόματα online μόλις υπάρξει μια καλή φωτογραφία, και θα χρησιμοποιούμε την καλύτερη φωτογραφία σου για τις αφίσες των εκπομπών σου.",
    "Άνοιξε το Mission Control"],
  et: ["Sinu ISR-i leht vajab uut fotot", "Palun uus foto", "Tere, {name}!",
    "Sinu Ibiza Stardust Radio lehe foto ei vasta meie kvaliteedinõuetele, seega peitsime su lehe praeguseks.",
    "Logi sisse Mission Controli, ava „Your page“ ja laadi üles kuni 5 fotot: päris portreed, teravad, nägu selgelt näha ja terve pea pildil. Su leht on automaatselt jälle nähtav, kui seal on hea foto, ja su parimat fotot kasutame sinu saadete plakatitel.",
    "Ava Mission Control"],
  fi: ["ISR-sivusi tarvitsee uuden kuvan", "Uusi kuva, kiitos", "Hei {name},",
    "Ibiza Stardust Radion sivusi kuva ei täytä laatuvaatimuksiamme, joten olemme piilottaneet sivusi toistaiseksi.",
    "Kirjaudu Mission Controliin, avaa \"Your page\" ja lataa enintään 5 kuvaa: oikeita muotokuvia, tarkkoja, kasvot selvästi näkyvissä ja koko pää kuvassa. Sivusi palaa automaattisesti näkyviin heti, kun hyvä kuva on ladattu, ja käytämme parasta kuvaasi showjesi julisteissa.",
    "Avaa Mission Control"],
  hu: ["Az ISR-oldaladhoz új fotó kell", "Új fotót kérünk", "Szia {name}!",
    "Az Ibiza Stardust Radio-oldaladon lévő fotó nem felel meg a minőségi elvárásainknak, ezért az oldaladat egyelőre elrejtettük.",
    "Lépj be a Mission Controlba, nyisd meg a „Your page” részt, és tölts fel legfeljebb 5 fotót: igazi portrékat, élesen, jól látható arccal és a teljes fejeddel a képen. Amint van egy jó fotó, az oldalad automatikusan újra elérhető lesz, és a legjobb fotódat használjuk a showjaid plakátjain.",
    "Mission Control megnyitása"],
  bg: ["Страницата ти в ISR има нужда от нова снимка", "Нова снимка, моля", "Здравей, {name},",
    "снимката на страницата ти в Ibiza Stardust Radio не отговаря на нашия стандарт за качество, затова засега скрихме страницата ти.",
    "Влез в Mission Control, отвори „Your page“ и качи до 5 снимки: истински портрети, ясни, с добре видимо лице и цялата глава в кадър. Страницата ти се връща онлайн автоматично веднага щом има добра снимка, а най-добрата ти снимка ще използваме за постерите на шоутата ти.",
    "Отвори Mission Control"],
  hr: ["Tvojoj ISR stranici treba nova fotografija", "Nova fotografija, molimo", "Bok {name},",
    "fotografija na tvojoj stranici na Ibiza Stardust Radiju ne zadovoljava naš standard kvalitete, pa smo tvoju stranicu zasad sakrili.",
    "Prijavi se u Mission Control, otvori „Your page“ i učitaj do 5 fotografija: prave portrete, oštre, s jasno vidljivim licem i cijelom glavom na slici. Tvoja stranica automatski se vraća online čim se pojavi dobra fotografija, a tvoju najbolju fotografiju koristimo za postere tvojih showova.",
    "Otvori Mission Control"],
  bs: ["Tvojoj ISR stranici treba nova fotografija", "Nova fotografija, molimo", "Zdravo {name},",
    "fotografija na tvojoj stranici na Ibiza Stardust Radiju ne ispunjava naš standard kvalitete, pa smo tvoju stranicu zasad sakrili.",
    "Prijavi se u Mission Control, otvori „Your page“ i učitaj do 5 fotografija: prave portrete, oštre, s jasno vidljivim licem i cijelom glavom na slici. Tvoja stranica se automatski vraća online čim bude dobra fotografija, a tvoju najbolju fotografiju koristimo za postere tvojih showova.",
    "Otvori Mission Control"],
  sr: ["Tvojoj ISR stranici treba nova fotografija", "Nova fotografija, molimo", "Zdravo {name},",
    "fotografija na tvojoj stranici na Ibiza Stardust Radiju ne ispunjava naš standard kvaliteta, pa smo tvoju stranicu zasad sakrili.",
    "Prijavi se u Mission Control, otvori „Your page“ i otpremi do 5 fotografija: prave portrete, oštre, sa jasno vidljivim licem i celom glavom na slici. Tvoja stranica se automatski vraća online čim bude dobra fotografija, a tvoju najbolju fotografiju koristimo za postere tvojih šouova.",
    "Otvori Mission Control"],
  tr: ["ISR sayfan için yeni bir fotoğraf gerekiyor", "Yeni bir fotoğraf lütfen", "Merhaba {name},",
    "Ibiza Stardust Radio sayfandaki fotoğraf kalite standardımızı karşılamıyor, bu yüzden sayfanı şimdilik gizledik.",
    "Lütfen Mission Control'e giriş yap, \"Your page\" bölümünü aç ve en fazla 5 fotoğraf yükle: gerçek portreler, net, yüzünün açıkça göründüğü ve başının tamamının karede olduğu fotoğraflar. İyi bir fotoğraf yüklediğin anda sayfan otomatik olarak yeniden yayında olur ve en iyi fotoğrafını şov posterlerinde kullanırız.",
    "Mission Control'ü aç"],
  ja: ["ISRのページに新しい写真が必要です", "新しい写真をお願いします", "{name}さん",
    "Ibiza Stardust Radioのあなたのページの写真が当方の品質基準を満たしていないため、ページを一時的に非表示にしました。",
    "Mission Controlにログインし、「Your page」を開いて、写真を最大5枚までアップロードしてください：顔がはっきり写り、頭全体が入った、ピントの合った本物のポートレートでお願いします。良い写真が登録されると、ページは自動的に再公開されます。また、一番良い写真をあなたのショーのポスターに使います。",
    "Mission Controlを開く"],
};
// extra sentence when ISR names the reason (photo_notice.py REASONS), e.g. Newman 19.12.2026: "too much close-up"
const WHY = { closeup: {
  en: "Your current photo is too close up: please choose one that shows more of you, with your whole head and some space around it.",
  de: "Dein aktuelles Foto ist zu nah aufgenommen: Bitte nimm eins, das mehr von dir zeigt, mit dem ganzen Kopf und etwas Platz drumherum.",
  es: "Tu foto actual está demasiado cerca: elige una que muestre más de ti, con toda la cabeza y algo de espacio alrededor.",
  it: "La tua foto attuale è troppo ravvicinata: scegline una che mostri di più, con tutta la testa e un po' di spazio intorno.",
  fr: "Ta photo actuelle est trop serrée : choisis-en une qui te montre davantage, avec toute la tête et un peu d'espace autour.",
  pt: "A tua foto atual está demasiado próxima: escolhe uma que mostre mais de ti, com a cabeça inteira e algum espaço à volta.",
  nl: "Je huidige foto is te close: kies er een die meer van je laat zien, met je hele hoofd en wat ruimte eromheen.",
  da: "Dit nuværende foto er taget for tæt på: vælg et, der viser mere af dig, med hele hovedet og lidt plads omkring.",
  cs: "Tvoje současná fotka je moc zblízka: vyber takovou, na které je z tebe vidět víc, s celou hlavou a trochou místa kolem.",
  el: "Η τωρινή σου φωτογραφία είναι πολύ κοντινή: διάλεξε μία που δείχνει περισσότερο από εσένα, με ολόκληρο το κεφάλι και λίγο χώρο γύρω του.",
  et: "Sinu praegune foto on liiga lähedalt: vali selline, kus sind on rohkem näha, terve pea ja natuke ruumi ümber.",
  fi: "Nykyinen kuvasi on otettu liian läheltä: valitse kuva, jossa sinusta näkyy enemmän, koko pää ja vähän tilaa ympärillä.",
  hu: "A mostani fotód túl közeli: válassz olyat, amelyen több látszik belőled, a teljes fejeddel és egy kis hellyel körülötte.",
  bg: "Сегашната ти снимка е твърде отблизо: избери такава, на която се вижда повече от теб, с цялата глава и малко място около нея.",
  hr: "Tvoja trenutna fotografija je previše izbliza: odaberi onu na kojoj se vidi više tebe, s cijelom glavom i malo prostora oko nje.",
  bs: "Tvoja trenutna fotografija je previše izbliza: odaberi onu na kojoj se vidi više tebe, s cijelom glavom i malo prostora oko nje.",
  sr: "Tvoja trenutna fotografija je previše izbliza: izaberi onu na kojoj se vidi više tebe, sa celom glavom i malo prostora oko nje.",
  tr: "Şu anki fotoğrafın çok yakından çekilmiş: seni daha fazla gösteren, başının tamamı ve etrafında biraz boşluk olan bir fotoğraf seç.",
  ja: "現在の写真は近すぎます：頭全体とその周りに少し余白があり、あなたがもっと写っている写真を選んでください。" } };
export const PHOTO_LANGS = Object.keys(PHOTO);
export function photoMail({ name, site, lang = "en", why = "" }) {
  const [subject, headline, hi, p1, p2, btn] = PHOTO[lang] || PHOTO.en;
  const extra = WHY[why] ? " " + (WHY[why][lang] || WHY[why].en) : "";
  return render(subject, `${hi.replace("{name}", name)}

${p1}${extra}

${p2}

[mc-button]

Ibiza Stardust Radio`,
    site, { mc: [site + "resident/", btn, true] }, "Residency", headline, {
      theme: "gold", footer: "You got this email because you are a Resident DJ of Ibiza Stardust Radio." });
}
