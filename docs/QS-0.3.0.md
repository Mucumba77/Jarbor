# Depot 0.3.0 · Abnahme des lokalen Piloten

Geprüft am 26. Dezember 2026 unter Windows x64. Die Abschlussprüfung startete über die aus dem ZIP entpackte `Depot.cmd` mit einem leeren, separaten Datenverzeichnis, Temurin 21.0.13.1+2 und PostgreSQL 17.12. Die Prüfungen nutzten ausschließlich Depot-Testkonten und Testbestände.

## Ergebnisse

| Bereich | Ergebnis |
| --- | --- |
| Java und Build | 10 von 10 Java-Tests bestanden. TypeScript, Vite und Maven clean verify erfolgreich. |
| Konten und Zugriff | 57 HTTP-Prüfungen für Konten und Sitzungen sowie 42 für Rollen, Schreibgrenzen und Widerruf bestanden. |
| Repository-Verwaltung | 141 HTTP-Prüfungen bestanden. Änderungen, Versionskonflikte, Wiederanlage, Löschschutz, Gruppenfilter, Abschalten, Reihenfolge, virtuelle Storage-Abfragen, Zugangsdaten, Fristen und Verbindung zu Maven Central. |
| Snapshot-Konsistenz | 87 HTTP-Prüfungen bestanden. POM, JAR und Quellen bleiben bei einem Anbieter. Fehlende Klassifikatoren, Rückschritt auf ältere Metadaten, parallele Versionslisten, nachgereichte Prüfsummen und ausgelieferte Bytes geprüft. |
| Externe Quellen | 32 HTTP-Prüfungen gegen einen temporären HTTPS-Server bestanden. Zwei lokale CONNECT-Verbindungen. Prüfung mit und ohne Zertifikatsprofil, Basic und Bearer, Probe ohne Cache, HTTP 401/404/429/503, Wartezeiten, ältere Metadaten und Konfigurationswechsel während eines laufenden Abrufs. |
| Parallele Abrufe | 50 von 50 korrekte Antworten bei leerem Cache für ein Artefakt aus Maven Central. Gespeicherte Prüfsumme, Cache-Ereignis, Offline-Treffer und fehlendes Objekt geprüft. |
| Oberfläche | Chrome bei 1440 × 900 und 390 × 844. Ersteinrichtung, Anmeldung, Konten, Veröffentlichung, Suche, Download, technische Zugänge und die komplette Repository-Verwaltung bestanden. Zusätzliche Sichtprüfung der Fristen bei 320, 768, 1376 und 1440 Pixeln Breite. Mobile Größen wurden emuliert. |
| Maven und Gradle | 11 von 11 Prüfungen einschließlich Sammeltests bestanden. Maven 3.9.9 veröffentlichte Release und Snapshot. Gradle 8.14.3 kompilierte und startete den Verbraucher dreimal mit frischen Client-Caches. |
| Ohne externe Abrufe | Maven kompilierte denselben Verbraucher erneut bei „Nur Cache“ für central-proxy und mit einem zweiten leeren Client-Cache. Beide Client-Caches enthielten Parent-POM, SLF4J-BOM, Compiler-Plugin und Snapshot-JAR. Der Test stellte den ursprünglichen Quellenmodus wieder her. |
| Update und Neustart | Auf einer Kopie des gestoppten Depot-0.2-Prüfbestands waren das Konto und die zuvor gespeicherten Releases weiter nutzbar. Eine auf der Kopie gelöschte Standardgruppe blieb nach dem Neustart entfernt. Separater Neustart des 0.3-Pakets mit den Standardfreigaben für Hosts und Proxys erfolgreich. JAR-Bytes über die virtuelle Gruppe anhand von SHA-256 bestätigt. |
| Pakete | Beide [SHA-256-Werte](../release/SHA256SUMS-0.3.0.txt) bestätigt. Alle 1.811 Windows-Dateien stimmen mit dem ZIP überein. Linux-Archiv mit 1.127 regulären Dateien und 159 auflösbaren internen Symlinks geprüft. Startrechte und eingebettete Laufzeiten stimmen. JAR und alle 11 UI-Dateien entsprechen dem Build. Keine Testdaten oder Schlüssel in den Paketen. |

## Grenzen

Die Linux-Prüfung erfolgte am Archiv. Es stand keine Linux-Laufzeit zur Verfügung. Beim Beenden unter Windows meldete pg_ctl bei einem Lauf bereits ein fehlendes PID-File. Das PostgreSQL-Protokoll bestätigte den abgeschlossenen Shutdown und die Testports waren danach frei. Die Tests belegen keine Hochverfügbarkeit, öffentliche Internetfreigabe, vollständige JFrog-Kompatibilität oder Kapazitätsgrenze für sehr große Bestände.

[Start und Betrieb](../README.md) · [Repository-API](Repository-API.md) · [Maven-Test wiederholen](../qa/maven/README.md)

[Übersicht](Repositories.png) · [Externe Quelle](Remote.png) · [Cache-Einstellungen](Cache.png)
