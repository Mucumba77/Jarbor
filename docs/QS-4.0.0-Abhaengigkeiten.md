# Jarbor 4.0.0 · Abhängigkeiten des Kandidaten

**31. Dezember 2026** · Der erneute Abgleich mit OSV und npm audit ergab zum Prüfzeitpunkt keine Treffer. Das Ergebnis gilt für den geprüften Server und den zugehörigen Web-Build.

| Prüfobjekt | SHA-256 |
| --- | --- |
| `target/depot.jar` · `dev.jarbor:jarbor-server:4.0.0` | `c2aeef49eb9ce81c9299dda09bfa6962823a2bef79288c55926c15640ca7232f` |
| [CycloneDX 1.6](Jarbor-4.0.0-Kandidat.cdx.json) | `e65343e7ade1e2216a951a108d09c820f284129dce25aca8b8e80e8353235c63` |
| [Web-Sperrdatei](../web/package-lock.json) | `3fe4abb765260580d7db49d224f9d89ad78e97b3aae7dd84f70d7d4e7d3442d9` |

Die Stückliste enthält 105 eingebettete JARs, zwei zusätzliche Maven-Deskriptoren und fünf npm-Laufzeitpakete. Gegenüber [Schritt 12](QS-Sicherheit-4.0.md) sind alle 108 externen Paket-URLs einschließlich ihrer Versionen unverändert. Für 101 externe JARs stimmen die SHA-256-Werte und für fünf npm-Tarballs die SHA-512-Werte überein. Die zwei zusätzlichen Deskriptoren in Nimbus haben keine eigenen Archivprüfsummen.

## Nachprüfung

Im Projektverzeichnis mit demselben Server-JAR, lokalem Maven-Repository, installiertem Web-Paketbestand und zugehörigem `web/dist` ausführen. Die erste Zeile prüft die bestehende Stückliste bytegenau. Für einen neuen Build beim Erzeugen einen neuen Dateinamen wählen und `--check` weglassen.

```sh
python qa/sbom.py --output docs/Jarbor-4.0.0-Kandidat.cdx.json --check
npm audit --prefix web --registry=https://registry.npmjs.org --json
```

Der [Abgleich](QS-4.0.0-Abgleich.json) enthält die Ergebnisse für jede Paket-URL und den npm-Bericht einschließlich Entwicklungsabhängigkeiten. Die OSV-Anfragen an `https://api.osv.dev/v1/querybatch` enthielten ausschließlich die 103 externen Maven- und fünf npm-Koordinaten. Alle drei Anfragen mit 50, 50 und 8 Einträgen lieferten vollständige Antworten. Die Ergebnislisten enthielten keine Hinweise auf bekannte Schwachstellen. Datenbanken können sich nach dem Prüftermin ändern.

Die Web-Prüfsummen gelten für die in der Sperrdatei genannten Archive. Eingebetteter Fremdcode ohne eigenen Deskriptor kann unerkannt bleiben. Die Installationsprogramme und die folgenden Laufzeiten liegen außerhalb der Server-SBOM. Für neu gebaute Artefakte sind die Prüfsummen erneut abzugleichen.

## Separate Prüfung der gebündelten Laufzeiten

Am 31. Dezember 2026 wurden die beiden Archive unter `tmp/step14/release` ohne Start der Programme geprüft. Ihre SHA-256-Werte stimmen mit der lokalen `SHA256SUMS.txt` überein. Beide enthalten das oben geprüfte Server-JAR. Die Datei `runtime/release` weist jeweils Eclipse Adoptium 21.0.13.1+2-LTS für x86_64 aus. In den beiden PostgreSQL-Serverprogrammen steht die Versionskennung 17.12 für das jeweilige Zielsystem.

| Archiv | SHA-256 | JRE-Einträge | PostgreSQL-Einträge |
| --- | --- | ---: | ---: |
| Jarbor-4.0.0-windows-x64.zip | `8075abe7c63a40871dd73f9a7556cb3c6e54601d534d00d3fdcce734c40af8b1` | 315 | 1.487 |
| Jarbor-4.0.0-linux-x64.tar.gz | `5c0c9f3f54f979f8de47f359b424ac111e1852380875386b4de1ec4ddeecd4b8` | 257 | 1.019 |

Alle vier lokal gespeicherten Quellarchive entsprechen den SHA-256-Vorgaben im [Paketbau](../packaging/package.py). Für den Einzelvergleich wurde beim JRE der oberste Ordner entfernt und bei PostgreSQL das eingebettete TXZ-Archiv des jeweiligen Zonky-Pakets 17.12.0 gelesen. Innerhalb von `runtime/` und `postgres/` stimmen alle relativen Pfade und SHA-256-Werte der regulären Dateien sowie die Ziele symbolischer Links überein. Es fehlen keine Einträge und es gibt keine zusätzlichen.

Die veröffentlichten SHA-256-Werte von Adoptium stimmen ebenfalls überein. [Windows](https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_x64_windows_hotspot_21.0.13.1_2.zip.sha256.txt) · [Linux](https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_x64_linux_hotspot_21.0.13.1_2.tar.gz.sha256.txt)

Die PostgreSQL-Binärdateien stammen über Zonky aus Maven Central. Die dort veröffentlichten SHA-1-Werte stimmen als ergänzender Vergleich überein. Für die Integritätsprüfung gelten die lokal festgelegten SHA-256-Werte. [Windows](https://repo.maven.apache.org/maven2/io/zonky/test/postgres/embedded-postgres-binaries-windows-amd64/17.12.0/embedded-postgres-binaries-windows-amd64-17.12.0.jar.sha1) · [Linux](https://repo.maven.apache.org/maven2/io/zonky/test/postgres/embedded-postgres-binaries-linux-amd64/17.12.0/embedded-postgres-binaries-linux-amd64-17.12.0.jar.sha1)

### Sicherheitshinweise und Grenzen

- Adoptium nennt für die kompromittierten eMudhra-Zertifikate bereits Temurin 21.0.13+9 als korrigiert. Der Kandidat enthält die spätere Ausgabe 21.0.13.1+2. Der Abgleich beruht auf dem Versionsstand. Der Vertrauensspeicher wurde nicht separat untersucht. [Adoptium-Sicherheitshinweis](https://adoptium.net/news/2026/10/temurin-october-2026-emudhra) · [Temurin 21](https://github.com/adoptium/temurin21-binaries/releases/tag/jdk-21.0.13.1%2B2)
- PostgreSQL führt 17.12 zum Prüfzeitpunkt als aktuellen Wartungsstand der Reihe 17. Die Korrekturen für CVE-2026-116328 und CVE-2026-120154 sind für 17.12 ausgewiesen. [Versionsübersicht](https://www.postgresql.org/support/versioning/) · [Sicherheitshinweise für PostgreSQL 17](https://www.postgresql.org/support/security/17/)

Der Vergleich umfasst ausgewählte Herstellerhinweise. Er liefert keine vollständige Schwachstellenanalyse aller nativen Bibliotheken oder des Betriebssystems. Herstellersignaturen, Dateirechte und Verhalten im Betrieb wurden in diesem Schritt nicht geprüft. Die Archivprüfsummen allein belegen keine Freigabe.
