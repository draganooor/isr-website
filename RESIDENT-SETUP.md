# Resident-Bereich: Einrichtung

- Residents: `…/isr-website/resident/` (Link „Resident login“ unten auf der Website)
- Admin (Dragan): `…/isr-website/admin/`

Nutzt das Firebase-Projekt **isr-chat** (wie der Live-Chat). Einmalig in https://console.firebase.google.com:

1. **Blaze-Tarif** aktivieren (Kreditkarte), Budget-Warnung 5 €.
2. **Authentication → Anmeldemethode → E-Mail/Passwort** einschalten.
   **Authentication → Einstellungen → Autorisierte Domains**: `draganooor.github.io` und `beta.ibizastardustradio.com` hinzufügen.
3. **Firestore Database → Datenbank erstellen**, Standort `europe-west1`, Produktionsmodus.
   Tab **Regeln**: Inhalt von `firestore.rules` einfügen, **Veröffentlichen**.
4. **Storage → Jetzt starten**, Produktionsmodus. Tab **Regeln**: Inhalt von `storage.rules` einfügen, **Veröffentlichen**.
5. Admin-Seite öffnen, E-Mail + Passwort eintippen, **Admin-Konto anlegen**, Bestätigungs-Mail antippen.
6. **Firestore → Sammlung starten**: ID `admins`, Dokument-ID = deine E-Mail (klein geschrieben), Feld `name` = dein Name.

## Willkommensmail (eigenes Design)

Beim Einladen schreibt die Admin-Seite die Mail in die Firestore-Sammlung `mail`. Die Firebase-Erweiterung
**Trigger Email from Firestore** verschickt sie über ein E-Mail-Postfach (SMTP). Einmalig:

1. Firestore-Regeln aus `firestore.rules` neu einfügen und veröffentlichen.
2. **Extensions → Trigger Email from Firestore → Install**. Einstellungen:
   - SMTP connection URI: z. B. `smtps://ADRESSE@gmail.com@smtp.gmail.com:465`
   - SMTP password: App-Passwort des Postfachs
   - Email documents collection: `mail`
   - Default FROM address: `Ibiza Stardust Radio <ADRESSE>`
3. Ohne Erweiterung klappt die Einladung trotzdem: die Admin-Seite zeigt den Einladungslink zum Kopieren (z. B. für WhatsApp).

Der Link in der Mail funktioniert einmal und 30 Tage lang. Der Resident wählt damit sein Passwort und ist direkt drin.

## Ablauf

- **Resident einladen**: Admin → Residents → Name wählen, E-Mail eintragen → er bekommt einen Link zum Passwort-Setzen.
- **Shows**: Admin → Shows → Herunterladen → bei Radio King hochladen → „Programmiert ✓“. Die Datei wird danach gelöscht (spart Speicher).
- **Promo**: Admin → Promo → Bilder antippen zum Speichern, „Text kopieren“, auf Instagram posten, „Gepostet ✓“.
- **Profil-Änderungen**: keine Freigabe (Dragan 08.12.2026). Was ein Resident unter „Your page“ speichert, steht sofort auf der Website, auch bei neuen Residents ohne bisherige Seite.

Speicher: 5 GB sind im Blaze-Tarif gratis (bei US-Standort des Speichers), darüber ca. 2–3 Cent pro GB und Monat.

## „Follow“: Push-Nachrichten für Hörer

Auf jeder Resident-Seite und im „On air now“-Bereich gibt es einen Knopf **Follow**. Hörer erlauben Benachrichtigungen,
ohne Konto und ohne E-Mail. Sie bekommen:

- **Montag ab 12 Uhr** (Ibiza-Zeit) eine Nachricht mit den Shows der DJs, denen sie folgen, für den Rest der Woche.
  Weil Absagen nur bis Sonntag 24 Uhr gehen, wird nie eine Show angekündigt, die danach noch abgesagt wird.
- **Kurz vor bzw. bei Start** der Show: „Amy Alexander is live now“.

Die Uhrzeit steht in der Nachricht in der Zeitzone des Hörers. Auf dem iPhone geht das nur, wenn die Website zum
Home-Bildschirm hinzugefügt wurde (iOS 16.4 oder neuer); der Knopf erklärt das. Im Resident-Bereich sieht jeder Resident,
wie viele Hörer ihm folgen. Andere Uhrzeit für die Montags-Nachricht: GitHub → Settings → Variables → `ANNOUNCE_HOUR` (z. B. `18`).

Einmalig einrichten:

1. **Web-Push-Schlüssel**: https://console.firebase.google.com → Projekt **isr-chat** → Zahnrad → **Projekteinstellungen** →
   Tab **Cloud Messaging** → ganz unten **Web-Push-Zertifikate** → **Schlüsselpaar generieren**. Den langen Schlüssel
   in `chat-config.json` bei `"vapidKey"` eintragen (er ist öffentlich, das ist so vorgesehen). Solange er fehlt, ist der Knopf unsichtbar.
2. **Senden erlauben**: https://console.cloud.google.com/iam-admin/iam?project=isr-chat → beim Dienstkonto der Kalender-Synchronisierung
   (Endung `@isr-chat.iam.gserviceaccount.com`) auf den Stift → **Weitere Rolle hinzufügen** → **Firebase Cloud Messaging API Admin** → **Speichern**.
3. **Firestore → Regeln**: Inhalt von `firestore.rules` neu einfügen, **Veröffentlichen**.
4. Testen: auf der Website einem DJ folgen, dann GitHub → **Actions → Followers → Run workflow**, bei „Test“ den Slug des DJs
   eintragen (steht in der Adresse, z. B. `#dj-amy-alexander` → `amy-alexander`). Nach ein paar Sekunden kommt eine Test-Nachricht.

## Nächste Termine

Jede Resident-Seite und der „On air now“-Bereich zeigen die nächsten Shows des DJs (bis 6 Monate voraus), jeweils
„Planned“ (kann noch abgesagt werden) oder „Confirmed“ (nach der Deadline). Pro Show gibt es einen Knopf **Add to calendar**
mit Google Calendar, Apple Calendar und Outlook: Google und Outlook öffnen ihre eigene, schon ausgefüllte Termin-Seite,
Apple öffnet den Termin direkt im Kalender („Hinzufügen“).

Die Daten macht stündlich der Workflow **DJ calendars** aus dem Google-Kalender (`upcoming.json`, `cal/show/…`).
Er nutzt das Secret `GCP_SA_KEY`; es ist nichts weiter einzurichten. Sofort aktualisieren: Actions → DJ calendars → Run workflow.

## Gast-DJs (Seite /guest)

Gast-DJs reichen ihren Mix ohne Konto unter **…/guest** ein: Mix, Porträt, DJ-Name, Name des Mixes, Instagram, E-Mail, Genre, Land, DJ-Erfahrung und Caption.
Im Admin-Bereich, Tab **Gäste**, hörst du rein und tippst **Annehmen** (die Zusage-Mail mit dem Koalendar-Link geht sofort raus) oder **Ablehnen** (dann geht die Absage-Mail raus).
Bucht der Gast in Koalendar mit derselben E-Mail, trägt die Kalender-Synchronisierung den Sendetermin innerhalb von 5 Minuten ein.
Sobald du einen Gast annimmst, landet er innerhalb von etwa 5 Minuten im Sheet „3. Guest Submissions“ (Mix und Foto in den Gast-Ordnern im Drive). Abgelehnte Mixe kommen nicht ins Sheet. Spalte Q zeigt den Sendetermin, S den Status (Zugesagt, Gebucht, Programmiert). Voraussetzung: Admin → Google Drive ist verbunden.

Einmalig:
1. **Firestore → Regeln**: Inhalt von `firestore.rules` neu einfügen, **Veröffentlichen**.
2. **Storage → Regeln**: Inhalt von `storage.rules` neu einfügen, **Veröffentlichen**.
3. Admin → **Gäste** → **Zusage-Mail**: Koalendar-Link für Gäste (und optional den Spenden-Link) eintragen, Texte von Zusage- und Absage-Mail anpassen, **Speichern**.

## Tracks für die Daily Rotation

Residents reichen im Resident-Bereich, Tab **Your Tracks**, fertige Tracks ein: quadratisches Cover, Audiodatei (jedes Format) und Trackname.
Die Datei wird schon im Browser ins Radio-Format umgewandelt (MP3, 192 kbps konstant), mit Titel, DJ-Name und Cover in der Datei.

- Admin → **Tracks** → reinhören → **Annehmen** (Zusage-Mail geht sofort raus) oder **Ablehnen** (keine Mail, Track und Cover werden gelöscht).
- Angenommen: **Herunterladen**, bei Radio King in den Ordner **Music** hochladen (Mixe weiter in **Recordings**), dann **In Rotation ✓** tippen.
  Außerdem landet jeder angenommene Track in den Ordnern des alten „Releases“-Formulars im Drive, mit einer Zeile im Sheet „Releases“
  (Spalte I: Status, J: wie oft er lief). Daran kann sich ein automatischer Radio-King-Upload orientieren.
- Jedes Mal, wenn ein Track bei Radio King läuft, sieht der DJ im Tab **Your Tracks** unter dem Track Datum und Uhrzeit (Ibiza-Zeit).
  Es gehen dafür keine Mails raus. Die Calendar-Sync fragt einmal pro Minute Radio Kings öffentliche „Now playing“-Abfrage ab und
  vergleicht den Titel. Den Titel bei Radio King also nicht umbenennen.
- **Zugang sperren** bei einem Resident (oder sein Login wird gelöscht): Seine Tracks fliegen sofort aus der Liste, die Dateien werden gelöscht,
  und sie stehen unter **Bei Radio King löschen**, bis du sie dort gelöscht und **Gelöscht ✓** getippt hast.
- Den Text der Zusage-Mail änderst du unten im Tab **Tracks**.

Einmalig: nichts. Die Regeln werden beim Merge automatisch veröffentlicht.

## Show-Archiv (Zusatzangebot, Patreon-Aufpreis)

Residents, die auf Patreon ihre Stufe behalten und über „Custom amount“ mindestens 5 € mehr als den Stufenpreis zahlen, bekommen ihre vergangenen Shows als Mixcloud-Player auf ihrer Resident-Seite („Past shows“).

- **Patreon-Abgleich** (`scripts/sync_patreon.py`, jede Nacht): setzt `"archive": true` in `residents.json`, wenn der gezahlte Betrag mindestens `ARCHIVE_EXTRA_CENTS` (500) über dem Stufenpreis liegt. Zahlt jemand in einer anderen Währung als die meisten, steht er im verschlüsselten Bericht unter `archive_unclear`. Von Hand freischalten: `"alwaysArchive": true` beim Resident in `residents.json`; mit `"archiveLast": 3` nur seine letzten 3 Shows.
- **Upload** (`scripts/mixcloud_archive.py`, alle 5 Minuten im Calendar-Sync): Nur Shows von Residents mit Archiv. Jede als „Programmiert“ markierte Show wird 3 Stunden nach Sendebeginn aus Google Drive **unlisted** auf Mixcloud geladen (Mixcloud nur als Speicher wegen der Lizenzen; erscheint nicht auf ISRs Kanal), höchstens eine pro Durchlauf. Steht die Show schon öffentlich auf dem Kanal (vom DJ über das Upload-Formular gewünscht), wird sie nur verknüpft. Das Upload-Formular für den öffentlichen Kanal bleibt ein eigenes, kostenloses Angebot und wird nicht berührt.
- **Einrichtung, einmalig:** auf mixcloud.com/developers mit ISRs Mixcloud-Konto unter „Personal access tokens“ einen Token anlegen (Rechte „Read and write“, Ablauf „Never“) und als Repository-Secret `MIXCLOUD_TOKEN` speichern. Der Admin zeigt danach „Verbunden“.
- Die Liste für die Website steht in Firestore `public/archive` und enthält nur Residents mit Archiv.
