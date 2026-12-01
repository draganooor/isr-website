# Live-Chat-Ticker: Einrichtung

Der Chat ist nur offen, solange laut Sendeplan oder Radio King eine DJ-Show läuft (plus 15 Minuten danach).
Jedes Set hat seine eigene Nachrichtenliste. Der DJ liest sie im Resident-Bereich unter **Inbox**. Guests bekommen danach einen Recap (siehe GUEST-RECAP.md).

Der Ticker unter dem Player mischt zwei Quellen:

1. **Website-Chat** (Firebase Realtime Database, kostenloser Spark-Tarif)
2. **Instagram-Kommentare** unter dem neuesten Post mit **#isrlive**

Solange nichts eingerichtet ist, bleibt der Ticker unsichtbar. Die Website funktioniert ganz normal.

## Ablauf für jedes Set

1. Set auf Instagram mit einem Post ankündigen und **#isrlive** in die Beschreibung schreiben
   (z. B. „Heute 20 Uhr live: DJ Luigi 🎧 Link in Bio #isrlive“).
2. Fertig. Alle 10 Minuten holt die Website die Kommentare dieses Posts und zeigt sie im Ticker
   mit Instagram-Symbol. Sobald ein neuerer #isrlive-Post erscheint, wechselt der Ticker automatisch.

## 1. Website-Chat (Firebase)

1. https://console.firebase.google.com öffnen, mit Google anmelden, **Projekt hinzufügen** (Name z. B. `isr-chat`, Analytics aus).
2. Links **Build → Authentication → Jetzt starten → Anonym** aktivieren.
3. **Build → Realtime Database → Datenbank erstellen**, Standort **Belgien (europe-west1)**, „Im gesperrten Modus starten“.
4. Tab **Regeln**: Inhalt von `firebase-rules.json` aus diesem Repo einfügen, **Veröffentlichen**.
5. Zahnrad → **Projekteinstellungen → Meine Apps → Web (</>)**, App registrieren. Den angezeigten
   `firebaseConfig`-Block in `chat-config.json` unter `"firebase"` eintragen (diese Werte sind öffentlich, das ist so vorgesehen).

Moderation: In der Realtime Database liegt unter `chat` pro Set ein Eintrag (z. B. `amy-alexander__1796...`), darin die Nachrichten.
Eine Nachricht löschen: aufklappen und löschen, sie verschwindet sofort. Ein ganzes Set leeren: den Set-Eintrag löschen.
Unter `sets` stehen die Sets selbst (DJ, Beginn, Ende); dort ein Set löschen nimmt es aus dem Resident-Bereich.
Wer stört, lässt sich sperren: die `u`-Kennung aus der Nachricht unter `banned` mit Wert `true` eintragen.
Weitere verbotene Wörter kommen in `moderation.json`.

## 2. Instagram-Kommentare

Voraussetzung: Instagram-Konto ist ein **Business- oder Creator-Konto**.

1. https://developers.facebook.com → **Meine Apps → App erstellen** → Anwendungsfall „Nachrichten und Inhalte auf Instagram verwalten“.
2. Im Bereich **Instagram → API-Einrichtung mit Instagram-Login** das Konto `ibizastardustradio` hinzufügen
   und **Token generieren** (Berechtigungen `instagram_business_basic` und `instagram_business_manage_comments`).
   Weil es dein eigenes Konto ist, ist keine App-Prüfung durch Meta nötig.
3. Im GitHub-Repo **Settings → Secrets and variables → Actions → New repository secret**: Name `IG_TOKEN`, Wert = Token.
4. Optional, damit der Token nicht nach 60 Tagen abläuft: einen GitHub-Token (fine-grained, nur dieses Repo, Recht „Secrets: Read and write“) als Secret `GH_PAT` hinterlegen. Dann erneuert sich der Instagram-Token jeden Montag selbst.

Optionale Variablen (Settings → Variables): `IG_HASHTAG` (anderer Hashtag statt `isrlive`), `IG_MEDIA_ID` (einen bestimmten Post festpinnen).
