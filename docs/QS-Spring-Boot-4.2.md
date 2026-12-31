# Jarbor 4.0 · Umstieg auf Spring Boot 4.2.1

[Roadmap](Roadmap.md) · [Modulstruktur](Modulstruktur-4.0.md) · [Vorheriger Vergleichsstand](QS-Modulstruktur-4.0.md)

Der lokale Build verwendet Java 21 und das Spring-Boot-Parent-POM 4.2.1. Die Jarbor-Versionsnummer bleibt für die Vergleichstests bei 3.9.0. Dieser Entwicklungsstand ist kein veröffentlichtes Installationspaket. Datenbankschema, JDBC-Zugriff und Anmeldeverfahren bleiben bestehen.

## Geprüfte Laufzeit

| Bibliothek im ausführbaren JAR | Vorher | Jetzt |
| --- | --- | --- |
| Spring Boot | 3.5.16 | 4.2.1 |
| Spring Framework | 6.2.19 | 7.1.1 |
| Spring Security Crypto | 6.5.11 | 7.2.1 |
| Tomcat | 10.1.55 | 11.0.30 |
| Jackson Core und Databind | 2.21.4 | 3.1.9 |
| PostgreSQL JDBC | 42.7.11 | 42.7.15 |
| Maven Artifact | 3.9.16 | 3.9.16 |

Die Versionen wurden direkt unter `BOOT-INF/lib` verglichen. [Die Modulprüfung](../qa/modules.py) gleicht die Boot-Version in Manifest und JAR mit dem Parent-POM ab und kontrolliert die Jackson-Laufzeit. Jackson-Anmerkungen liegen weiterhin in `com.fasterxml.jackson.annotation`. Für Core und Databind ist nur die Laufzeit von Jackson 3 enthalten.

## Änderungen und Fehlerfälle

- Der Server nutzt `spring-boot-starter-webmvc` und die neuen Boot-Pakete für den Tomcat-Listener und den Formularfilter. Fehlerdetails bleiben mit `spring.web.error.include-message=never` deaktiviert. Zur Einordnung siehe den [Spring-Boot-Migrationsleitfaden](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide).
- Für die HTTP-Ausgabe und Integritätsberichte verwendet Jarbor den von Spring Boot konfigurierten JSON-Mapper. [JsonContractTest](../jarbor-server/src/test/java/dev/jarbor/operations/JsonContractTest.java) prüft ISO-Zeitangaben, die flache Repository-Darstellung und den Ausschluss vertraulicher Felder. Für die bestehenden gespeicherten Formate nutzt `Catalog.json` den Jackson-3-Builder mit Jackson-2-Standardwerten. [Spring Boot zu Jackson](https://docs.spring.io/spring-boot/reference/features/json.html)
- Die CLI behandelt fehlerhafte Antworten ohne Ausgabe ihres Inhalts. Beschädigte Worker-Nachrichten, Sicherungsindizes und Manifeste durchlaufen weiter die Fehlerbehandlung für Ein- und Ausgabe. Doppelte Felder und nachgestellte Daten bleiben bei den strikten Eingabeprüfungen unzulässig.
- Zwei Tests deckten geändertes Verhalten bei JSON-Werten auf. Die Artefaktprüfung weist Zahlen, null, Objekte und Wahrheitswerte als Eigenschaftstext zurück. OIDC akzeptiert die vorgesehene einzelne Audience auch in einem Array und lehnt unzulässige Typen ab.
- Die HTTP-Prüfung deckte einen Fehler bei Gruppen auf. Das JSON für eine neue Gruppe benötigt keine Revision. Beim Bearbeiten ist sie verpflichtend. Der Test prüft fehlende und veraltete Revisionen sowie Rechteentzug während eines Uploads. [Berechtigungstest](../qa/permissions.mjs) und [QS-Workflow](../.github/workflows/qa.yml) decken diesen Ablauf ab.

## Lokale Abnahme unter Windows

Nach Installation der Web-Abhängigkeiten mit `npm --prefix web ci` lässt sich der Build mit `mvn clean verify` und `python qa/modules.py` prüfen. Für diesen Lauf waren die Web-Abhängigkeiten bereits installiert. Die Integrationstests liefen mit Node.js 24 und isolierten PostgreSQL-17-Testdaten. Der lokale Testlauf hat die Einstellungen und Wartung vor den Repository-Tests geprüft.

| Prüfung | Ergebnis |
| --- | --- |
| Maven-Reaktor einschließlich TypeScript und Vite | 183 Tests, 0 Fehler, 0 übersprungen |
| Modulgrenzen, JAR, CLI-Start und Webdateien | 5 Module, 10 Serverpakete und 39 Webdateien |
| Suche und Remote-Cache | 2.500 Maven-Module ohne Duplikate über alle Ergebnisseiten und 100 HTTP-Prüfungen am lokalen Gegenserver |
| Maven-Auflösung | 21 Offline-Vergleiche mit Maven und 236 HTTP-Prüfungen bestanden |
| Auswirkungsanalyse | Rechteentzug, Projektfilter, Snapshot-Ersetzung und unveränderte Binärdaten bei PUT mit Formular-Content-Type bestanden |
| Berechtigungen, Artefaktvergleich und Eigenschaften | 155, 161 und 223 HTTP-Prüfungen bestanden |
| Sicherungen und Wiederherstellung | 108 HTTP-Antworten, 53 Objektprüfsummen und getrenntes Wiederherstellungsziel |
| Einstellungen und Wartung | Konfiguration über drei Starts, echter zeitgesteuerter Lauf und Neustart |
| HTTPS mit temporärem Zertifikat | Ersteinrichtung mit Admin-Sitzung, Cookie-Attribute, Administrationszugriff und Origin-Prüfung bestanden |
| Anmeldung mit lokalem OIDC-Testanbieter | 103 HTTP-Prüfungen und 11 Code-Austausche bestanden. Chrome und axe prüften die Anmeldeseite bei 320, 390 und 1440 Pixeln. |
| CLI und CI | 27 CLI-Prozesse, 29 HTTP-Prüfungen und 19 CI-Pflichtaufrufe bestanden. Kein Vergleich mit einem externen Artifactory-Server. |
| Webhooks und Release-Freigaben | 245 HTTP-Prüfungen, 14 signierte HTTPS-Übertragungen und 211 Prüfungen der Freigaben bestanden |
| Aufbewahrung | Grenzfälle für Alter und Anzahl der Abrufe sowie 95 Prüfungen für verwaiste Objekte bestanden |
| Signierter Test mit isolierter Instanz | Ausgangsversion und neuer Prüfer akzeptierten Installation und Update. Das Testartefakt hatte nach dem Neustart dieselbe SHA-256-Prüfsumme. |

Beim ersten OIDC-Lauf fehlte die Freigabe des lokalen Testanbieters. Der Wiederholungslauf verwendete ausschließlich in der isolierten Testinstanz `DEPOT_PRIVATE_HOSTS=localhost:18444`. Geprüft wurden auch ungültige Anmeldungen, das Löschen von Gruppen und der Entzug laufender Sitzungen.

Für den signierten Test wurden temporäre Schlüssel und minimale Testarchive verwendet. Die Tests haben weder einen produktiven Dienst aktualisiert noch einen echten Versionssprung auf Jarbor 4.0 durchgeführt. Ein nativer Linux-Lauf und eine Paketfreigabe stehen aus. Die GitHub-Actions-Matrix für Windows und Ubuntu wurde nicht ausgelöst.

SHA-256 von `target/depot.jar` bei dieser Prüfung ist `41977bce4577a601c3a47716bc6d7f5fe9fb0e00b98d0628a718565cf925a5bb`.
