# Jarbor 4.0.0 · Gesamt- und Release-Abnahme

Dieser Bericht dokumentiert Schritt 14. Es folgten die [Release-Abnahme aus Schritt 17](QS-Release-4.0.md) und die [Prüfung des optimierten Kandidaten in Schritt 20](QS-Kurzvergleich-4.0.md).

**Entscheidung für den lokalen Kandidaten: keine Produktionsfreigabe.** Die technische Paketprüfung und eine Betriebsfreigabe im Zielnetz haben unterschiedliche Voraussetzungen. Es gibt keine öffentliche Freigabesignatur, kein Git-Tag und keine Veröffentlichung aus diesem Schritt.

## Identität des Prüflings

Der Installer erwartet eine numerische Version. Deshalb tragen die Kandidaten die Zielnummer 4.0.0. Der Ordner `tmp/step14/release` trennt die Testarchive von der veröffentlichten Generation 3.9.0. Die bisherigen Archive und deren Prüfsummenliste bleiben erhalten.

| Datei | SHA-256 |
| --- | --- |
| depot.jar | `c2aeef49eb9ce81c9299dda09bfa6962823a2bef79288c55926c15640ca7232f` |
| Jarbor-4.0.0-windows-x64.zip | `8075abe7c63a40871dd73f9a7556cb3c6e54601d534d00d3fdcce734c40af8b1` |
| Jarbor-4.0.0-linux-x64.tar.gz | `5c0c9f3f54f979f8de47f359b424ac111e1852380875386b4de1ec4ddeecd4b8` |

Mit `python qa/sbom.py --check --output docs/Jarbor-4.0.0-Kandidat.cdx.json` wurde zunächst die vollständige Stückliste bytegenau reproduziert. Die [Archivprüfung](../qa/release_candidate.py) vergleicht Versionsfelder, Manifest, Version und Server-Hash im Kopf der [CycloneDX-Stückliste](Jarbor-4.0.0-Kandidat.cdx.json), lokale Prüfsummenliste und das Server-JAR beider Archive. Sie ersetzt keine Signaturprüfung. Die Tests verwenden ausschließlich kurzlebige Testschlüssel. [Abhängigkeiten und eingebettete Laufzeiten](QS-4.0.0-Abhaengigkeiten.md) sind getrennt dokumentiert.

## Prüfprotokoll

- Windows x64, Java 21 und lokales PostgreSQL 17.12. Nach `npm ci` lief `mvn -B -ntp "-Ppostgres-it,coverage" "-Djarbor.it.postgres=local" clean verify` erfolgreich. 266 reguläre Tests und elf Integrationstests ohne Auslassungen. Die Abdeckungsprüfung, alle fünf Module, 39 Web-Ressourcen und CLI-Version 4.0.0 bestanden. Keine Paketzyklen.
- Das signierte alte Archiv 3.9.0 ließ sich verifizieren. Der neue Installer wies es als Installationsziel zurück. Der Windows-Test meldete zwölf negative Fälle ohne Installation oder Rückstände.
- Paketprüfung mit `python qa/release_candidate.py tmp/step14/release docs/Jarbor-4.0.0-Kandidat.cdx.json` erfolgreich. 1.832 ZIP-Einträge und 1.403 TAR-Einträge. Die lokal geprüften Testarchive enthalten noch die vor der Endkontrolle erstellte Dokumentation. Für die QS-Befehle gelten die korrigierten Pfade und Quellversionen in der [Betriebsabnahme](Betriebsabnahme.md) und im [README](../README.md) des Arbeitsstands.
- Der lokale Windows-Lauf des HTTP-Testblocks aus [qa.yml](../.github/workflows/qa.yml) bestand mit 14 Serverstarts auf zehn Testdatenbeständen. Er prüfte unter anderem konkurrierendes Publizieren, Cache und Abrufdiagnose, 2.500 Module, Maven-Verwendungsanalyse, CLI, Zugriffsschutz, Build-Freigaben, Konfigurationswechsel, Monitoring, Integrität, Reparatur, Sicherung und eine zeitgesteuerte Bereinigung nach Neustart. Der Lauf verwendete eine lokale temporäre Arbeitsumgebung und unterdrückte die GitHub-Loganweisung zur Passwortmaskierung. Es wurde kein GitHub-Workflow ausgelöst.
- [Flyway- und JPA-Prüfungen](../qa/flyway.py) unter Windows bestanden, einschließlich der Wiederherstellungsformate 1 bis 6, vier negativer Wiederherstellungsfälle und 116 Prüfungen zur Bereinigung verwaister Daten.
- Debian 12.15 x86-64 in einer netzisolierten QEMU-VM mit temporären Laufwerken und unprivilegiertem Testkonto. Signierte Neuinstallation, Ersteinrichtung, Neustarts, Anmeldung und beide Startbefehle bestanden. 3.8.0 wurde vor der Datenprüfung abgewiesen. Das signierte Update von 3.9.0, Rechte, POM-Quellen, Build-Verweise, Suche, Abrufhistorie, Integrität und separate Rücksicherung unter 3.9.0 bestanden. Zwölf Ablehnungen ohne Installationsreste. Gastsystem kontrolliert heruntergefahren. Lokale Belege unter `tmp/step14/linux/pkg-fpa7t48e/`.
- Windows x64. Mit dem Testschlüssel signierte Neuinstallation und Update von 3.9.0 bestanden. 3.8.0, fehlerhafter Schlüssel und offene Konfigurationsänderung wurden abgewiesen. Ersteinrichtung, Neustart, Anmeldung und Stopp liefen über den Konsolentest von `DepotService.exe` und den Startbefehl `Jarbor.cmd`. Im Update-Test wurden unter anderem Rechte, Prüfsummen, Suchergebnisse, Quellen, Build-Verweise und Integritätsverlauf bestätigt. Ein separat wiederhergestellter 3.9.0-Bestand lief unter dem Originalprogramm mit Dateizugriff und Pfadgrenzen.
- Der [Wiederanlauftest](../qa/restart.mjs) unter Windows las dasselbe bestätigte Artefakt nach geplantem Stopp nach 11,888 Sekunden und nach abruptem Abbruch des Java-Prozesses nach 12,002 Sekunden mit passender SHA-256-Prüfsumme. Beim Abbruch blieb PostgreSQL aktiv. Der Test bestätigte die Startverweigerung und stoppte den identifizierten Testcluster kontrolliert. Je ein Messwert, kein garantierter Wiederanlaufwert.
- `python qa/security.py https oidc operations-ui` mit Node 24, Playwright und Chrome. TLS, Origin-Kontrolle und Secure-Cookie bestanden. Der lokale OIDC-Test bestand 125 HTTP-Prüfungen und 14 Code-Austausche. Die Betriebsansicht einschließlich der Installationsbeispiele bestand bei 1440 × 900, 768 × 1024, 390 × 844 und 320 × 680. Diese Prüfung betrifft die Betriebsansicht und deckt keine vollständige Barrierefreiheitsprüfung der Anwendung ab.

## Vor der Produktionsfreigabe

**Nachtrag** · [Schritt 15](QS-Spring-Integration-4.0.md) schließt Punkt 1 im anschließenden Quellstand ab. Die hier geprüften Archive enthalten diese Änderungen noch nicht.

1. **Produktumfang entscheiden.** Die [Roadmap](Roadmap.md) nennt Actuator, Micrometer, Jakarta Bean Validation und typisierte Spring-Konfiguration. Der vorhandene Betriebsteil bietet unter anderem Monitoring und Prometheus-Export. Für die genannten Spring-Integrationen fehlt ein vollständiger Umsetzungsnachweis. Umfang vor dem finalen Build bestätigen oder die offenen Integrationen abschließen.
2. **Zielbetrieb nachweisen.** Windows-Dienst über den Service Control Manager und Linux-Dienst über systemd mit den vorgesehenen Konten einrichten. Nach Betriebssystemneustart Rechte, Start, Stopp, Protokolle und Wiederanlauf prüfen. Die lokale VM ersetzt den Linux-Testcontainers-Build nicht.
3. **Zielnetz und Belastung abnehmen.** Die reale Proxy-, TLS- und OIDC-Konfiguration sowie die vorgesehenen Maven-Quellen und CI-Clients prüfen. Grenzwerte für mehrstündige Last, Fehlerrate, RTO und RPO vorab mit dem Betrieb festlegen. Anhand der letzten bestätigten Schreibmarke auf einer separaten Rücksicherung messen. Der lokale Rückwegtest allein belegt diese Ziele nicht.
4. **Exakten Veröffentlichungsstand herstellen.** Bereinigten Quellstand einschließlich der korrigierten Anleitungen in beiden CI-Umgebungen bauen und prüfen. Für neue Binärdateien Stückliste, Abgleich und Paketnachweise erneuern. Die finalen Prüfsummen mit dem extern verwahrten Freigabeschlüssel signieren und unabhängig verifizieren. Keine QS-Schlüssel weiterverwenden.
