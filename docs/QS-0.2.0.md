# Depot 0.2.0 · Abnahme des lokalen Piloten

Geprüft mit einem isolierten, neu angelegten Datenverzeichnis unter Windows x64. Start über die entpackte Depot.cmd mit gebündeltem Temurin 21 und PostgreSQL 17.12. Keine Konten oder Testdaten sind Teil der Auslieferung.

| Prüfung | Beobachtung |
| --- | --- |
| Java und Build | 7 von 7 Tests bestanden. Unter anderem Zusammenführung von Versionslisten, interner Namensraum, abgebrochene Übertragung und 50 gleichzeitige Anfragen mit einem simulierten Quellenabruf. |
| Konten und Sitzungen | 57 HTTP-Prüfungen bestanden. Das zweite Ersteinrichten wird abgewiesen. Änderung des Passworts und Löschung des Kontos entziehen früheren Sitzungen den Zugang. |
| Rollen und Upload | 42 HTTP-Prüfungen bestanden. Geltungsbereich der Schreibrechte, Prüfsummen, Versionsrichtlinien und Widerruf geprüft. |
| Weboberfläche | Chrome 1440 × 900 und 390 × 844. Ersteinrichtung, Anmelden, falsches Passwort, Benutzerverwaltung, Rollen, Passwortwechsel, Repository, Upload, Suche, Download, technische Tokens und Abmeldung geprüft. Die mobile Prüfung nutzt eine emulierte Fenstergröße. |
| Cache | 50 von 50 Antworten bei kaltem Cache mit korrektem SHA-256. Offline-Treffer und fehlendes Objekt geprüft. |
| Build-Werkzeuge | 10 von 10 Prüfungen einschließlich Sammeltests. Maven 3.9.9 veröffentlichte Release und Snapshot. Gradle 8.14.3 kompilierte und startete die Anwendung dreimal mit frischen Client-Caches. |
| Neustart | Dasselbe Konto konnte sich nach dem Neustart anmelden. Die Ersteinrichtung blieb geschlossen, die Artefakte blieben vorhanden. Keine admin.token-Datei. |
| Pakete | Beide Prüfsummen bestätigt. 1.811 Windows-Dateien stimmen mit dem Archiv überein. Linux-Archiv, Symlinks, Dateirechte und Startskript geprüft. |

Kein Linux-Laufzeittest, keine Freigabe für öffentlichen Betrieb und keine Prüfung sämtlicher JFrog-APIs. Die Tests lassen sich mit den Skripten in qa/ und der Anleitung in der README wiederholen.
