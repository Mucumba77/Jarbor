# Jarbor 4.0 · Betrieb und Wartung mit Hibernate und Spring Data JPA

Alle zehn Fachmodule verwenden jetzt Hibernate und Spring Data JPA. Das Betriebsmodul bildet zwölf vorhandene Tabellen mit zwölf Entitäten und zwölf Spring-Data-Repositories ab. Eine zusätzliche Flyway-Migration ist nicht erforderlich. Die Versionskennung bleibt für die laufenden Kompatibilitätsprüfungen bei 3.9.0.

## Daten und Zuständigkeiten

| Aufgabe | Tabellen | Verhalten |
| --- | --- | --- |
| [Speicher und Bereinigung](../jarbor-server/src/main/java/dev/jarbor/operations/Cleanup.java) | `storage_policy`, `orphan_observations` | Vorschau und Ausführung prüfen die Revision. Das Alter eines unbekannten Objekts zählt ab der ersten Beobachtung. Die logische Löschung wird vor dem Entfernen der Datei bestätigt. |
| [Wartungsübersicht](../jarbor-server/src/main/java/dev/jarbor/operations/Maintenance.java) | `maintenance_runs` | Die Übersicht kombiniert die drei Zeitpläne und die letzten 100 Läufe. Laufende Aufträge bleiben bei der Bereinigung der Historie erhalten. |
| [Integrität und Reparatur](../jarbor-server/src/main/java/dev/jarbor/operations/Integrity.java) | `integrity_plan`, `integrity_report`, `integrity_history` | Der Prüfplan wird nur für die erwartete Revision und Fälligkeit weitergeschaltet. Der Verlauf enthält bis zu 30 abgeschlossene Berichte. Vor der Reparatur werden die betroffenen Verweise erneut geprüft. |
| [Sicherungen](../jarbor-server/src/main/java/dev/jarbor/operations/Backups.java) | `backup_policy`, `backup_jobs`, `backup_files` | Termin und Auftrag werden gemeinsam gespeichert. Beim Start werden unterbrochene Aufträge erkannt. Eine wiederentdeckte Indexdatei kann die bekannte Prüfsumme nicht überschreiben. |
| [Monitoring](../jarbor-server/src/main/java/dev/jarbor/operations/Monitoring.java) | `monitor_policy`, `monitor_samples`, `monitor_alerts` | Parallele Auswertungen sperren die Richtlinie für die Dauer der Transaktion. Die Historie behält offene und die letzten 50 behobenen Vorfälle. Messwerte werden nach 30 Tagen bereinigt. |

## PostgreSQL und Transaktionen

Die [interne Persistenz](../jarbor-server/src/main/java/dev/jarbor/operations/internal/persistence) kombiniert abgeleitete Spring-Data-Methoden und Hibernate-Abfragen. Native Abfragen bleiben unter anderem für PostgreSQL-Sperren, JSONB-Berichte, Sammeloperationen, Zeitintervalle und den Inventarcursor erhalten. Die [Modulprüfung](../qa/modules.py) kontrolliert den kompilierten Code aller zehn Fachmodule auf direkte Abhängigkeiten von JDBC, Spring JDBC, dem PostgreSQL-Treiber und fremden internen Persistenzpaketen.

Die [Bestandsaufnahme](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/ArtifactInspectionQueries.java) liegt seit [Schritt 7](QS-Datenzugriffe-4.0.md) im Artefaktmodul. Sie verwendet eine eigene Hibernate-Session und einen PostgreSQL-Cursor mit `WITH HOLD`. Die erste Transaktion erstellt die geordnete Momentaufnahme. PostgreSQL kann sie bei Bedarf auf die Festplatte auslagern. Während der Dateiprüfung bleibt die Verbindung für den Cursor reserviert, die Transaktion ist beendet. Jarbor lädt jeweils bis zu 128 Objekte. Ein frühzeitiger Abbruch vor dem Commit löst einen Rollback aus. Nach dem Commit schließt der Dienst den Cursor auch bei Abbruch und Verarbeitungsfehlern.

Die [Archivverwaltung](../jarbor-server/src/main/java/dev/jarbor/operations/BackupArchive.java) verwendet für Zertifikatsreferenzen und PostgreSQL COPY dieselbe schreibgeschützte Transaktion mit `REPEATABLE_READ`. Der [COPY-Adapter](../jarbor-server/src/main/java/dev/jarbor/infrastructure/BackupData.java) greift beim Export über Hibernate auf die zugehörige Verbindung zu. Die isolierte Rücksicherung arbeitet auf einer eigenen Datenbank zwischen zwei Flyway-Schritten und akzeptiert nur die festgelegten Tabellen und Spalten der Formate 1 bis 6. Direkte JDBC-Zugriffe liegen ausschließlich in der Datenbankinfrastruktur für COPY, Migrationen und die nebenläufige Indexwartung.

## Qualitätssicherung

Getestet wurde lokal unter Windows mit Java 21 und PostgreSQL 17.12. Alle Serverläufe verwendeten separate Testdatenverzeichnisse. Linux, GitHub Actions und Browserprüfungen wurden in diesem Schritt nicht ausgeführt.

- `mvn clean verify` hat 190 Java-Tests ohne Fehler oder Auslassungen ausgeführt. Die Modulprüfung hat fünf Maven-Module, zehn Fachbereiche, die Datenbankinfrastruktur, 39 Web-Ressourcen, das JAR und die CLI geprüft. Die zwölf damals bekannten gegenseitigen Paketabhängigkeiten wurden in der [anschließenden Architekturabnahme](QS-Architektur-4.0.md) aufgelöst.
- Die [PostgreSQL-Prüfungen](../qa/flyway.py) umfassen die sechs Sicherungsformate sowie die Ablehnung einer falschen Speicherbindung, eines fehlenden Administrators, einer ungültigen Referenz und eines fehlenden Einrichtungsschritts.
- [BackupJpa](../qa/BackupJpa.java) prüft konkurrierende Zeitpläne, gemeinsame Transaktionen für Auftrag und Termin, Wiederanlauf, Prüfsummenbindung und die Beschränkung der Ansicht auf 100 Aufträge. [MonitoringJpa](../qa/MonitoringJpa.java) prüft die exklusive Richtliniensperre auf einer zweiten Verbindung, die optionale Konfiguration, Alarm- und Messhistorie sowie den Rollback.
- [OrphanRetention](../qa/OrphanRetention.java) umfasst 114 Prüfungen zur Speicherverwaltung einschließlich 501 Beobachtungen über zwei Stapel, paralleler Sperren, Haltefristen, einer gezielt fehlgeschlagenen Dateilöschung und des sicheren Wiederholungsversuchs.
- [IntegrityJpa](../qa/IntegrityJpa.java) prüft neben einem leeren Bestand 258 verschiedene Objekte, eine zwischenzeitliche Änderung, die Reihenfolge der Verweise und den Rollback bei Abbruch vor dem Commit und die Freigabe von Cursor und Hibernate-Session. Die Prüfung kontrolliert über `pg_stat_activity`, dass während der Verarbeitung des zweiten Blocks keine Datenbanktransaktion offen ist.

Die HTTP-Prüfungen verwenden die vorhandenen Skripte für [Sicherungen](../qa/backups.mjs), [Speicher](../qa/storage.mjs), [Integrität](../qa/integrity.mjs), [Prüfplan](../qa/integrity-plan.mjs), [Reparatur](../qa/repair.mjs), [Monitoring](../qa/monitoring.mjs), [Messverlauf](../qa/monitoring-history.mjs) und [Wartung](../qa/maintenance.mjs). Der [QS-Workflow](../.github/workflows/qa.yml) startet für die sechs Einzelprüfungen jeweils eine leere Instanz. Für den Messverlauf und die Wartungsübersicht prüft er zusätzlich den Neustart.

Im Wartungstest kollidierte ein Download mit der unmittelbar folgenden exklusiven Bereinigung. Der HTTP-Client hatte die Bytes bereits erhalten, während der Server noch die Abrufdiagnose schrieb. Der Test prüft deshalb nach beiden Bereinigungsschritten, dass die gemeinsam verwendete Datei unverändert abrufbar ist. Mit dieser Reihenfolge bestanden der Ausgangsstand und der JPA-Stand. Die Speichersperre und die Prüfungen für abgelehnte Anfragen blieben erhalten. Der JPA-Lauf umfasste zusätzlich eine echte zeitgesteuerte Bereinigung sowie die Begrenzung auf 100 Einträge nach 101 weiteren Durchläufen.

| HTTP-Suite | Geprüfte Antworten |
| --- | ---: |
| Sicherungen | 104 |
| Monitoring | 126 |
| Messverlauf mit Neustart | 98 |
| Wartungsübersicht mit Neustart und Zeitplan | 242 |
| Speicher | 234 |
| Integritätsprüfung | 215 |
| Prüfplan einschließlich automatischem Start | 185 |
| Reparatur | 123 |
| **Summe** | **1.327** |

Die Summe enthält je Suite einen erfolgreichen JPA-Lauf. Die ersten vier Suiten liefen während der Umstellung, die letzten vier nach der abschließenden Änderung am Cursorabbruch. Vergleichsläufe mit dem vorherigen JAR und wiederholte Prüfungen sind nicht mitgezählt. Die Zähler umfassen auch Statusabfragen während laufender Aufträge und können je nach Laufzeit variieren.

Beim separaten [Wiederanlauftest](../qa/webhook-recovery.mjs) mit dem abschließenden Build wurde ein ausstehendes Ereignis nach dem Neustart zugestellt. Nach der Rücksicherung blieb das Ziel bis zur manuellen Aktivierung pausiert. Ereignis-ID, Signaturprüfung, freigegebene Datei und die ursprünglichen Prüfnachweise stimmten.
