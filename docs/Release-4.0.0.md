# Jarbor 4.0.0

Jarbor ist ein selbst betreibbarer Maven-Repository-Manager für Windows und Linux. Version 4.0.0 ist die erste öffentliche Version unter Apache-2.0.

**[Handbuch](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/wiki/Home.md)** · [GitHub-Wiki](https://github.com/Mucumba77/Jarbor/wiki) · [Update von 3.9](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/wiki/Update.md)

## Neu in 4.0

- Java 21, Spring Boot, Spring Security und OIDC für die Firmenanmeldung.
- Hibernate, Spring Data JPA und versionierte Schemaänderungen mit Flyway.
- Maven-Multi-Modul-Projekt mit Architekturprüfungen durch Spring Modulith und ArchUnit.
- Deutschsprachiges Wiki für Einrichtung, Maven und Gradle, Herkunft, Verwendungsanalyse, CI und Betrieb.

## Downloads

| Plattform | Paket | Start nach der Prüfung |
| --- | --- | --- |
| Windows x64 | Jarbor-4.0.0-windows-x64.zip | `Jarbor.cmd` |
| Linux x86-64 mit glibc | Jarbor-4.0.0-linux-x64.tar.gz | `./jarbor` als normaler Benutzer |

Beide Archive enthalten Java und PostgreSQL. Die automatisch erzeugten Quellcodearchive benötigen einen eigenen Build. Zusätzlich stehen `SHA256SUMS.txt` für die beiden Startpakete und `SBOM.json` als CycloneDX-Stückliste bereit. Die Archive sind ohne externe Freigabesignatur veröffentlicht. Herkunft und Prüfsumme vor der Ausführung prüfen.

## Update und bekannte Grenzen

Direktes Update vom veröffentlichten 3.9.0 mit integriertem PostgreSQL 17. Ältere Installationen zuerst auf 3.9.0 bringen. Vor der Migration Sicherung prüfen, Programm und Daten separat sichern und den Rückweg testen.

Im [Kurzvergleich](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/QS-Kurzvergleich-4.0.md) blieb der Durchsatz insbesondere bei Uploads und Detailabfragen hinter 3.9 zurück. Langzeitmessungen, der Windows-Diensttest mit Rechnerneustart und die CI-Prüfung mit Linux-Testcontainers stehen aus. Ein früherer JVM-Absturz beim Datenbankstopp in der Windows-Sandbox ließ sich außerhalb dieser Umgebung nicht reproduzieren. Vor dem produktiven Einsatz die [Betriebsabnahme](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Betriebsabnahme.md) im eigenen Netz durchführen.
