# Jarbor 4.0 · Transaktionen und Audit

[Architekturabnahme](QS-Architektur-4.0.md) · [Fehlernachweise aus Schritt 4](QS-Servicearchitektur-4.0.md) · [PostgreSQL-Testaufbau](QS-PostgreSQL-4.0.md)

## Schritt 5 · Ergebnis

Die drei in Schritt 4 reproduzierten Inkonsistenzen sind behoben. Die Korrekturen benötigen keine neue Flyway-Migration. Das Format von `settings.json`, die bisherigen Auditpfade und die Sicherungsformate bleiben erhalten.

| Versuch mit abgelehntem Audit-Commit | Bisher | Jetzt |
| --- | --- | --- |
| Einstellung von 30 auf 12 Tage ändern | HTTP 500, gespeicherter Wert 12 | HTTP 500, weiterhin 30, unveränderte Revision und Historie. Eine frische Vorschau kann anschließend erfolgreich gespeichert werden. |
| Sicherung anlegen | Status `success` ohne Audit | HTTP 202 bestätigt die Annahme. Bis zum gemeinsamen Commit bleibt der Auftrag `running`. Danach gibt es einen Erfolg, ein Archiv und ein Ereignis. |
| Manuelle Bereinigung | HTTP 500, Status `success` ohne Audit | HTTP 503 bei noch unbestätigtem Abschluss. Der Lauf bleibt `running` und wird nach erfolgreicher Wiederholung genau einmal mit Audit abgeschlossen. |
| Repository anlegen, Kontrollversuch | Gemeinsamer Rollback | Weiterhin kein Repository und kein Ereignis nach dem Fehler. |

## Einstellungen

[Settings](../jarbor-server/src/main/java/dev/jarbor/configuration/Settings.java) liest die Anfrage und verbraucht das sitzungsgebundene Ticket vor der Transaktion. [SettingsCommit](../jarbor-server/src/main/java/dev/jarbor/configuration/SettingsCommit.java) hält die lokale Sperre bis nach dem Commit und dem Dateiaustausch. Innerhalb der Transaktion prüft der Dienst Administratorrechte, Ablaufzeit, Revision, Zertifikate und aktuelle Referenzen. Der bestehende Einrichtungseintrag `repositories` dient als gemeinsame Zeilensperre für Schreiben und Wiederanlauf.

1. [InstanceConfig](../jarbor-server/src/main/java/dev/jarbor/configuration/InstanceConfig.java) schreibt das vollständige Journal in eine private Datei, synchronisiert den Dateiinhalt und benennt die Datei atomisch in eine vorbereitete Revision um. Der Dateiname enthält die SHA-256-Prüfsummen des bisherigen und des vorbereiteten Journals. Beim ersten Speichern steht `none` für die fehlende Vorgängerdatei.
2. Die Transaktion speichert das Ereignis `SETTINGS` mit der Revisions-ID als Pfad. Erst nach dem Commit ersetzt die vorbereitete Datei atomisch `settings.json`. Die laufende Instanz zeigt die Änderung wie bisher als vorgemerkt. Aktiv wird sie beim Dienstneustart.
3. Bei unklarer Commit-Antwort wartet eine frische Transaktion auf dieselbe Sperre. Unter `READ COMMITTED` prüft eine anschließende Abfrage das Ereignis mit Revision und Akteur. Eine bestätigte Revision wird veröffentlicht. Bei nachgewiesen fehlendem Beleg wird nur die vorbereitete Datei entfernt. Die vorherige Datei und der Kandidat werden vor und nach der Abfrage auf Änderungen geprüft.
4. Überlebt eine vorbereitete Revision einen Prozessabbruch, prüft [SettingsRecovery](../jarbor-server/src/main/java/dev/jarbor/configuration/internal/persistence/SettingsRecovery.java) sie unter der Instanzsperre vor dem Laden der wirksamen Konfiguration. Der dafür gestartete Spring-Kontext lädt nur Datenquelle, JPA und Transaktionssteuerung. Bei lokalem PostgreSQL muss der bisherige Cluster vorhanden sein. Die Prüfung gleicht die Speicher-ID von Datenbank und Objektablage ab. Unklare Datenbankzuordnung, widersprüchliche Dateien oder mehrere Kandidaten stoppen den automatischen Abgleich.

Dateisystem und PostgreSQL bleiben getrennte Speichersysteme. Ein Dateifehler nach dem Commit kann die Veröffentlichung verzögern. In diesem Fall müssen die vorbereitete Datei, die bisherige Konfiguration und die zugehörige Datenbank zusammen erhalten bleiben. Die Prüfsummen erkennen Dateiänderungen und ersetzen keine Zugriffskontrolle. Eine logische Rücksicherung enthält keine lokale Konfiguration.

## Sicherung und Bereinigung

[Backups](../jarbor-server/src/main/java/dev/jarbor/operations/Backups.java) und [Cleanup](../jarbor-server/src/main/java/dev/jarbor/operations/Cleanup.java) verwenden jeweils eine [JobCompletion](../jarbor-server/src/main/java/dev/jarbor/operations/JobCompletion.java). Der Statuswechsel betrifft ausschließlich einen noch laufenden Auftrag. Nur bei geändertem Status wird das erforderliche Audit geschrieben. Dadurch bleibt die Wiederholung auch dann eindeutig, wenn PostgreSQL bereits bestätigt hat und die Antwort verloren geht.

- Pro Abschluss gibt es bis zu drei unmittelbare Versuche mit jeweils eigener Transaktion. Danach wird der ausstehende Abschluss alle zehn Sekunden erneut versucht. Je Arbeitsart wartet höchstens ein Abschluss. Neue manuelle Aufträge dieser Arbeitsart werden währenddessen abgewiesen.
- Archivierung, Prüfung, Wiederherstellung und Dateilöschung werden beim erneuten Abschluss nicht aufgerufen. Ein vorhandener Archiveintrag ist vom Auftragsstatus getrennt. Eine bereits gelöschte Datei lässt sich durch den Rollback des Abschlusses nicht zurückholen.
- Nach einem Prozessabbruch kennzeichnet der Dienst verbleibende laufende Aufträge mit einem Audit-Eintrag als unterbrochen und fehlgeschlagen. Die Nacherfassung rekonstruiert keinen Erfolg aus vorhandenen Dateien. Automatische Bereinigungen ohne Tätigkeit bleiben im normalen Abschluss wie bisher ohne zusätzliches Ereignis.

## QS und Grenzen

- [ServiceBoundaryIT](../jarbor-server/src/test/java/dev/jarbor/ServiceBoundaryIT.java) löst in einem privaten PostgreSQL-Cluster gezielte Fehler durch einen bis zum Commit aufgeschobenen Trigger aus. Geprüft werden HTTP-Antworten, Datenbankzustand, Anzahl der Ereignisse, erneutes Laden, Wiederholung und der vorbereitete Dateizustand nach erfolgreichem Commit.
- [InstanceConfigTest](../jarbor-server/src/test/java/dev/jarbor/configuration/InstanceConfigTest.java) und [SettingsCommitTest](../jarbor-server/src/test/java/dev/jarbor/configuration/SettingsCommitTest.java) prüfen unter anderem externe Änderungen, verlorene Bestätigungen, unklare Datenbankzuordnung und Schutz vor einem leeren Ersatzcluster.
- [JobCompletionTest](../jarbor-server/src/test/java/dev/jarbor/operations/JobCompletionTest.java) prüft unter anderem die Wiederaufnahme nach Fehlern, ausbleibende Doppelbuchungen und die einmalige Ausführung der Dateioperationen. Die Unterbrechung einer Sicherung wird hier mit Testdoubles simuliert.
- Windows, Java 21 und PostgreSQL 17.12. Der vollständige Maven-Lauf mit `-Ppostgres-it "-Djarbor.it.postgres=local" verify` umfasste 224 reguläre Java-Tests und acht Integrationstests. [Modulprüfung](../qa/modules.py), [Flyway-QS](../qa/flyway.py) mit sechs Sicherungsformaten und 114 Aufbewahrungsprüfungen sowie [132 HTTP-Prüfungen](../qa/settings.mjs) mit zwei Dienstneustarts bestanden. Beim ersten Neustart lag der bestätigte Kandidat neben dem vorherigen Journal. Der Zustand wurde bei gestopptem Dienst hergestellt.
- Kein Stromausfalltest, kein Linux- oder Docker-Lauf. Ein separates, statisch erkanntes Risiko betrifft den **Start** einer Sicherung. Geht die Bestätigung bereits beim Eintragen des Auftrags verloren, kann der Hintergrundprozess ausbleiben und der Auftrag bis zum Neustart offen bleiben. Dieser Fall wurde nicht reproduziert. Die hier geprüften Wiederholungen betreffen den Abschluss.
