# Schritt 13 · Codequalität und technische Restarbeiten für Jarbor 4.0

## Prüfumfang

Die Messung verwendet Java 21 und JaCoCo 0.8.14. Jedes Java-Modul erhält unter `target/site/jacoco/` einen HTML-Bericht und maschinenlesbare Messwerte. Für den Server schreiben Surefire und Failsafe in dieselbe Messdatei. Deshalb beginnt jede Abnahme mit `clean`. Die Instrumentierung läuft nur im Profil `coverage`. Das ausgelieferte Programm benötigt keinen Agenten.

Der bisher manuell gestartete [QA-Workflow](../.github/workflows/qa.yml) führt die Prüfung unter Linux mit Testcontainers und unter Windows mit lokalem PostgreSQL aus. Die [Auswertung](../qa/coverage_gate.py) schreibt das Ergebnis in die Jobübersicht. Fehlende Berichte, eine fehlende zweite Server-Testsitzung, keine ausgeführten Integrationstests oder ein unterschrittener Grenzwert lassen die Prüfung scheitern. Die Grenzwerte gelten pro Modul und werden ohne Rundung geprüft.

### Reproduktion

Nach Installation der Web-Abhängigkeiten mit `npm ci` in `web` im Projektstamm ausführen. Für lokales PostgreSQL muss `DEPOT_PG_HOME` gesetzt sein.

```powershell
mvn -B -ntp "-Ppostgres-it,coverage" "-Djarbor.it.postgres=local" clean verify
python qa/coverage_gate.py
python qa/modules.py
python qa/flyway.py
python qa/security.py core
```

Für Testcontainers entfällt `-Djarbor.it.postgres=local`. Die zusätzlichen lokalen HTTP-Prüfungen in `qa/security.py core` benötigen weiterhin eine lokale PostgreSQL-Installation.

## Änderungen und Prüffälle

- Der reguläre TypeScript-Build kontrolliert ungenutzte lokale Deklarationen und Parameter. In der CLI entfällt der Vergleich der berechneten Prüfsumme mit sich selbst. Der Vergleich mit dem Serverwert bleibt bestehen. Eine vom Benutzer angegebene Prüfsumme wird zusätzlich geprüft.
- Die CLI-Tests prüfen Binärdownload, falsche Prüfsumme und Schutz einer vorhandenen Zieldatei einschließlich temporärer Dateien. Der Installer prüft ein synthetisches signiertes Paket und erkennt nachträglich veränderte Paketdaten. Dieser Test extrahiert und installiert nichts.
- MVC und der Sicherheitsfilter verwenden ein gemeinsames Fehlerformat. Die Tests prüfen unter anderem ungültige Anfragen, Status und Header. Die Meldungen zu fehlerhaften Eingaben enthalten keine Parserdetails.
- Dienststeuerung und Sperrfreigabe melden E/A-Fehler ohne Pfade oder Ausnahmetext. Die Tests decken EOF, reguläres Stoppsignal, defekte Pipe, fehlgeschlagene und wiederholte Freigabe sowie erneutes Sperren ab.
- Die [SQL-Bestandsaufnahme](QS-Datenzugriffe-4.0.md) begründet die Ausnahmen. Der Architekturtest erfasst nun auch elf Criteria-SQL-Fragmente zusätzlich zu den 37 direkten SQL-Stellen.

## Ergebnis unter Windows

Der saubere Build mit lokalem PostgreSQL 17.12 bestand 266 reguläre Java-Tests und elf Integrationstests ohne Fehler oder Auslassungen. Der Modultest bestätigte fünf Module, 39 Web-Ressourcen, den CLI-Start und einen zyklusfreien Abhängigkeitsgraphen. Die separate PostgreSQL-Prüfung mit Flyway, JPA, Wiederherstellung und Bereinigung verwaister Daten bestand ebenfalls. Die lokale HTTP-Suite bestand 666 HTTP-Prüfungen und 14 signierte HTTPS-Übertragungen.

| Modul | Zeilen | Minimum | Zweige | Minimum |
| --- | ---: | ---: | ---: | ---: |
| Artefaktmodell | 57/63 (90,48 %) | 90 % | 48/71 (67,61 %) | 67 % |
| CLI | 104/168 (61,90 %) | 60 % | 83/182 (45,60 %) | 44 % |
| Installer | 192/279 (68,82 %) | 67 % | 128/251 (51,00 %) | 49 % |
| Server | 4089/8220 (49,74 %) | 49 % | 2368/6159 (38,45 %) | 38 % |

In der ersten Messung dieses Schritts waren 80 von 168 CLI-Zeilen und 150 von 279 Installer-Zeilen abgedeckt. Bei der Gegenprobe mit synthetisch reduzierten Messwerten erkannte die Auswertung Unterschreitungen beider Grenzen in jedem Modul. Sie wies auch einen fehlenden Failsafe-Bericht und einen Lauf mit ausschließlich übersprungenen Integrationstests ab.

Das geprüfte Server-JAR hat den SHA-256-Wert `397872ebd3ecbd66308d5457c1a147e7de72412b37fb6a9a3a6dda074f706e77`. Die neu erzeugte und gegengeprüfte CycloneDX-Stückliste enthält dieselben externen Laufzeitkomponenten wie [Schritt 12](QS-Sicherheit-4.0.md). Der Vergleich ersetzt keinen erneuten Abgleich mit Sicherheitsmeldungen.

Die Mindestwerte orientieren sich am gemessenen Stand mit etwas Spielraum für Plattformunterschiede. Sie begrenzen Rückschritte. Besonders im Server bleibt die Zweigabdeckung ausbaufähig. Priorität haben die Maven-Auflösung im separaten Worker, Artefaktoperationen und die Abfragen der Build-Verwaltung. Separat gestartete Prozesse, zusätzliche HTTP- und Datenbankprüfungen sowie die Weboberfläche gehen nicht in die Java-Prozente ein.

Die Abnahme gilt für den lokalen Entwicklungsstand. Die Linux-Matrix, die echte Windows-Dienstinstallation und die signierten Auslieferungspakete wurden in diesem Schritt nicht ausgeführt.
