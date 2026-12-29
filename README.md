# Phase 10 – Punkte-Champion und Online-Modus

Dieses Projekt erweitert die bisherige Punkteverwaltung um eine Online-Partie für 2 bis 6 Mitspieler.

## Online-Mehrspieler

- Private Räume mit sechsstelligen Einladungscodes und Einladungslinks
- Echtzeit-Synchronisierung der Runde, des Ablagestapels und des Spieltisches
- Getrennte, nur für den jeweiligen Spieler lesbare Kartenhände
- Serverseitige Prüfung von Zugreihenfolge, Ziehen, Auslegen, Anlegen und Ablegen
- Cloud Functions und Realtime Database in der Region Europa (europe-west1)

## Firebase einrichten

Die Einrichtung und die noch notwendigen Schritte stehen in [FIREBASE-SETUP.md](FIREBASE-SETUP.md). Die Architektur wird in [ONLINE-MULTIPLAYER.md](ONLINE-MULTIPLAYER.md) beschrieben.

**Wichtig:** Das Firebase-Projekt muss in deinem Google-Konto angelegt werden. Trage anschließend die Web-Konfiguration in `firebase-config.js` ein und deploye die Functions und Datenbankregeln. Vor diesen Schritten ist der Online-Modus noch nicht live.

## Zweig

Die Online-Erweiterung wird zunächst im Entwicklungszweig `feature/online-multiplayer` vorbereitet. Der bestehende Hauptzweig bleibt unangetastet.
