# Firebase einmalig einrichten

Das GitHub-Projekt enthält jetzt das Backend und restriktive Datenbankregeln. Ein Firebase-Projekt kann nicht automatisch in deinem Google-Konto angelegt werden: Dafür ist eine Anmeldung und Bestätigung in deinem Konto erforderlich.

## Einmalige Einrichtung in Firebase

1. Öffne https://console.firebase.google.com/ und melde dich mit deinem Google-Konto an.
2. Erstelle ein Projekt mit dem Namen `phase10-online`. Google Analytics kannst du für diesen Prototyp deaktiviert lassen.
3. Öffne **Realtime Database > Datenbank erstellen** und wähle `europe-west1` (Belgien). Die Datenbankregion kann später nicht mehr geändert werden.
4. Öffne **Projektübersicht > App hinzufügen > Web** und registriere die Web-App als `Phase 10 Online`.
5. Kopiere die Web-Konfiguration aus **Projekteinstellungen > Allgemein > Deine Apps**. Trage sie in `firebase-config.js` ein und ersetze dort `window.PHASE10_FIREBASE_CONFIG = null;` durch das Objekt aus dem Kommentar. Wichtig: Der `databaseURL`-Wert muss genau der Datenbank-URL aus der Firebase-Konsole entsprechen.
6. Öffne **Authentication > Sign-in method** und aktiviere **Anonym**.
7. Lege lokal die Firebase CLI an und melde dich an:
   ```bash
   npm install -g firebase-tools@latest
   firebase login
   ```
8. Klone den Branch `feature/online-multiplayer`, kopiere `.firebaserc.example` nach `.firebaserc` und ersetze den Beispielwert durch deine Firebase Project ID.
9. Installiere die Functions-Abhängigkeiten und deploye:
   ```bash
   cd functions
   npm install
   cd ..
   firebase deploy --only database,functions
   ```

## Wichtige Hinweise

- Cloud Functions werden in `europe-west1` ausgeführt (Belgien). Die Realtime Database ebenfalls in `europe-west1` erstellen; ihren genauen Datenbank-Link kopierst du anschließend aus der Firebase-Web-App-Konfiguration.
- Die Web-Konfiguration enthält nur öffentliche Projektkennungen. Niemals einen Service-Account-Schlüssel oder Admin-Private-Key in die App oder in GitHub eintragen.
- Die Datenbankregeln erlauben Clients keine Schreibzugriffe. Der Server verwaltet Karten, Zugreihenfolge und Spielstand.
- Jeder angemeldete Spieler kann nur die eigene Hand lesen. Der geheime Kartenstapel bleibt ausschließlich auf dem Server.
- Die Functions setzen anonyme Firebase-Anmeldung voraus.
- Für das Bereitstellen von Cloud Functions ist der kostenpflichtige Blaze-Tarif mit hinterlegtem Abrechnungskonto erforderlich. Das bedeutet nicht, dass automatisch hohe Kosten entstehen; Gebühren hängen von der tatsächlichen Nutzung ab. Lege vor dem Spielen ein Budget und Kostenbenachrichtigungen in Google Cloud fest.

## Noch ausstehend

Nach dem Anlegen des Projekts müssen die Konfigurationswerte in `firebase-config.js` eingetragen und die Functions sowie Datenbankregeln deployed werden. Vorher ist der Online-Modus noch nicht live.
