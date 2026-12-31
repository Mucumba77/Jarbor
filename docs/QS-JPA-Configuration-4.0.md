# Jarbor 4.0 · Konfiguration mit Hibernate und Spring Data JPA

Mit `dev.jarbor.configuration` verwenden neun der zehn Fachbereiche des Servers JPA. Das Betriebsmodul steht noch aus. Die HTTP-Schnittstellen, die vorhandenen Dateien und das PostgreSQL-Schema bleiben unverändert.

## Welche Daten wo liegen

Die einzige eigene Tabelle der Konfiguration ist `depot_setup`. Die [Hibernate-Entität](../jarbor-server/src/main/java/dev/jarbor/configuration/internal/persistence/SetupEntity.java) ist unveränderlich. Das [Spring-Data-Repository](../jarbor-server/src/main/java/dev/jarbor/configuration/internal/persistence/SetupStore.java) bietet ausschließlich eine Abfrage des Einrichtungsschritts an. Fehlt der Eintrag `repositories`, bricht die Abfrage der Konfigurationsreferenzen vor dem Laden weiterer Daten ab. Im laufenden Server werden keine Einrichtungsdaten nachgetragen.

[InstanceConfig](../jarbor-server/src/main/java/dev/jarbor/configuration/InstanceConfig.java) liest das lokale Journal `settings.json` mit bis zu 25 Revisionen vor dem Start der Datenbank. Die Vorrangregeln für Umgebungsvariablen, TLS-Dateien und aktive oder zum Neustart vorgemerkte Werte bleiben erhalten. Das Journal ist weiterhin separat zu sichern.

## Anzeige, Vorschau und Übernahme

[SettingsReferences](../jarbor-server/src/main/java/dev/jarbor/configuration/SettingsReferences.java) liest die nötigen Felder über die öffentlichen JPA-gestützten Schnittstellen der Identitäts-, Repository- und Webhook-Verwaltung. Für die Referenzdaten der Anzeige benötigt Jarbor drei Abfragen für Einrichtungsstand, Gruppen und Freigabeziele. Für die vollständige Prüfung kommen fünf Abfragen für Zertifikatsprofile, Proxys und Zieladressen hinzu. Die Projektionen enthalten keine Passwörter oder Signaturschlüssel. Sie berücksichtigen auch deaktivierte Quellen und pausierte Webhooks.

Bei Anzeige und Vorschau verwenden die Referenzabfragen jeweils eine schreibgeschützte Transaktion mit `REPEATABLE_READ`. Bei der Übernahme prüft [Settings](../jarbor-server/src/main/java/dev/jarbor/configuration/Settings.java) die Referenzen erneut in der bestehenden administrativen Transaktion mit deren Isolation. Ein zwischenzeitlich benötigtes Zertifikat kann die Übernahme einer älteren Vorschau verhindern. Die Prüfung reserviert keine Ziele bis zum nächsten Neustart.

Jarbor bereitet die Antwort vor dem atomaren Austausch der Datei vor. Schlägt die Prüfung des Dateistands fehl, wird der Audit-Eintrag zurückgerollt. Dateisystem und PostgreSQL haben keinen gemeinsamen Commit. Ein Datenbankfehler nach erfolgreichem Dateiaustausch kann daher weiterhin zu einem fehlenden Audit-Eintrag führen.

## Technische Datenbankzugriffe

Das Konfigurationspaket hat keine direkte JDBC-Abhängigkeit. Die technischen Datenbankaufgaben liegen im Modul `dev.jarbor.infrastructure`.

- [DatabaseMigrations](../jarbor-server/src/main/java/dev/jarbor/infrastructure/database/DatabaseMigrations.java) prüft den Datenbestand vor dem Hibernate-Start und steuert die Flyway-Schritte der isolierten Rücksicherung. [BackupData](../jarbor-server/src/main/java/dev/jarbor/infrastructure/BackupData.java) prüft den Einrichtungsschritt vor dem Commit des Offline-Imports.
- [SearchIndexes](../jarbor-server/src/main/java/dev/jarbor/infrastructure/database/SearchIndexes.java) installiert oder erneuert die optionalen Suchindizes außerhalb einer Datenbanktransaktion. Bei externem PostgreSQL bleibt die Installation von `pg_trgm` dem Betreiber überlassen.

## Qualitätssicherung

Getestet wurde der lokale Entwicklungsstand mit der Versionskennung 3.9.0 unter Windows, Java 21 und PostgreSQL 17.12. Linux, GitHub Actions und Browserprüfungen waren in diesem Schritt nicht Teil des Laufs.

- `mvn clean verify` hat 188 Java-Tests ohne Fehler oder Auslassungen ausgeführt. Die [Modulprüfung](../qa/modules.py) prüft den kompilierten Code auf direkte JDBC-Zugriffe und fremde interne Persistenzklassen. Bei dieser Prüfung umfasste die Datenbankinfrastruktur zwei Klassen. Seit der [Umstellung des Betriebsmoduls](QS-JPA-Operations-4.0.md) gehört auch `BackupData` dazu. Das ausführbare JAR, die fünf Maven-Module, 39 Web-Ressourcen und die CLI wurden geprüft.
- [ConfigurationJpa](../qa/ConfigurationJpa.java) prüft im isolierten PostgreSQL-Cluster den exakten Einrichtungsschritt, die Reihenfolge der Gruppen und Freigabeziele, deaktivierte Quellen, pausierte Webhooks und den Rollback. Hibernate hat für Anzeige und Prüfung drei beziehungsweise acht Anweisungen ausgeführt und dabei keine vollständigen Entitäten geladen.
- [FlywayMigration](../qa/FlywayMigration.java) prüft die Ablehnung eines fehlenden Einrichtungsschritts vor der Übernahme eines 3.9-Schemas sowie mit Baseline und regulärer Migrationshistorie. Der [Indextest](../qa/SearchIndexesTest.java) hat bei externer Datenbankkonfiguration einen gültigen Suchindex zweimal geprüft. Beim zweiten Durchlauf blieben der Index und die installierten Erweiterungen unverändert.
- [FlywayRestore](../qa/FlywayRestore.java) hat den Einrichtungsnachweis aller sechs Archivformate und vier Fehlerfälle geprüft. Ein Archiv mit einem falschen Einrichtungsschritt wurde vor dem Commit abgewiesen. Nach dem Neustart der Testdatenbank war das importierte Konto nicht vorhanden.
- Die [Konfigurationstests](../qa/settings.mjs) bestanden mit jeweils 132 HTTP-Prüfungen auf dem neuen Stand und beim Wechsel vom vorherigen zum neuen JAR im selben isolierten Datenverzeichnis. Beide Läufe umfassten zwei Neustarts. Geprüft wurden unter anderem ungeeignete Freigabeziele, unbekannte OIDC-Gruppen, nachträglich benötigte Zertifikate und Webhook-Hosts, der Dateikonflikt nach dem Audit-Schreibzugriff sowie unveränderte Historie und Audit-Daten bei Ablehnung.
- Der [Wiederanlauftest](../qa/webhook-recovery.mjs) hat eine Sicherung über die laufende Anwendung erstellt und wiederhergestellt. Das Ziel blieb nach dem Restore bis zur Aktivierung pausiert. Die Zustellung verwendete dieselbe Ereignis-ID und eine gültige Signatur. Prüfstände, freigegebene Datei und Nachweis blieben erhalten.
