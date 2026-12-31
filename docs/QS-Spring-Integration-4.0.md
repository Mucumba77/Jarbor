# Schritt 15 · Spring-Integration für Jarbor 4.0

## Ergebnis und Grenzen

Der Server integriert die vier noch offenen Komponenten der [Roadmap](Roadmap.md). Der geprüfte lokale Build trägt die Version 4.0.0 und hat SHA-256 `928542ea286a47f2822cfaea6325bbdc8418b6005d32089c6e68785632386d68`. Die [Archive aus Schritt 14](QS-4.0.0.md) enthalten den vorherigen Build. Paketbau, Installations- und Zielbetriebsabnahme sind vor Veröffentlichung für den neuen Stand zu wiederholen.

### Laufzeitkonfiguration

[DepotProperties](../jarbor-server/src/main/java/dev/jarbor/shared/DepotProperties.java) bündelt Datenverzeichnis, externe und private Hosts, private Gruppen, Proxys, Webhook-Ziele, Release-Repositories, gesperrte Lizenzen und maximales Alter der Prüfergebnisse in Tagen. Sieben Komponenten beziehen diese Werte über die typisierte Spring-Bindung. Listen sind unveränderlich. Der bisherige Schlüssel `depot.private` bleibt gültig.

Die Instanzkonfiguration löst weiterhin gesperrte Umgebungswerte, Einstellungsjournal und Standardwerte vor dem Binden auf. Das Datenverzeichnis entspricht der beim Start gesperrten Instanz. Benutzerdefinierte Spring-Argumente dürfen den Speicherpfad nicht abkoppeln. OIDC-Geheimnisse, TLS-Dateien, die frühe Wiederherstellung und Offline-Installationsprüfungen bleiben außerhalb dieses Datenobjekts.

### Eingabeprüfung

Jakarta Bean Validation prüft unter anderem die Grenzen für `scan-days` (1 bis 365), private Gruppen sowie Token-Anträge und neue Gruppen. Fachliche Prüfungen in den Diensten bleiben für direkte Aufrufe bestehen. Bei einem bindbaren, inhaltlich unvollständigen Antrag wird vor Ausgabe der Validierungsfehler die Administratorrolle geprüft. Der Test mit einem leeren Token-Antrag ergab zuerst 400 für ein Lesekonto. Nach Umstellung der Angabe für die Gültigkeitstage auf einen explizit erforderlichen, als `Integer` gebundenen Wert liefern Lesekonten 403 und Administratoren 400. Syntaxfehler im JSON können schon beim Einlesen mit 400 abgewiesen werden.

### Betriebsdaten

Actuator und Micrometer liefern die Messwerte für den HikariCP-Verbindungspool. Der [bestehende Admin-Export](Monitoring-API.md) übernimmt ausschließlich aggregierte Werte. Eine zusätzliche Prometheus-Registry ist dafür nicht erforderlich. Die Anwendung schließt die automatische Bereitstellung des Actuator-Managementkontexts und der JMX-Endpunkte aus. Der PostgreSQL-Integrationstest setzt zusätzlich die Freigabe aller Web-Endpunkte und einen eigenen dynamischen Managementport. Es entstehen weder ein MVC-Endpunkt-Mapping für Actuator noch ein weiterer Managementport. Die lokale HTTP-Suite prüft `/actuator`, `/actuator/health` und `/actuator/metrics` anonym und mit beiden Benutzerrollen.

### Qualitätssicherung

- Windows x64, Java 21, lokales PostgreSQL 17.12. `mvn -B -ntp "-Ppostgres-it,coverage" "-Djarbor.it.postgres=local" clean verify` bestand mit 271 regulären Tests und zwölf Integrationstests ohne Auslassungen.
- `python qa/coverage_gate.py` und `python qa/modules.py` bestanden. Im Server wurden 50,40 % der Zeilen und 38,66 % der Zweige von den Maven-Tests abgedeckt. Die zusätzlichen HTTP- und Datenbankläufe gehen in diese Messung nicht ein.
- `python qa/security.py core monitoring settings` bestand mit 939 HTTP-Prüfungen und 14 signierten HTTPS-Übertragungen. Davon entfielen 126 Prüfungen auf Monitoring und 132 auf die Konfiguration mit zwei Neustarts.
- `python qa/flyway.py` bestand einschließlich der JPA-Verträge, der Wiederherstellung der Formate 1 bis 6 und 116 Prüfungen zur Bereinigung verwaister Daten.
- Die [Stückliste](Jarbor-4.0-Schritt15.cdx.json) umfasst 117 eingebettete JARs, zwei zusätzliche Maven-Deskriptoren und fünf npm-Laufzeitpakete. Gegenüber dem ersten Kandidaten kamen zwölf externe Maven-Koordinaten hinzu. [OSV-Abgleich](QS-Spring-Integration-4.0-Abgleich.json) der 120 externen Koordinaten und npm audit ohne Treffer zum Prüfzeitpunkt.
- Die [SQL-Bestandsaufnahme](QS-Datenzugriffe-4.0.md) gilt weiter. Es wurden weder zusätzliche native Abfragen noch neue Datenbankschemata eingeführt.
