# Depot 0.7.0 · Abnahme des lokalen Piloten

Geprüft am 26. Dezember 2026 unter Windows x64. Der Paketlauf startete mit der entpackten `Depot.cmd`, den mitgelieferten Laufzeiten und einem eigenen leeren Datenverzeichnis. Für den Wechsel von 0.6 auf 0.7 diente eine separate Kopie des gestoppten Depot-0.6-Testbestands. Alle Prüfungen einschließlich Dateiaustausch und Wiederherstellungen erfolgten ausschließlich in isolierten Testbeständen.

## Sicherung und Wiederanlauf

| Prüfung | Beobachtung |
| --- | --- |
| Rechte | Der Zugriff ohne Anmeldung und die Verwaltung mit einem globalen Schreibkonto wurden abgewiesen. Änderungen mit Browser-Sitzung ohne den erforderlichen UI-Header wurden abgelehnt. |
| Zeitplan | Ungültige Uhrzeiten und veraltete Revisionen wurden abgewiesen. Java-Tests prüfen die nächste Fälligkeit, Sommer- und Winterzeit sowie die Vermeidung eines zweiten Starts zur selben Uhrzeit. |
| Dateibestand | Zwei Pfade mit identischen Bytes belegen im Archiv ein Binärobjekt. Eine nur im Papierkorb enthaltene Datei war in der Kopie enthalten. Ein ersetzter Snapshot ohne Verweis und ein nachträglicher Upload fehlten erwartungsgemäß. |
| Prüfung | ZIP-Größe und SHA-256 wurden unabhängig mit dem Katalog verglichen. Eine fehlende ZIP-Datei wurde als nicht verfügbar angezeigt. Ein beschädigtes Archiv gleicher Länge scheiterte bei der Prüfung. Nach Rückkehr der Originaldatei war die erneute Prüfung erfolgreich. |
| Wiederherstellung | Eine ungeprüfte Sicherung, ein abweichender Prüfwert und eine fehlende Bestätigung wurden abgewiesen. Ein nach bestandener Prüfung ausgetauschtes ZIP führte zu einem fehlgeschlagenen Auftrag ohne veröffentlichtes Ziel und ohne zurückbleibendes Arbeitsverzeichnis. |
| Trennung | Das erfolgreiche Ziel erhielt eine eigene Datenbank, ein neues PostgreSQL-Passwort und eine eigene Zuordnung zwischen Objektverzeichnis und Datenbank. Die archivierten Objekte waren unabhängig vom Ursprungsbestand. Der ursprüngliche Dienst lieferte weiterhin den neueren Snapshot. |
| Browser | Bei 1440 × 900 und emulierten 390 × 844 und 320 × 700 wurden der Zeitplandialog, Abbruch, Auftrag bei Seitenwechsel, Prüfsummen, Aktivierung des Assistenten erst nach Prüfung, Zurücksetzen der Bestätigung sowie die Startanleitung nach einer echten Wiederherstellung geprüft. |

## Update und Startprobe

Der erste zeitgesteuerte Versuch auf einer Kopie des 0.6-Testbestands brach wegen eines fehlenden Zertifikatsprofils ab. Die frühere HTTPS-Testsuite entfernt ihre temporäre PEM-Datei nach dem Lauf. Für die spätere Prüfung wurde ausschließlich im isolierten Bestand ein passendes Testprofil bereitgestellt. Die Fehlermeldung wurde daraufhin präzisiert. Es wurden keine fremden Remote-Zugangsdaten verwendet.

Der nächste Zeitplanlauf erstellte und prüfte eine Sicherung mit 347 Dateieinträgen und 312 verschiedenen Binärobjekten. Nach Wiederherstellung und Stopp der ursprünglichen Testinstanz wurde die Kopie als eigener Dienst gestartet. Das bisherige Administratorkonto funktionierte. SHA-256 einer vorhandenen Release-JAR über den virtuellen Zugang und einer JAR aus dem Central-Cache stimmten. Zwei Papierkorbvorgänge blieben erhalten. Es gab keine verwaisten Objekte in der Kopie. Verbindungsschlüssel und PEM-Datei waren bytegleich, PostgreSQL-Passwort und Speicherkennung verschieden. Beide Zeitpläne waren aus.

Der gestartete Dienst erkannte das vorhandene Dateipaar im konfigurierten Sicherungsordner trotz leerem Sicherungskatalog. Die frühere Prüfentscheidung wurde nicht übernommen. Die neu angeforderte Prüfung war erfolgreich.

## Paket und Regression

- Der Zeitplan im fertigen Windows-Paket erstellte und prüfte eine weitere Sicherung mit 351 Dateieinträgen und 316 Binärobjekten. Für die isolierte HTTPS-Testquelle wurde vorher wieder ein Testzertifikat hinterlegt. Der nächste Termin lag am Folgetag. Nach Abschalten des Plans, Wiederherstellen und Starten der Kopie über `Depot.cmd` waren die lokalen und zwischengespeicherten JARs bytegleich. Die drei Papierkorbvorgänge waren vorhanden. Eine Datei mit 4.096 Byte ließ sich zurückholen. Eine neue Gruppe erhielt die Revision 11 und konnte regulär wieder entfernt werden.
- Zwei Durchläufe mit Maven 3.9.9 und Gradle 8.14.3 bestanden mit je 11 Tests einschließlich Sammeltests. Maven veröffentlichte Release und Snapshot. Gradle verwendete pro Lauf drei leere Client-Caches. Die erste Prüfung wiederholte den Maven-Build mit erneut leerem Client-Cache bei abgeschalteter externer Quelle. Die zweite verwendete ein gebundenes Token mit vier individuellen Freigaben.
- TypeScript, Vite, Maven clean verify und 27 Java-Tests bestanden. Die fünf neuen Tests behandeln Zeitumstellung, Wiederholungen und die Prüfung von Archiveinträgen.
- Die zehn bisherigen Skripte umfassen 1.767 HTTP-Prüfungen. Zusätzlich verarbeitete die [Sicherungs-QS](../qa/backups.mjs) in diesem Paketlauf 83 HTTP-Antworten einschließlich der Statusabfragen. Deren Anzahl hängt von der Laufzeit der Aufträge ab. Der Test verglich 36 wiederhergestellte Objektdateien einzeln mit ihren SHA-256-Werten.
- Sechs Chrome-Skripte decken Anmelden, Benutzer, Repository-Verwaltung, Berechtigungen, Artefakte, Speicher und [Sicherungen](../qa/backups-browser.mjs) ab. Die kleinen Fenstergrößen sind emuliert.
- 50 parallele Abrufe mit zunächst leerem Cache ergaben übereinstimmende Bytes. Der Test zu externen Quellen prüfte Basic, Bearer, Zertifikatsprofil, zwei Proxy-Verbindungen und Fehlerfälle. Die Sicherungstests liefen vor der Entfernung des temporären Zertifikatsprofils.
- Beide [SHA-256-Werte](../release/SHA256SUMS-0.7.0.txt) bestätigt. Alle 1.811 entpackten Windows-Dateien stimmen mit dem ZIP überein. Das Linux-Archiv umfasst 1.127 reguläre Dateien und 159 auflösbare interne symbolische Links. Ausführungsrechte, Java- und PostgreSQL-Laufzeiten, 69 Java-Klassendateien, 38 Bibliotheken und 11 UI-Dateien wurden geprüft. Keine Testdaten oder Schlüssel in den Paketen.

## Grenzen

Linux wurde am Archiv geprüft. Auf dem Testrechner stand keine Linux-Laufzeit bereit. Die Startprobe verwendete das eingebettete PostgreSQL. Die Übernahme von einem extern betriebenen PostgreSQL, sehr große Bestände, längere Datenbankausfälle und ein mehrtägiger Dauerbetrieb sind nicht abgenommen. Die Sicherungen sind unverschlüsselt und benötigen eine geschützte externe Ablage. Das Produkt ersetzt keine unabhängige Prüfung der Herkunft eines Archivs.

[Start und Wiederanlauf](../README.md) · [Sicherungs-API](Sicherungs-API.md) · [Speicher-API](Speicher-API.md)

[Sicherungsverlauf](Sicherungen.png) · [Assistent](Wiederherstellung.png)

Die Screenshots zeigen die Testinstanz mit aktiviertem Zeitplan. Bei einer Neuinstallation ist er ausgeschaltet. Der Windows-Benutzername in den angezeigten Pfaden wurde für die Dokumentation durch „depot“ ersetzt.
