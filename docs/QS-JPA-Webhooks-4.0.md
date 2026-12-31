# Jarbor 4.0 · Webhooks mit Hibernate und Spring Data JPA

Mit `dev.jarbor.webhooks` verwenden acht der zehn Serverbereiche JPA. Das Modul verwaltet die bestehenden Tabellen `webhooks` und `webhook_events`. HTTP-Verträge, Signaturformat, verschlüsselte Zugangsdaten und Sicherungsformate bleiben erhalten. Es ist keine neue Flyway-Migration erforderlich.

## Verwaltung und Zustellung

- Der [Controller](../jarbor-server/src/main/java/dev/jarbor/webhooks/WebhookController.java) prüft Administratorrechte und Ziele. Änderungen und Audit-Einträge gehören zur selben Transaktion. Das [Ziel-Repository](../jarbor-server/src/main/java/dev/jarbor/webhooks/internal/persistence/WebhookStore.java) serialisiert die Prüfung des Limits von 20 Zielen und die Anlage. Die Übersicht liest auch Ziele ohne Ereignisse und bis zu 50 aktuelle Zustellungen je Ziel in einer HQL-Abfrage. Weder Schlüssel noch Nutzdaten oder Reservierungskennungen sind Teil dieser Projektion.
- Der [synchrone Listener](../jarbor-server/src/main/java/dev/jarbor/webhooks/Webhooks.java) benötigt eine laufende Upload-Transaktion. Er vergleicht den bisher gespeicherten SHA-256-Wert und sperrt die betroffenen Ziele in fester Reihenfolge gegen Änderungen. Ein Rollback verwirft Artefakt und Auftrag gemeinsam.
- Das [Ereignis-Repository](../jarbor-server/src/main/java/dev/jarbor/webhooks/internal/persistence/EventStore.java) reserviert einen Auftrag für 60 Sekunden. Der [Sender](../jarbor-server/src/main/java/dev/jarbor/webhooks/WebhookSender.java) führt die HTTPS-Anfrage zwischen zwei kurzen Datenbanktransaktionen aus. Ein Ergebnis gilt nur mit der aktuellen Reservierungskennung. Nach einem Prozessabbruch kann ein bereits empfangenes Ereignis erneut eintreffen. Empfänger sollten anhand von `X-Jarbor-Event-Id` doppelte Verarbeitung vermeiden.
- Bei vorübergehenden Fehlern folgen nach 5 und 30 Sekunden weitere Versuche. Eine manuelle Wiederholung übernimmt ID und gespeicherte Nutzdaten. Ereignisse ab einem Alter von 30 Tagen sind von der Anzeige, der Zustellung und der Wiederholung ausgeschlossen. Der Bereinigungslauf entfernt sie.

## Grenzen des Datenzugriffs

Die beiden Spring-Data-Repositories bündeln fünf native PostgreSQL-Abfragen für die Tabellensperre, die Bearbeitung eines Ziels, die Auswahl und Sperrung der Ziele beim Upload, die Suche nach fälligen Zielen in aktiven Repositories und die atomare Reservierung mit `SKIP LOCKED` und `UPDATE … RETURNING`. Die übrigen Abfragen verwenden Hibernate oder abgeleitete Spring-Data-Methoden.

Über [WebhookReferences](../jarbor-server/src/main/java/dev/jarbor/configuration/WebhookReferences.java) prüfen Start, Konfiguration und Sicherung auch pausierte Ziele und deren Zertifikatsprofile. Außerhalb des Moduls bleiben die atomare Referenzprüfung beim Löschen eines Repositorys und die technische Sicherung und Wiederherstellung per PostgreSQL bestehen. Die Rücksicherung pausiert alle Ziele und gibt laufende Reservierungen wieder frei.

## Qualitätssicherung

Geprüft wurde der lokale Entwicklungsstand mit der Versionskennung 3.9.0 unter Windows, Java 21 und PostgreSQL 17.12. Linux, GitHub Actions und Browserprüfungen wurden in diesem Schritt nicht ausgeführt.

- `mvn clean verify` hat 188 Java-Tests ohne Fehler oder übersprungene Tests ausgeführt. Die [Modulprüfung](../qa/modules.py) umfasst jetzt die Webhooks und verhindert dort direkte JDBC-Abhängigkeiten sowie Zugriffe anderer Pakete auf die interne Persistenz. Der Pakettest hat fünf Maven-Module, zehn Serverpakete, die CLI und 39 Web-Ressourcen geprüft.
- [Flyway und JPA](../qa/flyway.py) haben Migration, Wiederanlauf und die Rücksicherung der Formate 1 bis 6 geprüft. Die [Webhook-Tests](../qa/WebhookJpa.java) verwenden zwei PostgreSQL-Verbindungen für Sperren und konkurrierende Sender. Sie prüfen außerdem den synchronen Listener, den gemeinsamen Rollback mit einem Artefakt, den Abfrageaufwand der Historie, die 30-Tage-Grenze auf die Mikrosekunde und die Ablehnung verspäteter Ergebnisse.
- Der [lokale HTTPS-Test](../qa/integrations.mjs) hat vor der Umstellung 252 und anschließend mit dem zusätzlichen Grenztest 296 HTTP-Prüfungen bestanden, jeweils mit 14 signierten Zustellungen. Bei 19 vorhandenen Zielen lieferten zwei parallele Anlagen einmal HTTP 201 und einmal HTTP 409. Auch Pausen, identische Uploads, Prüfsummen-Deployments, Snapshot-Ersetzung, Weiterleitungen, Wiederholungen und die Sichtbarkeit der Audit-Einträge wurden geprüft.
- Die [Systemkonfiguration](../qa/settings.mjs) bestand 108 HTTP-Prüfungen in drei Phasen mit zwei Neustarts.
- Der [Wiederanlauftest](../qa/webhook-recovery.mjs) hat die ausstehende Zustellung nach einem Serverneustart mit unveränderten Nutzdaten bestätigt. Nach Rücksicherung blieb das Ziel pausiert. Erst das manuelle Aktivieren führte zur erneuten Zustellung mit gleicher Ereignis-ID und gültiger Signatur. Die freigegebene Datei und die zugehörigen Prüf- und Freigabenachweise blieben erhalten.
