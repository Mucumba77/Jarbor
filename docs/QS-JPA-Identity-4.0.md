# Jarbor 4.0 · Identitätsverwaltung mit Hibernate und Spring Data JPA

Der Entwicklungsstand überführt alle sechs Tabellen aus `dev.jarbor.identity` in die [interne Persistenzschicht](../jarbor-server/src/main/java/dev/jarbor/identity/internal/persistence). Die bestehenden API-Pfade, Passwörter, technischen Zugänge und lokalen Sitzungsregeln bleiben erhalten. [Flyway](QS-Flyway-4.0.md) verwendet weiterhin V1 und V2. Hibernate validiert die Zuordnungen beim Start. Es ist keine zusätzliche Migration erforderlich.

## Daten und Zuständigkeiten

| Tabellen | Anwendung |
| --- | --- |
| `accounts` | [Accounts](../jarbor-server/src/main/java/dev/jarbor/identity/Accounts.java) verwaltet die Ersteinrichtung, lokale Anmeldung, Passwort- und Rollenwechsel. Kontenlisten laden ausschließlich Benutzername und Rolle. |
| `user_groups`, `memberships`, `permissions` | [PermissionManagement](../jarbor-server/src/main/java/dev/jarbor/identity/PermissionManagement.java) verwaltet Gruppen, direkte und vererbte Rechte. Die Löschfreigabe wird separat vergeben. Sie erlaubt das Lesen und erteilt kein Veröffentlichungsrecht. |
| `tokens` | [TokenManagement](../jarbor-server/src/main/java/dev/jarbor/identity/TokenManagement.java) stellt technische Zugänge aus und widerruft sie. Der Klartext wird einmalig bei der Ausstellung zurückgegeben. Die Liste enthält keinen Prüfwert. |
| `oidc_logins` | [Oidc](../jarbor-server/src/main/java/dev/jarbor/identity/Oidc.java) ordnet die Gruppen des Anbieters lokalen Gruppen zu. Die Datenbank speichert die zeitlich begrenzte Anmeldung mit Revisions-ID und Gruppennamen. |

[IdentityAccess](../jarbor-server/src/main/java/dev/jarbor/identity/IdentityAccess.java) lädt die wirksamen Rechte für andere Fachbereiche. Die lokalen HTTP-Sitzungen bleiben im Servlet-Container. Der anschließende [Spring-Security-Schritt](QS-Spring-Security-4.0.md) integriert Method Security und OAuth2 Client.

## Transaktionen und Zugriffsschutz

- Ersteinrichtung, Kontoanlage, Rollenwechsel, Kontolöschung sowie Änderungen an Mitgliedschaften und Freigaben werden über dieselbe PostgreSQL-Tabellensperre serialisiert. Beim Passwortwechsel muss die bisherige Revisions-ID noch gültig sein.
- Bei einem Rollenwechsel werden die Revision erneuert, direkte Freigaben entfernt und gebundene Tokens widerrufen. Der [Audit-Eintrag](../jarbor-server/src/main/java/dev/jarbor/shared/AuditTrail.java) gehört zur selben Transaktion. Ein erneutes Speichern derselben Rolle lässt die bisherigen Zugänge bestehen.
- Vor der endgültigen Veröffentlichung prüft Jarbor die aktuellen Rechte erneut. Die Übertragung der Datei erfolgt außerhalb dieser Sperre. Das Löschen einer OIDC-Gruppe widerruft die betroffenen Anmeldungen.
- Native Abfragen in der internen Persistenzschicht verwenden die PostgreSQL-Sperrmodi, die vorhandene Gruppensequenz und die gespeicherten OIDC-Gruppenlisten mit Datenbankzeit. Das Modul hat keine JDBC-Abhängigkeit. Das Artefaktmodul verarbeitet die freigegebenen Pfadpräfixe vor Sortierung und Seitenbildung. Backup und Restore behalten ihre COPY-Verarbeitung. Der Repository-Löschschutz prüft weiterhin aktive technische Schreibzugänge.

## Prüfungen unter Windows

Umgebung mit Java 21, Spring Boot und Spring Data JPA 4.2.1, Hibernate ORM 7.4.18.Final, PostgreSQL 17.12 und Node.js 24. Die Tests liefen auf isolierten Instanzen. Die Produktnummer bleibt für die Kompatibilitätsprüfung bei 3.9.0.

| Prüfung | Ergebnis |
| --- | --- |
| Maven und [Modulprüfung](../qa/modules.py) | 184 Tests ohne Fehler oder Auslassungen. Fünf Maven-Module, zehn Serverpakete und CLI geprüft. Die Bytecode-Prüfung kontrolliert für `identity` und `repositories` die JDBC-Abhängigkeiten und den Zugriff auf interne Pakete. |
| [Vergleichslauf](../qa/identity-jpa.mjs) | Je 47 HTTP-Prüfungen mit bisherigem JDBC-Stand und JPA. Gleichzeitige Kontoanlage, Gruppenbearbeitung, Regelvergabe, Passwortänderung sowie Rollenwechsel bei gleichzeitiger Tokenvergabe. Im abschließenden JPA-Lauf zusätzlich das Ablaufdatum geprüft. |
| [Konten](../qa/accounts.mjs), [Rechte](../qa/permissions.mjs) und [Repositories](../qa/repository-jpa.mjs) | 57, 155 und 50 HTTP-Prüfungen bestanden. Unter anderem verweigerte der Server einen bereits begonnenen Upload nach dem Rechteentzug mit HTTP 403. |
| [PostgreSQL-Test](../qa/IdentityJpa.java) | Bei paralleler Ersteinrichtung entstand genau ein Administratorkonto. Mit 22 Konten und geleertem Persistenzkontext benötigten Konten, Gruppen samt Mitgliedern und Tokens jeweils eine Hibernate-Abfrage. Rollenwechsel, Rechteentzug, Tokenwiderruf und Audit wurden gemeinsam zurückgerollt. Die [Audit-Persistenz](QS-JPA-Audit-4.0.md) verwendet inzwischen ebenfalls JPA. Auch der Schutz des letzten Administrators und eine OIDC-Sitzung ohne Freigaben wurden geprüft. |
| [OIDC](../qa/oidc.mjs) | 103 HTTP-Prüfungen und elf Code-Austausche mit lokalem HTTPS-Testanbieter. Browseranmeldung bei 1440 Pixeln und automatisierte axe-Prüfung bei 1440, 390 und 320 Pixeln. |
| [Migration und Restore](../qa/flyway.py) | Alle sechs Sicherungsformate, drei negative Wiederherstellungsfälle und 95 Prüfungen zur Aufbewahrung bestanden. |

Der lokale Integrationslauf umfasste sieben vollständige Starts und Stopps. Geprüft wurden unter anderem die Konfigurationsübernahme nach Neustart, Wartung, parallele Veröffentlichungen, Remote-Cache, Monitoring, Suche über 2.500 Maven-Module, Auswirkungsanalyse, CLI, Webhooks, Release-Freigaben und Sicherungen.

### Übernahme von Jarbor 3.9

Der lokale, mit Testschlüsseln signierte Update-Lauf nutzte eine neue PostgreSQL-Datenbank und das ursprüngliche 3.9.0-JAR. Vor dem Update wurden ein Testkonto mit individuellen Freigaben, eine Gruppe mit Mitgliedschaft, eine Leseregel, ein an das Konto gebundener Token und ein Testartefakt angelegt. Beide Installationsprüfer akzeptierten das Paket. Nach dem Update stimmten Gruppe, Mitgliedschaft und Regel mit den vorherigen API-Antworten überein. Das alte Passwort und der gebundene Token ermöglichten denselben Download. Nach Widerruf der Regel lieferten beide Zugriffswege HTTP 404. Der Update-Lauf war eine separate lokale Prüfung.

## Wiederholung

Im Projektstamm nach Installation der Web-Abhängigkeiten ausführen. Für die isolierte PostgreSQL-Prüfung muss `DEPOT_PG_HOME` auf das Installationsverzeichnis zeigen.

```sh
mvn clean verify
python qa/modules.py
python qa/flyway.py
```

Der [QS-Workflow](../.github/workflows/qa.yml) startet eigene Testinstanzen für die HTTP-Prüfungen. Der separate OIDC-Test verwendet die in [qa/oidc.mjs](../qa/oidc.mjs) beschriebene lokale Testkonfiguration. Der Lauf unter Linux und die Ausführung auf GitHub Actions stehen aus.
