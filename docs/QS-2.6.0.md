# Jarbor 2.6.0 · Prüfbericht

[Start und Update](../README.md) · [Dienstbetrieb](Serverbetrieb-API.md) · [OpenAPI](OpenAPI-2.6.json) · [Roadmap](Roadmap.md) · [Prüfsummen](../release/SHA256SUMS.txt)

**Ergebnis** – Jarbor ist als lokales Testpaket für Windows und Linux verfügbar. Für die Produktionsfreigabe fehlen weiterhin Prüfungen auf den vorgesehenen Zielservern.

## Produkt und Oberfläche

Der Name Jarbor, das neue Signet, die Wortmarke und die gezeichnete Hafenszene gehören zum regulären Web-Build. Die Aufnahmen zeigen das Windows-Paket mit isolierten Daten. Lokale Pfade im Serverbild sind maskiert.

| Breite | Einrichtung | Anmeldung | Übersicht | Betrieb |
| --- | --- | --- | --- | --- |
| 1440 px | [Konto](2.6/1440-setup.png) | [Anmeldung](2.6/1440-login.png) | [Übersicht](2.6/1440-dashboard.png) | [Server](2.6/1440-operations.png) |
| 390 px | [Konto](2.6/390-setup.png) | [Anmeldung](2.6/390-login.png) | [Übersicht](2.6/390-dashboard.png) | [Server](2.6/390-operations.png) |
| 320 px | [Konto](2.6/320-setup.png) | [Anmeldung](2.6/320-login.png) | [Übersicht](2.6/320-dashboard.png) | [Server](2.6/320-operations.png) |

Design und UI/UX haben Einrichtung, Anmeldung, Übersicht und Navigation bei allen drei Breiten beurteilt. Die [Browserprüfung](../qa/browser.mjs) bestätigte unter anderem Anmelden, Passwortwechsel, Suche, Upload, Download und Kontenverwaltung. Der [Serverbetrieb](../qa/operations-browser.mjs) bestand bei 1440, 390 und 320 Pixeln. Die [Designprüfung](../qa/design-review.mjs) erfasste 87 Ansichten ohne automatischen Befund.

Die [Prüfung der Benutzerführung](../qa/experience-browser.mjs) bei 1366 und 320 Pixeln umfasste 32 Seitenaufrufe und 56 Dialoge mit Administratorrechten sowie 14 Seitenaufrufe und 20 Dialoge mit Leserechten. In 158 axe-Läufen wurden keine Verstöße festgestellt. 42 Kontrastprüfungen blieben maschinell unentschieden. Die Tests in Chrome ersetzen keine vollständige Prüfung mit Screenreader und physischen Mobilgeräten.

## Kompatibilität und Wiederanlauf unter Windows

Beim [Pakettest](../qa/package.mjs) blieb das Programm im selben Installationsordner. Die Daten lagen getrennt davon. Verwendet wurden Windows x64, das mitgelieferte Java 21 und PostgreSQL 17.

- Die Neuinstallation bestand Einrichtung, Stopp, erneute Anmeldung und einen separaten Start mit `Jarbor.cmd`. Die Starter `Jarbor.cmd` und `Depot.cmd` sind bytegleich.
- Nach dem Update von [Depot 2.5.0](../release/SHA256SUMS-2.5.0.txt) auf Jarbor 2.6.0 blieben Konten, Pfadrechte, gebundener CI-Zugang, Eigenschaften, Build-Verweise, Abrufhistorie, Sicherungen und Integritätsverlauf verwendbar. Die Prüfung kontrollierte auch die Sperre eines benachbarten Pfads, die Maven-Header und die direkte sowie indirekte Auflösung.
- Nach einem weiteren Neustart erfolgte der Rückfall auf das vor dem Update aufbewahrte 2.5-Programm mit einer **separat wiederhergestellten Sicherung**. Die älteren Einstellungen und Dateien stimmten. Eine spätere Änderung aus 2.6 war in dieser Kopie erwartungsgemäß nicht enthalten.
- Der Windows-Dienststarter lief im Konsolentestmodus. Für die Registrierung unter LocalService und den Neustart des Windows-Rechners standen keine Administratorrechte zur Verfügung. Beim [Prüfskript](../qa/windows-service.ps1) wurden die fehlende Registrierung am tatsächlichen Rechner sowie ein erfolgreicher Folgeabruf, derselbe Systemstart und eine abweichende Prozess-ID mit simulierten Windows-Daten geprüft.

## Debian 12 und systemd

In einer isolierten x86-64-VM ohne Netzkarte startete Depot 2.5.0 mit der mitgelieferten Linux-Laufzeit als Dienst unter dem Konto `depot`. Nach Einrichtung eines eigenen Administrators wurden Testbytes unter `org/qa/check/1/check-1.jar` hochgeladen und zurückgelesen. Anschließend wurden eine Sicherung erstellt und geprüft und der Dienst vollständig angehalten.

Bei der ersten Aktualisierung mit drei emulierten Prozessorkernen brach die JVM während der Paketprüfung mit SIGSEGV in kompiliertem Java-Code ab. Der Wechsel des Programmordners hatte noch nicht stattgefunden. Beim erneuten Aufruf des Installers mit `-XX:ActiveProcessorCount=1 -XX:TieredStopAtLevel=1` gelang das Update. Diese Einstellungen galten nur für diesen Aufruf. Sie wurden weder im Paket noch im Dienst hinterlegt.

Jarbor verwendete die bestehende Unit und die bisherigen Verzeichnisse `/opt/depot` und `/var/lib/depot`. Der reguläre Start meldete Version 2.6.0, Startart systemd und Bereitschaft. Beim vollständigen VM-Neustart trat erneut ein JVM-Absturz auf. systemd startete den Dienst automatisch erneut. Der Prüflauf bestätigte eine neue Boot-ID, einen automatischen Wiederanlauf, den bisherigen Administrator und die weiter verifizierte Sicherung. Der Download war vor und nach dem Neustart bytegleich zur Ausgangsdatei mit SHA-256 `45ad34594bec52c3592cbd44427c4824505a2509bef6af38b0331102d4dcac9a`.

Ein weiterer Kaltstart mit einem emulierten Kern und einem QEMU-Ausführungsthread gelang ohne zusätzliche JVM-Optionen. Die Paketprüfung `./setup verify` war erfolgreich. Der Dienst startete unter dem bisherigen Systemkonto ohne automatischen Wiederholungsversuch. Die JVM meldete rund 217 Sekunden Prozesslaufzeit bis zum Start. Die parallel ausgeführte Paketprüfung teilte sich die emulierte CPU mit dem Dienst. Dieser Versuch erlaubt weder eine Aussage zur Ursache der beiden Abstürze noch einen Leistungsvergleich mit einem nativen Linux-Server.

Nach dem Kaltstart mit einem Kern meldete systemd null Wiederholungen. Die Administratoranmeldung und der Abruf derselben Datei gelangen wieder. Jarbor spielte die Sicherung aus 2.5 in einen eigenen Ordner unter `/var/lib/depot/restores` zurück. Die Anwendung meldete nach rund 12 Sekunden einen erfolgreichen Import. Der direkte Bytevergleich der wiederhergestellten Testdatei und der SHA-256-Abgleich waren erfolgreich. Die separate Kopie enthielt einen PostgreSQL-17-Datenbestand. Sie wurde unter Linux nicht als eigener Dienst gestartet.

## Build, Schnittstellen und Pakete

TypeScript, Vite und `mvn -o clean verify` mit JDK 21 bestanden. Alle 131 Java-Tests waren erfolgreich. Der [Maven- und Gradle-Test mit eingeschränkten Rechten](../qa/maven/scoped.mjs) bestand zwölf Prüfungen und 115 zusätzliche HTTP-Kontrollen. Die Prüfungen umfassten Release und Snapshot, ein CI-Ergebnis, Parent, BOM, Plugin und leere Client-Caches. Das temporäre Testkonto wurde entfernt.

Die OpenAPI-Teilbeschreibung enthält 29 Pfade, 31 Operationen und 50 Schemas. Eine echte Windows-Antwort für `GET /api/v1/operations` bestand den Schemaabgleich. Ein falscher Produktname wurde abgewiesen. Ohne Anmeldung antwortete der Server mit 401, mit einem reinen Lesekonto mit 403.

Beide Archivprüfsummen und internen Manifeste stimmen. Alle 1.816 Dateien des entpackten Windows-Pakets stimmen mit dem ZIP überein. Das Linux-Paket enthält 1.131 reguläre Dateien, 97 Verzeichnisse und 159 interne Verknüpfungen. Die Ausführungsrechte wurden geprüft. 212 Anwendungsklassen und 24 Webdateien entsprechen dem Build.

Das [Werkzeug für optionale Release-Signaturen](../packaging/release-signature.mjs) wurde mit [temporären Testschlüsseln](../qa/release-signature.mjs) und Kopien der Archive geprüft. Es erkannte fehlende und doppelte Signaturen, falsche Schlüssel und Versionen sowie Änderungen an Paketliste oder Archiv. Die veröffentlichten lokalen Dateien enthalten keine Herausgebersignatur und keine Authenticode-Signatur.

Der Paketbau bricht bei einer bereits vorhandenen Signatur vor dem Überschreiben des signierten Satzes ab. Der Negativtest verwendete ein isoliertes Ausgabeverzeichnis.

## Offene Abnahme

Windows-Dienstregistrierung, Neustart des Windows-Hosts, störungsfreier Wiederanlauf auf dem vorgesehenen Linux-Zielsystem, realistische Last und Betriebsziele für Datenverlust und Wiederanlaufzeit bleiben zu prüfen. Aus den Laufzeiten einer emulierten VM lässt sich keine belastbare Zusage für einen produktiven Server ableiten. Alle Tests nutzten eigene Daten. Es wurde keine vorhandene Anwenderinstallation aktualisiert.
