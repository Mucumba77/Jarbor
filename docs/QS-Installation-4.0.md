# Jarbor 4.0 · Installations-, Update- und Migrationsprüfung

[Architekturabnahme](QS-Architektur-4.0.md) · [Flyway](QS-Flyway-4.0.md) · [Betriebsanleitung](Betriebsabnahme.md)

## Schritt 8 · Unterstützter Wechsel

Die bisherige Versionsliste des Installers ließ frühere Depot-Versionen ab 0.9.0 zu. Flyway setzt bei einer Übernahme einen vollständigen 3.9-Schemastand voraus. Ein Programmwechsel mit ungeprüftem Bestand konnte daher erst beim nächsten Dienststart scheitern.

| Ausgangslage | Entscheidung des neuen Installers |
| --- | --- |
| Neuinstallation in einen freien Ordner | Separater Installationspfad. Ein vorhandener Ordner wird nicht überschrieben. |
| Veröffentlichtes Jarbor 3.9.0 mit Startklasse `dev.depot.Depot` | Nach vollständig abgeschlossenem Start, Sicherung und Prüfung des lokalen PostgreSQL-17-Bestands zulässig. |
| Derselbe neue Stand mit Startklasse `dev.jarbor.Jarbor` | Wiederholung nach denselben Datenbank- und Sicherungsprüfungen möglich. |
| Älterer Bestand | Mit dem bisherigen 3.9.0-Setup zuerst auf 3.9.0 aktualisieren, starten, prüfen und erneut sichern. |
| Höhere, unbekannte oder unpassende Version, fremde Startklasse | Abbruch vor dem Austausch. |
| Externe Datenbank | Separater betrieblicher Wechsel mit eigener Sicherung. Der lokale Updatepfad unterstützt keine externe Datenbank. |

**Versionskennung.** Der Entwicklungsstand trägt für die Vergleichstests noch `3.9.0`. Der reguläre Start erfolgt jetzt über `dev.jarbor.Jarbor`. Der alte Java-Einstieg bleibt als delegierende Klasse erhalten. Alte signierte Installer erwarten im Zielarchiv ausschließlich `dev.depot.Depot` und können den neuen Stand daher nicht ohne dessen Datenbankprüfung installieren. Die reine Signaturprüfung bleibt möglich. Für den eigentlichen Wechsel ist ein vorab unabhängig geprüftes komplettes Setup des Zielstands erforderlich. Die Versions- und Klassenprüfung ersetzt keinen Herkunftsnachweis.

## Prüfungen vor dem Dateiaustausch

1. [SignedRelease](../jarbor-installer/src/main/java/dev/jarbor/setup/SignedRelease.java) authentifiziert die Prüfsummenliste und prüft das Archiv in einer privaten Kopie. [ProgramVersion](../jarbor-installer/src/main/java/dev/jarbor/setup/ProgramVersion.java) vergleicht den Kandidaten mit der Version des vertrauenswürdigen Installers und prüft die Ausgangsversion. Der direkte und der signierte Wechsel laufen durch dieselbe Versionsprüfung.
2. [Setup](../jarbor-installer/src/main/java/dev/jarbor/setup/Setup.java) prüft getrennte Verzeichnisse und hält die Instanzsperre. Der bisherige Dienst und PostgreSQL müssen gestoppt sein. [ServerChecks](../jarbor-server/src/main/java/dev/jarbor/operations/ServerChecks.java) prüft Konfiguration, lokale Sicherung und Speicherkennung. Offene Einstellungsänderungen müssen mit dem bisherigen Dienst geklärt werden.
3. [UpdateDatabase](../jarbor-server/src/main/java/dev/jarbor/infrastructure/UpdateDatabase.java) verwendet nur die PostgreSQL-Programme des vertrauenswürdigen Setups. Die Vorabfrage `postgres -C data_directory` muss den vorgesehenen Cluster ergeben. Unter Linux wechselt ein als root ausgeführtes Setup für PostgreSQL mit reduzierter Umgebung zum vorhandenen Dienstkonto `depot`. Ohne root ist der Eigentümer des Clusters erforderlich. Das Setup verändert keine Zugriffsrechte am Datenbestand.
4. Über einen freien Loopback-Port prüft [DatabaseMigrations](../jarbor-server/src/main/java/dev/jarbor/infrastructure/database/DatabaseMigrations.java) den tatsächlichen Datenordner, PostgreSQL 17, die Transaktionseinstellung, die Tabellenstruktur, Grunddaten und Speicherbindung. Eine vorhandene Flyway-Historie muss vollständig und valide sein. Es findet weder eine Baseline noch eine Reparatur oder Migration im Prüflauf statt. Der kurze PostgreSQL-Start mit Lesetransaktionen kann reguläre Betriebsdateien verändern. Deshalb ist die separate Kopie des gestoppten Datenordners vor dem Update wichtig.
5. Erst nach dem Stopp der Prüfinstanz und erneuter Kontrolle der PID-Datei bereitet das Setup die Programmdateien vor. Es prüft die Kopie nochmals, bewahrt den bisherigen Programmordner auf und wechselt zum neuen Stand. Die eigentliche Datenbankübernahme erfolgt beim regulären Start. Nach einer Migration erfordert die Rückkehr einen zum alten Programm passenden Datenstand.


## Durchgeführte Prüfungen

### Build und Datenbank

- Windows x64, Java 21 und PostgreSQL 17.12. Nach dem Web-Build wurden die erzeugten Webdateien für den abschließenden Maven-Lauf mit dem Profil `postgres-it` und dem lokalen PostgreSQL-Backend wiederverwendet. Alle 254 regulären Tests und elf Integrationstests bestanden ohne Auslassungen. Dazu gehören die [Installer-Tests](../jarbor-installer/src/test/java/dev/jarbor/setup/SetupUpgradeTest.java), [Prüfung offener Konfiguration](../jarbor-server/src/test/java/dev/jarbor/operations/ServerChecksTest.java) und [Startvoraussetzungen der Datenbankprüfung](../jarbor-server/src/test/java/dev/jarbor/infrastructure/UpdateDatabaseTest.java).
- [Modulprüfung](../qa/modules.py) mit fünf Maven-Modulen, 39 Web-Ressourcen, CLI-Start und unverändert 30 gerichteten Fachabhängigkeiten ohne Zyklen. Die zusätzliche Freigabe zwischen `ServerChecks` und `UpdateDatabase` ist in ArchUnit und in der JAR-Prüfung eingetragen.
- [Flyway-QS](../qa/flyway.py) mit den Anwendungsklassen und Migrationsressourcen aus dem gebauten JAR. Die [Datenbankprobe](../qa/FlywayMigration.java) deckt unter anderem einen leeren oder fremden Bestand, Schemaabweichungen, fehlende Grunddaten, falsche Speicherbindung, unvollständige Übernahme und ungültige Historie ab. Ein umgeleitetes Datenverzeichnis wurde vor dem Start abgewiesen. Der Test prüft den PostgreSQL-Stopp nach erfolgreicher Prüfung und nach einem Fehler. Die Wiederherstellung der Formate 1 bis 6, vier negative Wiederherstellungsfälle und 116 Aufbewahrungsprüfungen bestanden.
- Für die Paketläufe wurden getrennte Archive mit `python packaging/package.py --out tmp/step8/release` erstellt. Beide enthielten dasselbe JAR wie der Build. Die Signaturen stammten von kurzlebigen QS-Schlüsseln. Die ursprünglichen 3.9-Archive blieben separat.

### Windows x64

[Signaturprüfung](../qa/signed-update.mjs) und [Paketablauf](../qa/package.mjs) liefen in temporären Ordnern mit Leerzeichen. Als Ausgangspakete dienten die tatsächlich veröffentlichten Generationen 3.8.0 und 3.9.0. Die Signaturprüfung wies zwölf Fälle ohne Installation oder Rückstände ab. Auch ein gültig test-signiertes altes 3.9.0-Archiv wurde als Kandidat für den neuen Installer abgelehnt.

Die QS prüfte die Ablehnung von 3.8.0 vor dem Zugriff auf die Daten, einen unpassenden Schlüssel und eine unterbrochene Einstellungsänderung. Der signierte Wechsel von 3.9.0 gelang anschließend mit Start, erneutem Stopp und Neustart. Geprüft wurden unter anderem Konten, Pfadrechte, Dateien, POM-Quellen, Build-Verweise, Auswirkungsanalyse, Monitoring, Wartungspläne, Integrität und Sicherungen. Für den Rückweg lief das bisherige Programm auf einer separaten Rücksicherung mit eigener Speicherkennung. Die migrierte Instanz blieb davon getrennt.

Die signierte Neuinstallation durchlief die Ersteinrichtung und den Neustart mit `DepotService.exe --console-test`. Auch der Start mit `Jarbor.cmd` und die Anmeldung gelangen.

### Debian 12 x64

Die QS nutzte eine vom Netzwerk getrennte virtuelle Maschine mit QEMU und temporären virtuellen Festplatten. In der Testkopie wurde der bisherige Bestand erst mit dem ursprünglichen 3.9.0-Programm gestartet. Die QS prüfte Anmeldung, SHA-256 eines bekannten Artefakts, Wartungspläne und Sicherung, erstellte eine neue geprüfte Sicherung und fuhr die VM herunter.

Beim anschließenden Start bestätigte das alte Setup die Signatur des neuen Archivs. Der Installationsversuch mit dem alten Prüfer scheiterte an der neuen Startklasse, das installierte JAR blieb unverändert. Der neue Prüfer installierte die signierte Version und prüfte den gestoppten Bestand als Dienstkonto. Nach dem Wechsel übernahm der Dienst den Altbestand. Die erneute Installation desselben Stands validierte zusätzlich die inzwischen vorhandene Flyway-Historie. Beide Male bestätigte [linux-service.py](../qa/linux-service.py) den aktivierten systemd-Dienst unter `depot`, den zugehörigen Prozess und Listener, die HTTP-Bereitschaft und null automatische Neustarts. Die QS verglich die Wartungspläne, die verfügbare Sicherung und die SHA-256-Prüfsumme nach beiden Starts.

Die signierte Neuinstallation wurde zusätzlich in einem separaten Ordner mit Leerzeichen geprüft. Ein eigener temporärer Dienst startete mit leerem Datenordner als `depot`. Die QS richtete ein Administratorkonto ein, lud ein Testartefakt hoch, las es bytegenau zurück und stoppte den Dienst. Die VM wurde danach heruntergefahren.

### Grenzen und verbleibende Freigabeprüfungen

- Unter Windows lief der Diensthost im Konsolenmodus. Die Registrierung im Service Control Manager, das tatsächliche Dienstkonto und ein Windows-Rechnerneustart stehen aus. Unter Linux wurde die vorhandene systemd-Registrierung mit dem neuen Programm geprüft. Ein Betriebssystemneustart nach dem Wechsel bleibt offen.
- Das ist die Prüfung des lokalen Entwicklungsstands mit Testsignaturen. Für ein veröffentlichtes 4.0.0-Paket sind die Tests mit der endgültigen Versionskennung, den tatsächlichen Freigabesignaturen und einem separat freigegebenen Installer zu wiederholen. Die Versionsentscheidung für 4.0.0 wurde bisher anhand synthetischer Manifeste getestet.
- Die Betriebsprüfung deckt die integrierte PostgreSQL-17-Variante ab. Weder ein externer Produktionscluster noch ein Docker-Lauf waren Teil dieser Abnahme. Ein Absturz des Rechners während der beiden Verzeichnisumbenennungen wurde nicht simuliert.
- Die vorherige Sicherung und der Datenordner müssen zusammenpassen. Das Setup erkennt über die Speicherkennung eine falsche Zuordnung zum Objektspeicher. Es kann weder die Aktualität des Backups noch die Zuordnung eines frei gewählten Programmordners zum Datenordner beweisen.
