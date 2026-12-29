# Phase 10 – Online-Mehrspieler

Arbeitszweig: `feature/online-multiplayer`

## Ausgangslage

Die bestehende Anwendung ist eine statische PWA auf GitHub Pages. Sie verwaltet aktuell Punkte, Phasen, Spielrunden, Mixer, Spielzeit, Avatare und lokale Spielhistorie. Die Daten werden mit `localStorage` nur auf dem jeweiligen Gerät gespeichert. Es gibt noch keinen Kartenstapel, keine Kartenhand und keinen gemeinsamen Online-Spielzustand.

GitHub Pages kann die Oberfläche ausliefern, ist aber kein Echtzeit-Backend. Für zwei getrennte Geräte wird ein separater Realtime-Dienst benötigt.

## Zielbild

- Private Spielräume für 2–6 Personen
- Raum mit Einladungscode und teilbarem Link
- Live-Synchronisierung von Runde, Zug, Kartenstapel, Ablagestapel, Kartenhand, Phase und Punkten
- Nur der aktive Spieler darf einen Spielzug ausführen
- Jede Kartenhand ist ausschließlich für ihren Besitzer sichtbar
- Wiederbeitritt nach Verbindungsabbruch
- Avatare bleiben lokal; übertragen werden nur Name und ein optionales Standard-Emoji
- Bestehender Punkte-Champion-Modus bleibt erhalten

## Geplante Technik

- GitHub Pages bleibt das Frontend/Hosting.
- Firebase Authentication mit anonymen Nutzer-IDs für den ersten Prototyp.
- Firebase Realtime Database für Live-Zustand und Anwesenheit.
- Serverseitige Validierung (Cloud Functions) für Raumbeitritt und Spielzüge; keine offenen Schreibregeln und kein öffentliches Testmodus-Datenbankrecht.
- Der geheime Kartenstapel und die Kartenhände werden serverseitig getrennt verwaltet, damit kein Spieler die Karten der anderen aus dem Browser-Datenstrom auslesen kann.

## Noch nicht aktiviert

Die Firebase-Projektkonfiguration fehlt. Deshalb ist die Live-Verbindung noch nicht aktiv und es werden keine Spielstände an einen fremden Dienst übertragen.

## Firebase vorbereiten

1. In der Firebase Console ein Projekt erstellen oder ein vorhandenes Projekt verwenden.
2. Eine Web-App im Projekt registrieren.
3. Authentication > Sign-in method > Anonymous aktivieren.
4. Realtime Database in einer europäischen Region erstellen.
5. Die Web-Konfiguration aus Projekteinstellungen > Allgemein > Deine Apps kopieren.
6. Die Werte in `firebase-config.js` eintragen (die Datei mit der Konfiguration wird nicht als Admin-Geheimnis behandelt; Admin-Schlüssel gehören niemals in die App).

Danach kann die Integration der Echtzeit-Verbindung und der serverseitigen Spiellogik fertiggestellt werden.

## Wichtiger Sicherheitspunkt

Keine Realtime-Database-Regeln mit pauschalem `.read: true` oder `.write: true` verwenden. Eine reine Client-Synchronisierung des vollständigen Spielzustands würde die verdeckten Karten aller Mitspieler offenlegen. Raumbeitritt, Zugreihenfolge und Kartenverteilung müssen deshalb serverseitig abgesichert werden.
