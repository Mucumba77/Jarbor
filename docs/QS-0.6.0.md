# Depot 0.6.0 · Abnahme des lokalen Piloten

Geprüft am 26. Dezember 2026 unter Windows x64. Der vollständige Paketlauf startete mit der entpackten `Depot.cmd`, den gebündelten Laufzeiten und einem eigenen leeren Datenverzeichnis. Die Ersteinrichtung erfolgte in Chrome. Für die zeitgesteuerte Bereinigung diente eine separate Kopie einer gestoppten Depot-0.5-Testinstanz. Sämtliche Löschversuche betrafen isolierte Testdaten.

## Speicherverwaltung

| Prüfung | Beobachtung |
| --- | --- |
| Belegung | Mehrere aktive Pfade mit demselben Inhalt zählen jeweils zur Quote. Der Binärspeicher zählt identische Inhalte einmal. Papierkorbeinträge sind separat ausgewiesen. |
| Quoten und Parallelität | Sechs Uploads zu je 4.096 Byte trafen auf eine Quote von 8.192 Byte. Genau zwei waren erfolgreich. Die anderen vier erhielten HTTP 507 und blieben nicht abrufbar. Ein kleinerer Snapshot-Ersatz reduzierte die Belegung. Ein zu großer Ersatz ließ die vorherige Datei unverändert. |
| Transaktionen | JAR und POM passten zusammen exakt ins Limit, das automatisch erzeugte Maven-XML hätte es überschritten. Kopie und Verschiebung wurden vollständig zurückgerollt. Auch die Wiederherstellung über dem Limit ließ den Papierkorb unverändert. |
| Wartungszugriff | Während ein HTTP-Upload erst teilweise übertragen war, antwortete Depot auf die Ausführung einer gültigen Bereinigungsvorschau mit 409. Der Upload wurde anschließend erfolgreich abgeschlossen und bytegenau geprüft. |
| Endgültiges Leeren | Fehlende Bestätigung, inzwischen wiederhergestellte Vorgänge und neue Verweise auf denselben Inhalt verhinderten die Ausführung. Ein Binärobjekt blieb erhalten, solange der Papierkorb eines zweiten Repositorys darauf verwies. Erst danach ließ sich die Datei endgültig entfernen. |
| Release-Schutz | Nach dem Leeren konnte derselbe Release-Inhalt erneut veröffentlicht werden. Andere Bytes wurden mit 409 abgewiesen. Dieser Schutz galt auch für ein Release unter einer Artefakt-ID mit dem Suffix -SNAPSHOT. Eine echte Snapshot-Version ließ sich neu belegen. |
| Verwaiste Objekte | Nach dem separaten globalen Lauf war der Zähler null. Die vorhergesagte Größe stimmte mit dem Rückgang der Binärdateigrößen überein. Aktive und im Papierkorb liegende Inhalte blieben erhalten. |
| Zuständigkeit | Ein global schreibberechtigtes Konto erhielt keinen Zugriff auf die Speicherverwaltung. Die automatische Bereinigung war nach der Ersteinrichtung ausgeschaltet. |
| Dateisystem | Java-Tests prüften das Dateinamensschema, temporäre Uploads, Größenabweichungen, eine fehlende Zuordnung und eine andere Datenbankkennung. |

## Update und Zeitsteuerung

Auf der Kopie des 0.5-Bestands wurde vor dem abschließenden Paketbau eine vorhandene Release-JAR über `maven-public` per SHA-256 geprüft. Ein eigenes Test-Repository bekam ein Limit von 65.536 Byte, eine aktive Datei und zwei Papierkorbeinträge. Nur für diese Prüfung wurde der Löschzeitpunkt eines Vorgangs in der isolierten Testdatenbank um drei Tage zurückgesetzt. Der andere Vorgang blieb frisch.

Eine Frist von zwei Tagen ohne Bestätigung wurde abgewiesen. Nach ausdrücklicher Aktivierung und Neustart blieben Quote und Frist bestehen. Der automatische Lauf entfernte den alten Vorgang und zusammen mit verwaisten Inhalten 35 Binärobjekte mit insgesamt 10.181 Byte. Es gab keine Dateifehler. Der frische Vorgang ließ sich wiederherstellen, die aktive Datei blieb erhalten und der SHA-256-Wert der zuvor geprüften Release-JAR stimmte weiter. Die Automatik wurde anschließend wieder deaktiviert.

## Prüfumfang des Pakets

- TypeScript, Vite, Maven clean verify und 22 Java-Tests bestanden.
- 1.767 HTTP-Prüfungen in zehn Skripten. Davon 197 zur [Speicherverwaltung](../qa/storage.mjs), 180 zu Artefakten, 762 zum Maven-Versionsablauf, 57 zu Konten, 42 zu Zugriffen, 154 zu Rechten, 115 zu eingeschränkten Build-Zugängen, 141 zu Repositories, 87 zu Snapshots und 32 zu externen HTTPS-Quellen.
- 50 parallele Downloads eines Artefakts bei zunächst leerem Cache lieferten dieselben Bytes. Die HTTPS-Testquelle prüfte Basic, Bearer, das Zertifikatsprofil, zwei Proxy-Verbindungen und Fehlerfälle.
- Zwei Durchläufe mit Maven 3.9.9 und Gradle 8.14.3 bestanden mit je 11 Tests einschließlich Sammeltests. Release und Snapshot wurden veröffentlicht. Gradle nutzte pro Durchlauf drei frische Client-Caches. Der erste Lauf wiederholte den Maven-Build bei abgeschalteter externer Quelle mit erneut leerem Client-Cache. Der zweite nutzte ein gebundenes Token mit vier individuellen Freigaben.
- Fünf Chrome-Skripte bei 1440 × 900 und emulierten 390 × 844. Artefakt- und [Speicherverwaltung](../qa/storage-browser.mjs) zusätzlich bei 320 × 700. Geprüft wurden unter anderem die bytegenaue Eingabe einer Quote, Aufheben des Limits, Abbruch, Rückkehr aus der Vorschau, Bestätigung und der Fortbestand gemeinsam genutzter Dateien.
- Beide [SHA-256-Werte](../release/SHA256SUMS-0.6.0.txt) bestätigt. Alle 1.811 entpackten Windows-Dateien stimmen mit dem ZIP überein. Das Linux-Archiv enthält 1.127 reguläre Dateien und 159 auflösbare interne symbolische Links. Ausführungsrechte, Temurin 21.0.13.1+2, PostgreSQL 17.12, 59 Java-Klassendateien und 11 UI-Dateien wurden geprüft. Keine Testdaten oder Schlüssel in den Paketen.

## Grenzen

Linux wurde am Archiv geprüft. Auf dem Testrechner stand keine Linux-Laufzeit bereit. Bei einem Stopp im Updatetest meldete pg_ctl bereits eine fehlende PID-Datei. Das PostgreSQL-Protokoll bestätigte den abgeschlossenen Shutdown. Der automatische Lauf wurde nach einem Neustart geprüft, ein mehrstündiger Dauertest bei kontinuierlicher Last steht aus. Die Tests belegen keine Kapazitätsgrenze für sehr große Bestände. Die Speicherverwaltung ersetzt keine Sicherung.

[Start und Betrieb](../README.md) · [Speicher-API](Speicher-API.md) · [Artefakt-API](Artefakt-API.md) · [Maven-Prüfungen](../qa/maven/README.md)

[Speicherübersicht](Speicher.png) · [Bereinigung](Bereinigung.png)
