# Guest-Recap, Resident-Postfach und „Nachricht an den DJ“

## Was es gibt

- **Guest-Recap** (`…/recap/?set=…`): öffentliche Seite ohne Login mit allen Reaktionen auf ein Guest-Set
  (Website-Chat und Instagram), Story-Grafik zum Herunterladen, „Was ISR für dich getan hat“ und darunter
  „Was du als Resident bekämst“ mit dem Knopf **Become a resident**. Die Seite bleibt 30 Tage nach dem Set offen.
- **Recap-Mail**: Der Guest bekommt eine Mail im ISR-Design mit seinen Zahlen und dem Link.
- **Admin → Guests**: E-Mails der kommenden Guests eintragen, Recap-Links kopieren (für WhatsApp),
  Recap-Mail von Hand senden, Anfragen „Resident werden“ ansehen und direkt als Resident einladen.
- **Resident-Bereich → Inbox**: Trophy-Leiste mit Zahlen und Auszeichnungen, Nachrichten von der eigenen
  DJ-Seite, alle Sets mit allen Reaktionen (für immer), Story-Grafik pro Set, Tages-Mail an/aus.
- **„Write to …“** auf jeder Resident-Seite der Website: Hörer schreiben dem DJ, die Nachricht landet in seiner Inbox.

## Einmalig einrichten

1. **Firestore-Regeln**: Inhalt von `firestore.rules` in der Firebase-Konsole unter
   **Firestore Database → Regeln** einfügen und **Veröffentlichen**. Ohne diesen Schritt funktionieren die
   Anfragen, die „Write to …“-Nachrichten und der Guest-Tab im Admin nicht.
2. Fertig für den Handbetrieb: Im Admin unter **Guests** kannst du Recap-Mails selbst senden.

### Automatischer Versand (empfohlen)

Damit Guests ihren Recap etwa 30–60 Minuten nach Set-Ende von selbst bekommen und Residents die Tages-Mail:

1. Firebase-Konsole → Zahnrad → **Projekteinstellungen → Dienstkonten** → **Neuen privaten Schlüssel generieren**.
   Es wird eine JSON-Datei heruntergeladen. Sie ist geheim, nicht weitergeben.
2. GitHub-Repo → **Settings → Secrets and variables → Actions → New repository secret**:
   Name `FIREBASE_SA`, Wert = der komplette Inhalt der JSON-Datei.
3. Optional, falls die Website unter einer anderen Adresse läuft als `https://draganooor.github.io/isr-website/`:
   unter **Variables** `SITE_URL` mit der richtigen Adresse anlegen (mit `/` am Ende).

Die Action **Guest recaps and resident digest** läuft dann alle 30 Minuten (Recaps) und einmal am Tag
um 10:07 Uhr Ibiza-Zeit im Winter (Tages-Mail). Ohne `FIREBASE_SA` tut sie einfach nichts.

## Gut zu wissen

- Ein Recap geht nur raus, wenn beim Guest eine E-Mail hinterlegt ist und während des Sets mindestens
  eine Reaktion kam. Jedes Set bekommt höchstens eine automatische Mail.
- Guest oder Resident erkennt die Website am Namen: Wer nicht als aktiver Resident in `residents.json`
  steht, ist ein Guest.
- Die Recap-Seite liest dieselben Daten wie der Live-Chat, die ohnehin öffentlich lesbar sind. Der Link ist
  also kein Geheimnis, er ist nur schwer zu erraten.
- „Write to …“-Nachrichten kann der Resident in seiner Inbox löschen. Du siehst sie in der Firebase-Konsole
  unter **Firestore → inbox** und kannst dort ebenfalls löschen.
