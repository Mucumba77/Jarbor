# Jarbor aus dem Quellcode bauen

## Arbeitsumgebung

Verwende JDK 21, Maven 3.9 und Node.js 24 mit npm. Prüfe die ausgewählten Programme über `java -version`, `mvn -version` und `node --version`. Für die zusätzlichen Python-Prüfungen ist Python ab 3.11 vorgesehen.

```sh
git clone https://github.com/Mucumba77/Jarbor.git
cd Jarbor
git switch --detach v4.0.1
sh build.sh
```

Verwende in PowerShell anstelle der letzten Zeile `.\build.ps1`. Die Skripte installieren die Webabhängigkeiten aus der Lockdatei und rufen Maven auf. Das ausführbare Server-JAR liegt unter `target/depot.jar`.

## Wo liegt was?

| Modul | Aufgabe |
| --- | --- |
| `jarbor-artifact-model` | Gemeinsames Artefaktmodell |
| `jarbor-cli` | Kommandozeilenclient |
| `jarbor-installer` | Installation und Aktualisierung |
| `web` | React-Oberfläche und TypeScript |
| `jarbor-server` | Zehn Fachmodule unter `dev.jarbor`, gemeinsame Dienste und Datenbankinfrastruktur |

Für fachliche Änderungen beginne beim zuständigen Modul. Spring Modulith und ArchUnit überprüfen die Grenzen. Hibernate und Spring Data JPA verwalten persistente Daten. Schemaänderungen erfolgen über Flyway. Prüfe zusätzlich die [Modulstruktur](https://github.com/Mucumba77/Jarbor/blob/v4.0.1/docs/Modulstruktur-4.0.md).

## Reproduzierbare Prüfungen

Nach `npm --prefix web ci` kannst du in einer isolierten Umgebung mit Containerlaufzeit `mvn -Ppostgres-it,coverage clean verify` verwenden. Für den lokalen PostgreSQL-Modus setze `DEPOT_PG_HOME` auf die PostgreSQL-Installation und ergänze `-Djarbor.it.postgres=local`. Verwende für Tests eigene temporäre Daten und freie Ports.

```sh
python qa/coverage_gate.py
python qa/modules.py
python qa/flyway.py
```

Die Datenbankprüfung benötigt die PostgreSQL-Programme. Für Startpakete verwende `python packaging/package.py --out target/qa-release` mit geeignetem C#-Compiler und Zugriff auf die festgelegten Laufzeitarchive. Die [Release-Prüfung](https://github.com/Mucumba77/Jarbor/blob/v4.0.1/docs/QS-Kurzvergleich-4.0.md) beschreibt Messverfahren und Grenzen.

[Zurück zum Handbuch](Home.md)
