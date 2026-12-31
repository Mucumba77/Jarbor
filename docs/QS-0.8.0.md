# Depot 0.8.0 · Abnahme des lokalen Piloten

Geprüft am 26. Dezember 2026 unter Windows x64. Der Paketlauf startete über Depot.cmd (damals `release/Depot/Depot.cmd`) mit den mitgelieferten Laufzeiten und einem leeren Testverzeichnis. Alle Störungen wurden in getrennten Testbeständen erzeugt. Die [Dashboard-Ansicht](Monitoring.png) und der [Meldungsverlauf](Meldungen.png) zeigen absichtlich provozierte Fehler und Quotenwarnungen.

## Monitoring

| Prüfung | Beobachtung |
| --- | --- |
| Zugriff | Messwerte, Einstellungen, Quittierungen und Prometheus sind für Administratoren vorgesehen. Anonyme Abrufe, Lesezugänge und Schreibzugriffe per Sitzung ohne UI-Header wurden abgewiesen. Die lokalen Zustandsabfragen liefern nur den Status. Mit Forwarded oder X-Forwarded-For war die anonyme Ausnahme aufgehoben. |
| Betriebsbereitschaft | Eine geänderte Speicherkennung in der isolierten Testinstanz führte zu HTTP 503 bei ready, HTTP 200 bei live und einer kritischen Meldung. Nach Rückgabe der ursprünglichen Kennung wieder HTTP 200 und behobener Vorfall. |
| HTTP-Verkehr | Geprüft wurden parallele Abrufe, HEAD, 304, separate Prüfsummen, Upload per Prüfsumme, virtueller Zugriff und neue Repository-Instanz mit gleichem Namen. Alle sieben globalen Prometheus-Zähler stimmten mit den JSON-Werten überein. Das Monitoring selbst erhöht die Zähler nicht. |
| Fehler | Bei 401, 403, 404, 409 und 503 war die Anfrage-ID zuordenbar. Testwerte in Pfad, Parametern, Header und Inhalt fehlten in den Messdaten. Das Protokoll war nach mehr als 200 Fehlern auf 200 Einträge begrenzt. Die Java-Tests prüfen die Zeitfenster auch ohne weiteren Verkehr. |
| Grenzwerte | 3.074 Byte bei 6.149 Byte Quote lösten bei 50 % keine Warnung aus, bei 6.148 Byte genau eine. Bestätigung, Entlastung und erneuter Vorfall mit neuer ID wurden geprüft. Ungültige Werte und veraltete Revisionen wurden abgewiesen. |
| Gleichzeitigkeit und Verlauf | Bei zwei konkurrierenden Einstellungen und zwei Quittierungen derselben Meldung jeweils einmal 204 und einmal 409. 16 parallele Abrufe lieferten dieselbe Vorfalls-ID. Nach 51 aufeinanderfolgenden Dateisystemwarnungen blieben die letzten 50 behobenen Meldungen. |
| Sicherungen | Die Altersprüfung erkannte eine fehlende Sicherung. Ein beschädigtes Archiv löste bei der Prüfung einen Vorfall aus und entfiel aus der Auswahl der letzten Sicherung. Erneute erfolgreiche Prüfung des Originals schloss denselben Vorfall. |
| Oberfläche | Die [Browserprüfung](../qa/monitoring-browser.mjs) bei 1440 × 900, 390 × 844 und 320 × 680 umfasste Glocke, Zeitreihe, Tastatursteuerung, Tabelle, Suche, Grenzwerte und Quittierung. Ein zusätzlich im Desktop-Browser simulierter Ausfall des Messabrufs erhielt den bisherigen Stand mit Warnung, sperrte Änderungen und ließ sich per erneuter Abfrage beheben. Die visuelle Prüfung umfasste auch 768 px und ein volles Fehlerprotokoll. |
| Sitzung | Automatische Leseabfragen halten eine Sitzung nicht über das Inaktivitätslimit hinaus offen. Die Zeitgrenze wurde mit kontrollierten Zeitpunkten im Java-Test geprüft. |

## Update und Regression

- Eine Kopie des gestoppten Depot-0.7-Testbestands startete unter 0.8. Das Administratorkonto, die vorhandenen Repositories und die letzte Sicherung waren verfügbar. Ein zuvor veröffentlichtes JAR wurde über maven-public vor und nach dem Neustart mit passender SHA-256-Prüfsumme geladen. Grenzwert, Revision, Vorfalls-ID und Quittierung blieben erhalten. Der Downloadzähler begann neu.
- TypeScript, Vite und Maven clean verify bestanden. Alle 37 Java-Tests einschließlich zehn [Monitoring-Tests](../jarbor-server/src/test/java/dev/jarbor/operations/MonitoringTest.java) liefen ohne Fehler oder Auslassungen.
- Die zehn bisherigen HTTP-Prüfskripte erfassten 1.767 Prüfungen. Die [Monitoring-QS](../qa/monitoring.mjs) prüfte 124 HTTP-Antworten, die [Sicherungs-QS](../qa/backups.mjs) in diesem Lauf weitere 86 einschließlich Statusabfragen und 39 wiederhergestellte Objektdateien anhand ihrer Prüfsummen. Die Zahl der Statusabfragen hängt von der Laufzeit ab.
- Die sieben Chrome-Skripte umfassten Ersteinrichtung, Anmeldung, Konten, Repositories, Berechtigungen, Artefakte, Speicher, Sicherungen und Monitoring. Mobilgeräte wurden über Fenstergrößen und Touch-Eingabe emuliert.
- 50 gleichzeitige Abrufe aus zunächst leerem Cache ergaben übereinstimmende Bytes. Die Quellentests deckten Basic, Bearer, Zertifikatsprofil und Proxy ab.
- Maven 3.9.9 und Gradle 8.14.3 bestanden beide Durchläufe mit jeweils elf Tests einschließlich Sammeltests. Release und Snapshot wurden veröffentlicht. Der erste Lauf wiederholte den Maven-Build bei abgeschalteter Quelle mit leerem Client-Cache. Der zweite nutzte vier eingeschränkte Freigaben. Das Testkonto wurde entfernt.
- Die [Prüfsummen](../release/SHA256SUMS-0.8.0.txt) beider Pakete stimmen. Alle 1.811 entpackten Windows-Dateien stimmen mit dem ZIP überein. Im Linux-Archiv wurden 1.127 reguläre Dateien, 159 auflösbare interne symbolische Links, Ausführungsrechte und die Laufzeiten geprüft. Die gemeinsame JAR enthält 84 Anwendungsklassendateien, 38 Bibliotheken und elf UI-Dateien. Die Pakete enthalten keine Testdaten. Die Testdienste wurden beendet.

## Grenzen

Auf diesem Rechner war keine Linux-Laufzeit eingerichtet. Das Linux-Paket wurde statisch geprüft. Ein mehrtägiger Lasttest, sehr große Bestände, ein realer längerer Datenbankausfall und die Anbindung eines externen Prometheus-Servers sind offen. Die Benachrichtigungen erscheinen innerhalb von Depot. Ein Totalausfall erfordert eine unabhängige Überwachung.

[Startanleitung](../README.md) · [Monitoring-API](Monitoring-API.md) · [Sicherungen](Sicherungs-API.md) · [Speicher](Speicher-API.md)
