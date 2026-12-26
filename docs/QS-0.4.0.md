# Depot 0.4.0 · Abnahme des lokalen Piloten

Geprüft am 26. Dezember 2026 unter Windows x64. Die Abschlussprüfung startete über die aus dem ZIP entpackte `Depot.cmd` mit einem eigenen leeren Datenverzeichnis und den mitgelieferten Laufzeiten Temurin 21.0.13.1+2 und PostgreSQL 17.12. Die Ersteinrichtung erfolgte per Browser. Für den Updatetest diente eine separate Kopie des gestoppten Depot-0.3-Testbestands.

## Rechteverwaltung

| Prüfung | Beobachtung |
| --- | --- |
| Konto ohne Freigaben | Nach der Anmeldung sind keine Repositories, Upload-Ziele oder fremden Aktivitäten sichtbar. Verwaltungszugriffe werden abgelehnt. |
| Pfadgrenzen | Freigaben für einen Ordner gelten nicht für seine Namensnachbarn. Das gilt auch bei HEAD, Prüfsummen, Suchtreffern und ihren Zählern, Speicheransicht und Prüfsummen-Deploy. |
| Virtuelle Auflösung | Ohne Freigabe auf dem virtuellen Zugang oder auf der Quelle bleibt die Datei verborgen. Nach dem Entzug des lokalen Leserechts verschwindet die betroffene Version aus der kombinierten XML. Die Prüfsumme passt zum verbleibenden Inhalt. |
| Laufende Veröffentlichung | Ein Gruppenmitglied sendet den Anfang eines Uploads. Der Administrator entfernt die Mitgliedschaft vor dem zweiten Teil. Die Antwort ist 403, ein Abruf durch den Administrator ergibt 404. Ein bereits abgelegtes unreferenziertes Binärobjekt kann Speicher belegen. |
| Versionen | Veröffentlichen erlaubt neue Dateien. Eine veränderte Snapshot-Datei erfordert zusätzlich das Recht zum Ersetzen. Releases sind trotz dieser Freigabe unveränderlich. |
| Lebenszyklus | Rollenwechsel beendet bestehende Anmeldungen, entfernt direkte Regeln und widerruft gebundene Tokens. Gleichnamig neu angelegte Konten, Gruppen und Repositories erben keine gelöschten Freigaben. |
| Neustart | Das Administratorkonto aus Depot 0.3 konnte sich anmelden. Die SHA-256-Prüfsumme eines vorhandenen Releases stimmte. Ein neues Gruppenrecht auf dessen lokalen Pfad blieb nach dem Neustart erhalten. Der virtuelle Zugriff blieb ohne eigene Regel gesperrt. Nach Entfernen der Gruppe war auch das lokale Ziel wieder verborgen. |

## Prüfungen am Paket

- 14 Java-Tests bestanden. TypeScript, Vite und Maven clean verify erfolgreich.
- 154 HTTP-Prüfungen in [permissions.mjs](../qa/permissions.mjs) und 115 zusätzliche in [scoped.mjs](../qa/maven/scoped.mjs). Die 359 weiteren Prüfungen verteilen sich auf Konten (57), Zugriffe (42), Repository-Verwaltung (141), Snapshots (87) und HTTPS-Quellen (32). Zusammen sind das 628 HTTP-Prüfungen in den sieben Skripten.
- 50 parallele Downloads eines Artefakts aus Maven Central mit leerem Cache lieferten die korrekten Bytes. Die HTTPS-Testquelle prüfte Basic, Bearer, das Zertifikatsprofil, zwei CONNECT-Verbindungen, Fehlerfälle, Wiederholungen und die Umschaltung einer Quelle während eines Downloads.
- Zwei Maven- und Gradle-Prüfläufe mit jeweils 11 bestandenen Tests einschließlich Sammeltests. Maven 3.9.9 veröffentlichte Release und Snapshot. Gradle 8.14.3 kompilierte und startete den Verbraucher pro Durchlauf dreimal mit frischen Client-Caches. Der erste Lauf wiederholte die Maven-Kompilierung mit Parent-POM, BOM, Plugin und Snapshot mit erneut leerem Client-Cache bei abgeschaltetem externem Zugriff über central-proxy. Der zweite nutzte ein gebundenes Token mit vier individuellen Freigaben und prüfte anschließend den Entzug einzelner Regeln.
- Chrome bei 1440 × 900 und 390 × 844 mit Ersteinrichtung, Konten, Upload, Suche, Download, Repository-Verwaltung, Gruppen, Freigaben, Rechteauskunft und Tokenbindung. Zusätzliche Sichtprüfung und Bedienproben ab 320 Pixeln. Mobile Größen wurden emuliert.
- Beide [SHA-256-Werte](../release/SHA256SUMS-0.4.0.txt) bestätigt. Alle 1.811 Windows-Dateien stimmen mit dem ZIP überein. Das Linux-Archiv enthält 1.127 reguläre Dateien und 159 auflösbare interne symbolische Links. Ausführungsrechte, eingebettete Laufzeiten, alle 33 Java-Klassen und 11 UI-Dateien geprüft. Keine Testkonten, Datenbestände oder Schlüssel in den Paketen.

## Grenzen

Die Linux-Prüfung erfolgte am Archiv. Es war keine Linux-Laufzeit eingerichtet. Bei einem Stopp im Updatetest meldete pg_ctl bereits eine fehlende PID-Datei. Das Datenbankprotokoll bestätigte den abgeschlossenen Shutdown. Die Tests belegen keine Freigabe für öffentlichen Betrieb, Hochverfügbarkeit oder vollständige JFrog-Kompatibilität. Ein Widerruf stoppt bereits laufende Downloads nicht aktiv.

[Start und Betrieb](../README.md) · [Rechte-API](Rechte-API.md) · [Maven-Test wiederholen](../qa/maven/README.md)

[Gruppen](Gruppen.png) · [Berechtigungen](Berechtigungen.png) · [Zugriff prüfen](Zugriff.png)
