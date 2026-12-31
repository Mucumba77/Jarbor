# Jarbor 4.0 · Hibernate und verbleibende SQL-Abfragen

## Schritt 16 · Prüfung und Umstellung

Der Ausgangsstand aus [Schritt 13](QS-Datenzugriffe-4.0.md) enthält 29 native Spring-Data-Annotationen und acht direkte Aufrufe über JPA oder Hibernate. Zusätzlich setzen elf Criteria-Ausdrücke SQL-Fragmente ein. Die 48 Zeilen zählen Aufrufstellen im Quelltext. Mehrere dynamische Abfragen können dieselbe Stelle nutzen. Die Reihenfolge mehrfach vorkommender Methoden folgt dem Quelltext. [QueryBoundaryTest](../jarbor-server/src/test/java/dev/jarbor/QueryBoundaryTest.java) zählt die Stellen in den Fachmodulen. Flyway, technische Datenbankinfrastruktur, Installer und einzelne Datenbankfunktionen innerhalb von HQL sind separat zu betrachten.

| Kategorie | Ausgangsstand | Auf Hibernate umgestellt | Verblieben |
| --- | ---: | ---: | ---: |
| Native Repository-Methoden | 29 | 10 | 19 |
| Direkte Aufrufe über JPA und Hibernate | 8 | 0 | 8 |
| Criteria-SQL-Fragmente | 11 | 4 | 7 |
| **Summe** | **48** | **14** | **34** |

Die Tabellen unterscheiden die Entscheidung je Stelle vom erwarteten Verhalten. Die genannten Prüfkriterien sind kein Nachweis für jeden denkbaren Grenzfall. HQL und Criteria übernehmen nun die Abfragestruktur und Typbindung. Funktionen wie `nextval`, `unnest` und `jsonb_extract_path_text` setzen weiterhin PostgreSQL voraus. Die Migration ändert weder das Schema noch die öffentlichen Schnittstellen.

**Zeitfenster F08 und F11.** Bei einem Versuch mit `currentInstant()` und `subtractDuration` erzeugte Hibernate 7.4.18.Final auf PostgreSQL 17.12 `cast(localtimestamp+(-60)*interval '1 minute' as timestamp)`. Die lokale Stunde kommt bei der Herbstumstellung zweimal vor. In der Projektion des Kalendertagsversuchs wurde für den 2. März 2026 in Berlin 12 Uhr UTC statt 11 Uhr UTC gelesen. Beide Versuche wurden zurückgenommen. Die typisierten Kriterien für das Feld `time` verwenden weiter `current_timestamp` und `make_interval`. Die [QS der Abrufhistorie](../qa/RetrievalRetention.java) setzt im isolierten Test den Transaktionszeitpunkt auf feste Werte im März und Oktober und prüft die tatsächliche Abfrage mit Mikrosekundengrenzen.

### Native Repository-Methoden

| Nr. | Methode | Erwartetes Verhalten | Entscheidung und Begründung |
| --- | --- | --- | --- |
| A01 | `ArtifactRetentionStore.remember` | Nur fällige Papierkorbeinträge im gewählten Repository berücksichtigen. Ersten Release-Hash bewahren, für Snapshots und Maven-Metadaten keinen Hash sperren. | HQL · INSERT SELECT mit derselben Frist wie bei der Löschung, regulärem Ausdruck und Konfliktbehandlung. |
| A02 | `ArtifactStore.publish` | Zwei parallele Veröffentlichungen dürfen unveränderliche Inhalte nicht überschreiben. Gleiche Bytes behalten Eigenschaften. Neue Bytes setzen Eigenschaften und Revision zurück. | HQL · Bedingtes Upsert in einer Anweisung. Die Standardwerte der vorgeschlagenen Zeile liefern leere Eigenschaften, neue Revision und Erstellungszeit. |
| A03 | `ArtifactStore.accepts` | Beleg muss zu Repository, Pfad, Akteur, Mindestzeit, Algorithmus und Wert passen. | Nativ · Gebundene JSONB-Suche beibehalten, keinen vollständigen Belegbestand laden. |
| A04 | `ArtifactStore.remember` | Neuesten Beleg voranstellen, Altersgrenze und maximal 32 Positionen einhalten. | Nativ · Atomare JSONB-Aktualisierung behalten. Parallelität und 33. Beleg prüfen. |
| A05 | `MavenIndexPersistence.updateMissing` | Nur noch fehlende Koordinaten der passenden Pfade ergänzen. Gleichzeitige Veröffentlichung gewinnt. | Nativ · JSONB-Sammelaktualisierung behalten. Wiederanlauf desselben Stapels prüfen. |
| A06 | `UsageStore.indexBatch` | Nur passenden Hash und passende Größe mit fehlendem Indexzustand oder Format bearbeiten. Format 2 schreiben. | Nativ · Gemeinsames Update mit Zustandsprüfung behalten. Zwischenzeitlich ersetzte POM testen. |
| A07 | `ReleaseStore.lockForUpdate` | Auch konkurrierende erste Prüfungen ohne vorhandene Zeile serialisieren. | Nativ · Tabellensperre behalten. Mit zwei Transaktionen prüfen. |
| A08 | `ReleaseStore.lockForApproval` | Mehrere Freigaben dürfen gleichzeitig lesen. Änderungen der Prüfung müssen warten. | Nativ · Geteilte Tabellensperre behalten. Warteverhalten gegen A07 prüfen. |
| A09 | `ReleaseStore.proof` | Je erfolgreichen Vorgang einen vollständigen Freigabebeleg anfügen. Beim Rollback bleibt kein Beleg. | Nativ · Insert behalten. Vor Entity-Mapping belastbare Zeilenidentität per Migration schaffen. |
| A10 | `SetupStore.lockStep` | Vor dem Lesen des Commit-Belegs auf den laufenden Schreiber für den Schritt repositories warten. | Nativ · Exaktes FOR UPDATE beibehalten. Commit und Rollback im isolierten Wiederanlauf prüfen. |
| A11 | `AccountStore.lockChanges` | Gleichzeitige Änderungen auch für noch fehlende Konten serialisieren. | Nativ · Exklusive Änderungssperre auf Tabellenebene behalten. |
| A12 | `AccountStore.lockPublication` | Parallel veröffentlichen können. Kontoänderungen müssen bis zum Abschluss der Veröffentlichung warten. | Nativ · Geteilte Tabellensperre gegen A11 testen und behalten. |
| A13 | `GroupStore.nextRevision` | Globale Revision auch nach Löschen und Neuanlegen sowie bei Konkurrenz eindeutig halten. Lücken sind zulässig. | HQL · Typisierter Aufruf von nextval. Die gemeinsame PostgreSQL-Sequenz bleibt erhalten. |
| A14 | `OidcLoginStore.session` | Aktuelle Berechtigungen und Prinzipal gemeinsam lesen. Sitzung ohne Rechte erhalten, abgelaufene Sitzung nach Datenbankuhr ausschließen. | Nativ · Linken Join, Gruppenabgleich und fortlaufende Datenbankuhr behalten. Ablauf innerhalb einer Transaktion testen. |
| A15 | `IntegrityHistoryStore.archive` | Bei wiederholter ID nur einen Bericht anlegen. Reihenfolge von der Datenbank vergeben lassen. | HQL · JSON-Parameter über das Entity-Mapping binden. Wiederholte Archivierung bleibt wirkungslos. |
| A16 | `IntegrityHistoryStore.summaries` | Neueste Berichte zuerst. Nur Zusammenfassung samt großen Zählern und Zeitfeldern lesen, keine einzelnen Fundpfade. | HQL · Typisierte Projektion der Zusammenfassung direkt aus JSONB. |
| A17 | `IntegrityReportStore.store` | Ersten Bericht anlegen, danach genau die Einzelzeile samt Planungskennzeichen ersetzen. | HQL · Einfügen und Ersetzen des aktuellen JSONB-Berichts über dieselbe Anweisung. |
| A18 | `MaintenanceStore.interruptCleanup` | Nur laufende Bereinigungen auf fehlgeschlagen setzen und genau deren IDs und Planungskennzeichen zurückgeben. | Nativ · UPDATE RETURNING behalten. Beim zweiten Start darf kein Auftrag erneut gemeldet werden. |
| A19 | `MaintenanceStore.runs` | Wartung, Sicherung und Integritätsprüfung mit öffentlicher Kurzfassung gemeinsam sortieren, bei Zeitgleichheit nach ID, insgesamt höchstens 100. | Nativ · Mengenabfrage beibehalten. Laufende Prüfungen und gemischte Historie über 100 Einträge testen. |
| A20 | `MonitorSampleStore.history` | Start und Ende einschließen, Sekundenbruchteile richtig zuordnen, Stichproben zählen und Spitzenwerte je Zeitintervall liefern. | HQL · Gruppierung nach Epoch-Zeit mit unveränderten Intervallgrenzen. |
| A21 | `ObservationStore.observeBatch` | Neue Hashes mit Datenbankzeit erfassen. Bereits beobachtete Objekte einschließlich Trigger-Einträgen behalten ihren ersten Zeitpunkt. | HQL · Gebundenes String-Array mit unnest statt Serialisierung zu JSON. Vorhandene Zeitstempel erhalten. |
| A22 | `RepositoryStore.routes` | Routen nach Schlüssel sortieren. Zugangsdaten, Proxy, Zertifikat und Verbindungsdetails bereits in der Datenbank ausschließen. | Nativ · Geschützte JSONB-Projektion behalten. Keine vollständige Entity für die nachträgliche Filterung laden. |
| A23 | `RepositoryStore.certificates` | Nur unterschiedliche, vorhandene und nicht leere Zertifikatsnamen liefern. | HQL · Nur das Zertifikatsfeld über jsonb_extract_path_text lesen. |
| A24 | `RepositoryStore.proxies` | Nur unterschiedliche, vorhandene und nicht leere Proxy-Namen liefern. | HQL · Nur das Proxyfeld über jsonb_extract_path_text lesen. |
| A25 | `RepositoryStore.lockCatalog` | Parallele Gruppenänderungen und Einfügen neuer Schlüssel serialisieren. | Nativ · Tabellensperre behalten. Konkurrierende Mitgliedschaftsänderungen testen. |
| A26 | `RepositoryStore.lockExclusive` | Nur bei passender Instanz und Revision sperren. Auch konkurrierendes KEY SHARE bei Fremdschlüsseln muss warten. | Nativ · FOR UPDATE behalten. Ein schwächeres NO KEY UPDATE genügt nicht. |
| A27 | `EventStore.claim` | Ein fälliges Ereignis für das aktive Ziel reservieren. Gesperrte Zeilen überspringen, Alter unter 30 Tagen, Lease 60 Sekunden ab Anweisungsbeginn. | Nativ · SKIP LOCKED und RETURNING gemeinsam behalten. Zwei Worker und lange Wartezeit vor Reservierung testen. |
| A28 | `WebhookStore.lockCreation` | Maximal 20 Ziele auch bei gleichzeitiger Anlage garantieren. | Nativ · Tabellensperre behalten. Zwei Transaktionen mit 19 vorhandenen Zielen prüfen. |
| A29 | `WebhookStore.lock` | Ziel exklusiv lesen. Nur Repository, Aktivstatus und URL liefern. Fehlendes Ziel bleibt leer. | Nativ · Schmale FOR-UPDATE-Projektion beibehalten. Gegen parallele Änderung und Löschung testen. |

### Direkte Aufrufe über JPA und Hibernate

| Nr. | Methode | Erwartetes Verhalten | Entscheidung und Begründung |
| --- | --- | --- | --- |
| D01 | `ArtifactNative.rows` | Gebundene Parameter den richtigen Positionen zuordnen. Tupel, Rechtefilter, Sortierung und Seitengrenzen erhalten. | Nativ · Gemeinsamer Einstieg für dynamische CTEs, DISTINCT ON und Rangfolgen. Einzelne Aufrufer müssen zusammen mit ihren Sichtbarkeitsfiltern geprüft werden. |
| D02 | `ArtifactNative.stream` | Ergebnisse mit vorgegebener Abrufgröße verarbeiten. Auch bei frühem Ende Ressourcen freigeben. | Nativ · Datenstrom behalten. Speicherverbrauch und Verbindungsrückgabe bei großen Mengen prüfen. |
| D03 | `ArtifactNative.count` | Trefferzahl als Long einschließlich null Treffern passend zur jeweiligen sichtbaren Ergebnismenge liefern. | Nativ · Dieselben dynamischen Filter und CTEs wie bei der Auswahl der Ergebnisse verhindern abweichende Trefferzahlen. |
| D04 | `ArtifactNative.customPlan` | Individuellen Plan nur in der aktuellen Transaktion aktivieren. Pool-Verbindung danach ohne geänderte Vorgabe zurückgeben. | Nativ · SET LOCAL behalten. Commit und Rollback sowie selektive und breite Suche messen. |
| D05 | `ArtifactInspectionQueries.inspect` · DECLARE | Aktive und gelöschte Referenzen pro Hash zusammenfassen. Bestand über Transaktionsgrenzen auf derselben Verbindung erhalten. | Nativ · WITH HOLD behalten. Abbruch vor dem ersten Commit und unterschiedliche Referenzgrößen prüfen. |
| D06 | `ArtifactInspectionQueries.fetch` | Jeweils bis zu 128 Objekte fortlaufend ohne Lücken oder Wiederholungen lesen. | Nativ · Cursor beibehalten. 0, 127, 128 und 129 Objekte prüfen. |
| D07 | `ArtifactInspectionQueries.inspect` · CLOSE | Geöffneten Cursor nach Verarbeitung und Abbruch schließen. Dieselbe Verbindung muss wiederverwendbar bleiben. | Nativ · Lebensdauer zusammen mit D05 und D06 prüfen, auch bei Fehler im Verbraucher. |
| D08 | `RetrievalQueriesImpl.append` | Abruf samt Quellen und Schritten schreiben. Nur die ID der tatsächlich eingefügten Zeile abzüglich Kapazität zum Entfernen verwenden. | Nativ · Schreibende CTE behalten. Parallele Schreiber und Sequenzlücken zusammen mit F08 prüfen. |

### SQL-Fragmente im Hibernate Criteria Builder

| Nr. | Methode | Erwartetes Verhalten | Entscheidung und Begründung |
| --- | --- | --- | --- |
| F01 | `PomQueries.mainPom` | Nur Haupt-POMs berücksichtigen. Prädikat muss zum partiellen Index passen. | Nativ · JSONB-Ausdruck behalten und Ausführungsplan prüfen. |
| F02 | `PomQueries.matches` · Ziel | Nur sichtbare, passende Verwendungen des gebundenen Ziels finden. | Nativ · JSONB-Containment behalten und Indexnutzung prüfen. |
| F03 | `PomQueries.matches` · Suchtext | Zusammengesetzten Text aus Repository, Pfad und Maven-Koordinaten durchsuchen. Großschreibung und Trennzeichen beachten. | Criteria · Suchtext mit concat und typisierter JSONB-Feldprojektion bilden. |
| F04 | `PomQueries.consumers` · Scopes | Nur Scopes des exakten Ziels sortiert und ohne Duplikate liefern. | Nativ · Mengenprojektion behalten. Mehrere Ziele und wiederholte Scopes in einer POM prüfen. |
| F05 | `PomQueries.consumers` · groupId | Gruppenkennung der verwendenden POM unverändert auslesen. | Criteria · Typisierte Projektion von groupId. |
| F06 | `PomQueries.consumers` · artifactId | Artefaktkennung der verwendenden POM unverändert auslesen. | Criteria · Typisierte Projektion von artifactId. |
| F07 | `PomQueries.consumers` · version | Version als Zeichenfolge einschließlich Snapshot-Suffix und führender Nullen erhalten. | Criteria · Typisierte Projektion von version. |
| F08 | `RetrievalQueriesImpl.visible` | 30 Kalendertage laut Datenbank und globales Fenster von 100.000 IDs vor allen Benutzerfiltern anwenden. | Nativ · Datenbankzeit beibehalten. Exakte Grenzen, Zeitumstellung und abgelaufene Einträge bei Suche und Löschung testen. |
| F09 | `RetrievalQueriesImpl.search` · Quelle | Nur tatsächlich beitragende Quellen exakt treffen. Keine lediglich versuchten Schritte oder Namenspräfixe. | Nativ · GIN-fähiges JSONB-Containment erhalten. |
| F10 | `RetrievalQueriesImpl.search` · Freitext | Teiltreffer innerhalb einzelner Quellnamen finden. Keine Treffer über Elementgrenzen oder JSON-Syntax hinweg. | Nativ · Elementweise Suche beibehalten und Sonderzeichen als wörtlichen Text testen. |
| F11 | `RetrievalQueriesImpl.window` | Nur sichtbare GET- und HEAD-Abrufe der letzten 60 Minuten einschließlich der unteren Grenze berücksichtigen. | Nativ · Datenbankzeit erhalten. Kennzahlen und langsamste Abrufe am selben Stichtag vergleichen. |

## Abnahme auf Windows x64 mit Java 21 und PostgreSQL 17.12

Der finale lokale Server-Build hat SHA-256 `3f930a7b0b34f8007353908ec596e2370bd2f7ddca46553d64cd68d194e4ed26`. Die externen Komponenten der neu erzeugten Stückliste stimmen mit Schritt 15 überein. Das ist kein neuer Sicherheitsabgleich. Die Installationsarchive aus Schritt 14 wurden nicht verändert.

- `mvn -B -ntp "-Ppostgres-it,coverage" "-Djarbor.it.postgres=local" clean verify` bestand mit 271 regulären und 16 PostgreSQL-Integrationstests ohne Auslassungen. `qa/coverage_gate.py` und `qa/modules.py` bestanden. Der Architekturtest gleicht die 34 verbliebenen Stellen nach Methode, Aufrufart und Anzahl ab.
- [PostgresPersistenceIT](../jarbor-server/src/test/java/dev/jarbor/PostgresPersistenceIT.java) prüft konkurrierende Veröffentlichungen verschiedener Inhalte am selben Pfad. Genau eine Transaktion schreibt, die Prüfsumme des Gewinners bleibt erhalten. Weitere Tests prüfen 501 Beobachtungen über zwei Stapel, Zeitstempel, JSONB-Berichte, wiederholte Archivierung und Zeitfenster mit Mikrosekundengrenzen.
- `python qa/flyway.py` bestand einschließlich Migration, Wiederherstellung der Formate 1 bis 6, vier negativer Wiederherstellungsfälle, sämtlicher JPA-Verträge und 122 Prüfungen der Bereinigung. Die erweiterten Tests prüfen unter anderem Gruppenrevisionen, leere und fehlende JSON-Werte, die Zeitumstellungen in Berlin sowie die erste dauerhaft gesicherte Release-Prüfsumme. Der Test für die Zeitumstellung fixiert die Datenbankuhr ausschließlich im temporären QS-Kontext.
- Lokale HTTP-Prüfungen mit getrennten Testinstanzen und `qa/security.py` als Starthelfer. `concurrent-publish.mjs` bestand fünf Runden mit jeweils acht parallelen Erstablagen. Dazu kamen 223 Prüfungen für Eigenschaften, 87 für Snapshots, 247 für die Verwendungsanalyse und 213 für Integrität. Die Summe von 770 betrifft diesen konkreten Lauf.
- Kein vollständiger Lastvergleich oder neuer Linux-Lauf. Die Beibehaltung der GIN-Prädikate ist eine Entscheidung anhand der Abfragestruktur. Für diesen Stand wurden keine neuen vergleichenden Ausführungspläne gemessen.

## Prüfablauf für künftige Änderungen

1. [Architekturtest](../jarbor-server/src/test/java/dev/jarbor/QueryBoundaryTest.java) mit dem tatsächlich verbleibenden Bestand vergleichen. Nur bestätigte Ersetzungen aus der Ausnahmeliste entfernen. Boot-Start und echte PostgreSQL-Integration müssen die geänderten Abfragen ausführen.
2. Fachliche Vergleiche mit [Identität](../qa/IdentityJpa.java), [Repositorys](../qa/RepositoryJpa.java), [Artefakten](../qa/ArtifactJpa.java), [Verwendung](../qa/usage.mjs) und [Abrufhistorie](../qa/RetrievalRetention.java) auf isolierten Datenbeständen durchführen. Vorhandene Skripte ersetzen keine gezielten Grenzfalltests.
3. Für Sperren und konkurrierende Schreibvorgänge zwei unabhängige Verbindungen mit begrenzter Wartezeit verwenden. Sichtbaren Endzustand, Rückgabewerte und Rollback prüfen. Für Suchabfragen Ergebnisgleichheit, projizierte Daten und PostgreSQL-Ausführungsplan vor und nach der Änderung vergleichen.
