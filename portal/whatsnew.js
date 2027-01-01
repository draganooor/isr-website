// "New in Mission Control" (Dragan 19.12.2026): a small window at login with the new features a resident hasn't seen yet.
// Each entry once per account (communityMembers/{uid}.news = ids already shown; test login: this browser only, until the
// next test reset). Never in the same visit as the big language note: that one always comes first.
// Entries are written and translated by Claude (all 40 languages, never machine-translated at runtime) and only go
// live (live: true) after Dragan's OK. With ?whatsnew=preview in the address, every entry shows, live or not, and nothing is marked as seen.
import { db, fsM, esc } from "./fb.js";

// tab: a button that opens this tab. shop: true = only once the ISR Shop takes orders (public/merchShop.open).
// newest first. { id: "2026-12-20-something", live: false, text: { en: "…", de: "…", …all 40… } }
export const NEWS = [
  // asked for by Dragan on 29.12.2026: everybody hears about the opening at their next login
  { id: "2026-12-29-shop-open", live: true, shop: true, tab: "merch", text: {
    en: "The ISR Shop is open! 🎉 Your personal merch with your DJ name: T-shirts, hoodies, caps, mugs and much more. You can order right away in the ISR Shop tab.",
    de: "Der ISR Shop ist online! 🎉 Dein persönlicher Merch mit deinem DJ-Namen: T-Shirts, Hoodies, Käppis, Tassen und vieles mehr. Ab sofort kannst du im Tab „ISR Shop“ bestellen.",
    es: "¡La ISR Shop ya está abierta! 🎉 Tu merch personal con tu nombre de DJ: camisetas, sudaderas, gorras, tazas y mucho más. Ya puedes pedir en la pestaña ISR Shop.",
    it: "L'ISR Shop è aperto! 🎉 Il tuo merch personale con il tuo nome da DJ: magliette, felpe, cappellini, tazze e molto altro. Puoi ordinare subito nella scheda ISR Shop.",
    fr: "L'ISR Shop est ouvert ! 🎉 Ton merch personnel avec ton nom de DJ : t-shirts, sweats, casquettes, mugs et bien plus. Tu peux commander dès maintenant dans l'onglet ISR Shop.",
    pt: "A ISR Shop está aberta! 🎉 O teu merch pessoal com o teu nome de DJ: T-shirts, hoodies, bonés, canecas e muito mais. Já podes encomendar no separador ISR Shop.",
    nl: "De ISR Shop is open! 🎉 Jouw persoonlijke merch met je dj-naam: T-shirts, hoodies, petten, mokken en nog veel meer. Je kunt meteen bestellen in het tabblad ISR Shop.",
    da: "ISR Shop er åben! 🎉 Dit personlige merch med dit DJ-navn: T-shirts, hættetrøjer, kasketter, krus og meget mere. Du kan bestille med det samme under fanen ISR Shop.",
    cs: "ISR Shop je otevřený! 🎉 Tvůj osobní merch s tvým DJ jménem: trička, mikiny, kšiltovky, hrnky a mnoho dalšího. Objednat můžeš hned na záložce ISR Shop.",
    el: "Το ISR Shop άνοιξε! 🎉 Το προσωπικό σου merch με το DJ όνομά σου: μπλουζάκια, φούτερ, καπέλα, κούπες και πολλά ακόμη. Μπορείς να παραγγείλεις τώρα στην καρτέλα ISR Shop.",
    et: "ISR Shop on avatud! 🎉 Sinu isiklikud tooted sinu DJ-nimega: T-särgid, pusad, mütsid, kruusid ja palju muud. Tellida saad kohe vahekaardil ISR Shop.",
    fi: "ISR Shop on auki! 🎉 Omat tuotteesi omalla DJ-nimelläsi: t-paidat, hupparit, lippikset, mukit ja paljon muuta. Voit tilata heti ISR Shop -välilehdellä.",
    hu: "Megnyílt az ISR Shop! 🎉 Személyes merch a DJ-neveddel: pólók, kapucnis pulóverek, sapkák, bögrék és még sok más. Az ISR Shop fülön már rendelhetsz is.",
    bg: "ISR Shop е отворен! 🎉 Твоят личен мърч с твоето DJ име: тениски, суитшърти, шапки, чаши и още много. Можеш да поръчаш веднага в раздела ISR Shop.",
    hr: "ISR Shop je otvoren! 🎉 Tvoj osobni merch s tvojim DJ imenom: majice, hoodice, kape, šalice i još mnogo toga. Možeš odmah naručiti u kartici ISR Shop.",
    bs: "ISR Shop je otvoren! 🎉 Tvoj lični merch s tvojim DJ imenom: majice, dukserice, kape, šolje i još mnogo toga. Možeš odmah naručiti u kartici ISR Shop.",
    sr: "ISR Shop je otvoren! 🎉 Tvoj lični merch sa tvojim DJ imenom: majice, duksevi, kape, šolje i još mnogo toga. Možeš odmah da poručiš u kartici ISR Shop.",
    tr: "ISR Shop açıldı! 🎉 DJ adınla kişisel ürünlerin: tişörtler, kapüşonlular, şapkalar, kupalar ve çok daha fazlası. ISR Shop sekmesinden hemen sipariş verebilirsin.",
    ja: "ISR Shopがオープンしました！🎉 あなたのDJ名が入ったオリジナルグッズ：Tシャツ、パーカー、キャップ、マグカップなど。ISR Shopタブから今すぐご注文いただけます。",
    pl: "ISR Shop jest otwarty! 🎉 Twój osobisty merch z Twoją nazwą DJ-ską: koszulki, bluzy, czapki, kubki i wiele więcej. Możesz zamawiać od razu w zakładce ISR Shop.",
    ro: "ISR Shop este deschis! 🎉 Merch-ul tău personal cu numele tău de DJ: tricouri, hanorace, șepci, căni și multe altele. Poți comanda imediat în fila ISR Shop.",
    sk: "ISR Shop je otvorený! 🎉 Tvoj osobný merch s tvojím DJ menom: tričká, mikiny, šiltovky, hrnčeky a mnoho ďalšieho. Objednať môžeš hneď na karte ISR Shop.",
    sl: "ISR Shop je odprt! 🎉 Tvoj osebni merch s tvojim DJ imenom: majice, puloverji, kape, skodelice in še veliko več. Naročiš lahko takoj v zavihku ISR Shop.",
    mk: "ISR Shop е отворен! 🎉 Твојот личен мерч со твоето DJ име: маици, дуксери, капи, шолји и уште многу. Можеш веднаш да нарачаш во картичката ISR Shop.",
    sq: "ISR Shop është hapur! 🎉 Produktet e tua personale me emrin tënd si DJ: bluza, hoodie, kapele, filxhanë dhe shumë më tepër. Mund të porosisësh menjëherë te skeda ISR Shop.",
    sv: "ISR Shop är öppen! 🎉 Din personliga merch med ditt DJ-namn: T-shirts, hoodies, kepsar, muggar och mycket mer. Du kan beställa direkt under fliken ISR Shop.",
    no: "ISR Shop er åpen! 🎉 Din personlige merch med DJ-navnet ditt: T-skjorter, hettegensere, capser, kopper og mye mer. Du kan bestille med en gang i fanen ISR Shop.",
    lt: "ISR Shop atidaryta! 🎉 Tavo asmeninės prekės su tavo DJ vardu: marškinėliai, džemperiai, kepurės, puodeliai ir dar daugiau. Užsisakyti gali iš karto skirtuke ISR Shop.",
    lv: "ISR Shop ir atvērts! 🎉 Tavas personīgās preces ar tavu DJ vārdu: T-krekli, džemperi, cepures, krūzes un daudz kas cits. Pasūtīt vari uzreiz cilnē ISR Shop.",
    ru: "ISR Shop открыт! 🎉 Твой личный мерч с твоим диджейским именем: футболки, худи, кепки, кружки и многое другое. Заказать можно прямо сейчас во вкладке ISR Shop.",
    uk: "ISR Shop відкрито! 🎉 Твій особистий мерч із твоїм діджейським іменем: футболки, худі, кепки, чашки та багато іншого. Замовити можна просто зараз у вкладці ISR Shop.",
    ca: "L'ISR Shop ja és oberta! 🎉 El teu merch personal amb el teu nom de DJ: samarretes, dessuadores, gorres, tasses i molt més. Ja pots fer la comanda a la pestanya ISR Shop.",
    ar: "تم افتتاح ISR Shop! 🎉 منتجاتك الشخصية باسمك كـ DJ: تيشيرتات وهوديز وقبعات وأكواب وغيرها الكثير. يمكنك الطلب الآن في تبويب ISR Shop.",
    he: "ה-ISR Shop נפתחה! 🎉 המוצרים האישיים שלך עם שם הדי-ג'יי שלך: חולצות, קפוצ'ונים, כובעים, ספלים ועוד הרבה. אפשר להזמין כבר עכשיו בלשונית ISR Shop.",
    zh: "ISR Shop 开业了！🎉 印有你的 DJ 名的专属周边：T恤、连帽衫、帽子、马克杯等等。现在就可以在 ISR Shop 标签页下单。",
    ko: "ISR Shop이 문을 열었습니다! 🎉 내 DJ 이름이 들어간 나만의 굿즈: 티셔츠, 후드티, 모자, 머그잔 등. ISR Shop 탭에서 바로 주문할 수 있습니다.",
    hi: "ISR Shop खुल गई है! 🎉 आपके DJ नाम वाला आपका अपना मर्चेंडाइज़: टी-शर्ट, हुडी, कैप, मग और बहुत कुछ। ISR Shop टैब में अभी ऑर्डर करें।",
    id: "ISR Shop sudah buka! 🎉 Merch pribadimu dengan nama DJ-mu: kaus, hoodie, topi, mug, dan banyak lagi. Kamu bisa langsung memesan di tab ISR Shop.",
    vi: "ISR Shop đã mở cửa! 🎉 Đồ riêng của bạn với tên DJ của bạn: áo thun, áo hoodie, mũ, cốc và nhiều thứ khác. Bạn có thể đặt hàng ngay trong thẻ ISR Shop.",
    th: "ISR Shop เปิดแล้ว! 🎉 สินค้าส่วนตัวที่มีชื่อดีเจของคุณ: เสื้อยืด ฮู้ดดี้ หมวก แก้วมัค และอีกมากมาย สั่งซื้อได้เลยที่แท็บ ISR Shop",
  } },
];

// opening offer of the shop (Dragan 01.01.2027, PROMO in scripts/merch_orders.py): as long as it runs, the shop's entry says so, also once to those who
// already saw the entry without it. Ends by itself
const OFFER = "2027-01-01-shop-offer";

export async function whatsNew({ me, acc, t, LANG, LOC, toTab }) {
  const preview = new URLSearchParams(location.search).get("whatsnew") === "preview";
  const key = `isr-whatsnew-${me.uid}-${acc.testReset || 0}`;
  const ref = fsM.doc(db, "communityMembers", me.uid);
  let seen = [];
  if (!preview) {
    if (acc.test) { try { seen = JSON.parse(localStorage.getItem(key) || "[]"); } catch (e) {} }
    else {
      seen = await fsM.getDoc(ref).then(d => (d.exists() && d.data().news) || [], () => null); // can't read: don't nag
      if (!seen) return false;
    }
  }
  let list = NEWS.filter(n => (preview || n.live) && (n.shop ? !seen.includes(OFFER) : !seen.includes(n.id))), offer = null;
  if (list.some(n => n.shop)) {
    const shop = await fsM.getDoc(fsM.doc(db, "public", "merchShop")).then(d => d.data(), () => null);
    if (shop?.promo && Date.now() < shop.promo.until) offer = shop.promo;
    if (!preview) list = list.filter(n => !n.shop || (shop?.open && (offer || !seen.includes(n.id))));
  }
  if (!list.length) return false;
  const tab = toTab && list.find(n => n.tab)?.tab;
  const L = LANG || "en";
  const box = document.createElement("div");
  box.className = "cpop"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true");
  box.innerHTML = `<div class="card"><h3 style="margin:0 0 10px">${esc(t("New in Mission Control"))} ✨</h3>
    ${list.map(n => `<p style="margin:0 0 12px;white-space:pre-line">${esc(n.text[L] || n.text.en)}</p>${n.shop && offer ? `<p style="margin:0 0 12px"><b>${esc(t("Opening offer: {pct}% off everything", { pct: offer.pct }))}</b><br>${esc(t("Until {date}, midnight Ibiza time.", { date: new Date(offer.until - 1000).toLocaleDateString(LOC, { timeZone: "Europe/Madrid", weekday: "long", day: "numeric", month: "long" }) }))}</p>` : ""}`).join("")}
    <div class="actions">${tab ? `<button type="button" class="btn" data-close data-go>${esc(t("Go to the shop"))}</button>` : ""}<button type="button" class="btn${tab ? " ghost" : ""}" data-close>${esc(t("Got it"))}</button></div></div>`;
  box.addEventListener("click", e => { if (e.target === box || e.target.closest("[data-close]")) box.remove(); if (e.target.closest("[data-go]")) toTab(tab); });
  document.body.appendChild(box);
  if (preview) return true;
  const ids = [...list.map(n => n.id), ...(offer && list.some(n => n.shop) ? [OFFER] : [])];
  if (acc.test) { try { localStorage.setItem(key, JSON.stringify(seen.concat(ids))); } catch (e) {} return true; }
  fsM.setDoc(ref, { slug: acc.slug, name: acc.name, news: fsM.arrayUnion(...ids), t: fsM.serverTimestamp() }, { merge: true }).catch(() => {});
  return true;
}
