// Texts of the tab "Agency" (resident/agency.js, agency area, Dragan 01.01.2027). Only the test login sees the tab so far:
// German and Bosnian are here for ISR, every other language shows English. Before the opening (OPEN in scripts/agency.py) the
// other languages of Mission Control have to be added.
import { LANG, t as T } from "./i18n.js?v=94";

const TEXT = {
  "Agency": ["Agentur", "Agencija"],
  "Your agency page": ["Deine Agenturseite", "Tvoja agencijska stranica"],
  "One link for clubs and promoters: all your sets, your bio, a press kit with tech rider as a PDF and a booking request form. Requests come straight to your email, and ISR takes no commission.":
    ["Ein Link für Clubs und Veranstalter: alle deine Sets, deine Bio, ein Presskit mit TechRider als PDF und ein Formular für Buchungsanfragen. Anfragen kommen direkt per E-Mail zu dir, und ISR nimmt keine Provision.",
     "Jedan link za klubove i promotere: svi tvoji setovi, tvoja biografija, press kit s tehničkim riderom u PDF-u i formular za upite za booking. Upiti stižu direktno na tvoj e-mail, a ISR ne uzima proviziju."],
  "€17.80 a month or €178 a year (2 months free), plus 19% VAT. Your show archive is included.":
    ["17,80 € im Monat oder 178 € im Jahr (2 Monate gratis), zuzüglich 19 % MwSt. Dein Show-Archiv ist inklusive.", "17,80 € mjesečno ili 178 € godišnje (2 mjeseca gratis), plus 19 % PDV-a. Tvoja arhiva emisija je uključena."],
  "Test login: unlocked without payment. Residents don't see this tab yet.": ["Test-Login: ohne Zahlung freigeschaltet. Residents sehen diesen Reiter noch nicht.", "Test login: otključano bez plaćanja. Residenti još ne vide ovu karticu."],
  "Your agency page is booked ✓": ["Deine Agenturseite ist gebucht ✓", "Tvoja agencijska stranica je rezervisana ✓"],
  "You can manage or cancel the subscription in your PayPal account.": ["Du kannst das Abo in deinem PayPal-Konto verwalten oder kündigen.", "Pretplatom možeš upravljati ili je otkazati na svom PayPal računu."],
  "If you pay for the show archive every month, that subscription ends by itself after you book.": ["Zahlst du das Show-Archiv monatlich, endet dieses Abo nach der Buchung von selbst.", "Ako arhivu emisija plaćaš mjesečno, ta pretplata se nakon rezervacije sama završava."],
  "Monthly": ["Monatlich", "Mjesečno"], "Yearly (2 months free)": ["Jährlich (2 Monate gratis)", "Godišnje (2 mjeseca gratis)"],
  "Payment": ["Zahlung", "Plaćanje"], "Price": ["Preis", "Cijena"], "VAT {pct}%": ["{pct} % MwSt.", "PDV {pct} %"], "Total": ["Gesamt", "Ukupno"],
  "Thanks! We are checking your subscription with PayPal. Your page switches on within a few minutes.": ["Danke! Wir prüfen dein Abo bei PayPal. Deine Seite ist in wenigen Minuten online.", "Hvala! Provjeravamo tvoju pretplatu kod PayPala. Tvoja stranica će biti online za nekoliko minuta."],
  "Payment done, but we couldn't save it. Please write to residents@ibizastardustradio.com with this id: {id}": ["Bezahlt, aber wir konnten es nicht speichern. Bitte schreib an residents@ibizastardustradio.com mit dieser Nummer: {id}", "Plaćeno je, ali nismo mogli sačuvati. Piši na residents@ibizastardustradio.com i navedi ovaj broj: {id}"],
  "PayPal could not start. Please try again later.": ["PayPal konnte nicht starten. Bitte versuche es später noch einmal.", "PayPal se nije mogao pokrenuti. Pokušaj ponovo kasnije."],
  "Could not load right now. Please try again later.": ["Das konnte gerade nicht geladen werden. Bitte versuche es später noch einmal.", "Trenutno se ne može učitati. Pokušaj ponovo kasnije."],
  "Your link": ["Dein Link", "Tvoj link"], "Copy link": ["Link kopieren", "Kopiraj link"], "Copied ✓": ["Kopiert ✓", "Kopirano ✓"], "Open page": ["Seite öffnen", "Otvori stranicu"],
  "Your page goes online within about 10 minutes.": ["Deine Seite ist in etwa 10 Minuten online.", "Tvoja stranica će biti online za otprilike 10 minuta."],
  "Your page is online.": ["Deine Seite ist online.", "Tvoja stranica je online."],
  "Your bio, your links and your page photo come from \"Your Page\".": ["Deine Bio, deine Links und dein Seitenfoto kommen aus „Deine Seite“.", "Tvoja biografija, tvoji linkovi i fotografija stranice dolaze s \"Tvoje stranice\"."],
  "Tech rider": ["TechRider", "Tehnički rider"],
  "Write it in English if you can: promoters everywhere read it. Empty fields are left out.": ["Schreib ihn am besten auf Englisch, damit Veranstalter überall ihn lesen können. Leere Felder werden weggelassen.", "Piši na engleskom ako možeš, da ga promoteri svuda razumiju. Prazna polja se izostavljaju."],
  "Number of players": ["Anzahl der Player", "Broj playera"], "Players or turntables": ["Player oder Plattenspieler", "Playeri ili gramofoni"], "Mixer": ["Mixer", "Mikser"], "Booth monitors": ["Monitore am Pult", "Monitori u DJ boothu"],
  "USB, laptop or controller": ["USB, Laptop oder Controller", "USB, laptop ili kontroler"], "Microphone": ["Mikrofon", "Mikrofon"], "Booth": ["DJ-Pult", "DJ booth"], "Sound check": ["Soundcheck", "Tonska proba"],
  "Food and drinks": ["Essen und Getränke", "Hrana i piće"], "Travel and hotel": ["Anreise und Hotel", "Putovanje i hotel"], "Anything else": ["Sonstiges", "Ostalo"],
  "Photos": ["Fotos", "Fotografije"], "All photos go on your agency page and into the press kit: the ones from \"Your Page\" and up to {n} more you add here.":
    ["Alle Fotos kommen auf deine Agenturseite und ins Presskit: die aus „Deine Seite“ und bis zu {n} weitere, die du hier hinzufügst.", "Sve fotografije idu na tvoju agencijsku stranicu i u press kit: one s \"Tvoje stranice\" i još najviše {n} koje dodaš ovdje."],
  "From \"Your Page\"": ["Aus „Deine Seite“", "S \"Tvoje stranice\""], "You can add up to {n} photos here.": ["Du kannst hier bis zu {n} Fotos hinzufügen.", "Ovdje možeš dodati najviše {n} fotografija."],
  "More mixes and videos": ["Weitere Mixe und Videos", "Još miksova i videa"],
  "Paste links to your YouTube videos and to your mixes on Mixcloud and SoundCloud. Your ISR shows are on the page already.":
    ["Füge Links zu deinen YouTube-Videos und zu deinen Mixen auf Mixcloud und SoundCloud ein. Deine ISR-Shows sind schon auf der Seite.", "Ubaci linkove do svojih YouTube videa i miksova na Mixcloudu i SoundCloudu. Tvoje ISR emisije su već na stranici."],
  "Link": ["Link", "Link"], "Title (optional)": ["Titel (optional)", "Naslov (opcionalno)"], "Add link": ["Link hinzufügen", "Dodaj link"], "Link added ✓": ["Link hinzugefügt ✓", "Link dodan ✓"], "Link removed.": ["Link entfernt.", "Link uklonjen."],
  "This is not a link to a YouTube video or to a mix on Mixcloud or SoundCloud. Please open the video or mix and copy its link.":
    ["Das ist kein Link zu einem YouTube-Video oder zu einem Mix auf Mixcloud oder SoundCloud. Bitte öffne das Video oder den Mix und kopiere dort den Link.", "Ovo nije link do YouTube videa niti do miksa na Mixcloudu ili SoundCloudu. Otvori video ili miks i kopiraj njegov link."],
  "This link is on your page already.": ["Dieser Link ist schon auf deiner Seite.", "Ovaj link je već na tvojoj stranici."], "You can add up to {n} links.": ["Du kannst bis zu {n} Links hinzufügen.", "Možeš dodati najviše {n} linkova."],
  "You are still part of Stardust Agency": ["Du bist weiterhin bei der Stardust Agency", "I dalje si dio Stardust Agency"],
  "Your residency on Ibiza Stardust Radio has ended. Your agency page with your ISR shows stays online as long as your agency subscription runs. Booking slots, the chats and everything else are for residents.":
    ["Deine Residency bei Ibiza Stardust Radio ist beendet. Deine Agenturseite mit deinen ISR-Shows bleibt online, solange dein Agentur-Abo läuft. Slots buchen, die Chats und alles andere gibt es nur für Residents.", "Tvoja rezidentura na Ibiza Stardust Radiju je završena. Tvoja agencijska stranica s tvojim ISR emisijama ostaje online dok traje tvoja agencijska pretplata. Rezervacija termina, chatovi i sve ostalo su samo za residente."],
  "Cover": ["Titelbild", "Naslovna"], "Save": ["Speichern", "Sačuvaj"], "Saving…": ["Wird gespeichert…", "Čuvanje…"], "Saved ✓ Your page and press kit are up to date.": ["Gespeichert ✓ Seite und Presskit sind auf dem neuesten Stand.", "Sačuvano ✓ Stranica i press kit su ažurirani."],
  "That didn't work. Please try again later.": ["Das hat nicht geklappt. Bitte versuche es später noch einmal.", "Nije uspjelo. Pokušaj ponovo kasnije."],
};
const col = ["de", "bs"].indexOf(LANG);
export const A = (s, vars = {}) => ((TEXT[s] && TEXT[s][col]) || (TEXT[s] ? s : T(s))).replace(/\{(\w+)\}/g, (m, k) => k in vars ? vars[k] : m);
