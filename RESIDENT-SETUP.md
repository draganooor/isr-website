# Resident-Bereich: Einrichtung

- Residents: `…/isr-website/resident/` (Link „Resident login“ unten auf der Website)
- Admin (Dragan): `…/isr-website/admin/`

Nutzt das Firebase-Projekt **isr-chat** (wie der Live-Chat). Einmalig in https://console.firebase.google.com:

1. **Blaze-Tarif** aktivieren (Kreditkarte), Budget-Warnung 5 €.
2. **Authentication → Anmeldemethode → E-Mail/Passwort** einschalten.
   **Authentication → Einstellungen → Autorisierte Domains**: `draganooor.github.io` hinzufügen.
3. **Firestore Database → Datenbank erstellen**, Standort `europe-west1`, Produktionsmodus.
   Tab **Regeln**: Inhalt von `firestore.rules` einfügen, **Veröffentlichen**.
4. **Storage → Jetzt starten**, Produktionsmodus. Tab **Regeln**: Inhalt von `storage.rules` einfügen, **Veröffentlichen**.
5. Admin-Seite öffnen, E-Mail + Passwort eintippen, **Admin-Konto anlegen**, Bestätigungs-Mail antippen.
6. **Firestore → Sammlung starten**: ID `admins`, Dokument-ID = deine E-Mail (klein geschrieben), Feld `name` = dein Name.

## Ablauf

- **Resident einladen**: Admin → Residents → Name wählen, E-Mail eintragen → er bekommt einen Link zum Passwort-Setzen.
- **Shows**: Admin → Shows → Herunterladen → bei Radio King hochladen → „Eingespielt ✓“. Die Datei wird danach gelöscht (spart Speicher).
- **Promo**: Admin → Promo → Bilder antippen zum Speichern, „Text kopieren“, auf Instagram posten, „Gepostet ✓“.
- **Profil-Änderungen**: Admin → Profil-Änderungen → Freigeben. Die Website zeigt die neue Bio/Foto/Links sofort.

Speicher: 5 GB sind im Blaze-Tarif gratis (bei US-Standort des Speichers), darüber ca. 2–3 Cent pro GB und Monat.
