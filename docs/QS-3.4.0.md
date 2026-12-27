# Jarbor 3.4.0 · Prüfbericht zur Betriebsabnahme

[Anleitung](Betriebsabnahme.md) · [Roadmap](Roadmap.md) · [OpenAPI](OpenAPI-3.4.json) · [Prüfsummen](../release/SHA256SUMS-3.4.0.txt)

**Lokaler Teststand. Keine Produktivfreigabe.** Die [Linux-Abnahme](#linux) ist wegen wiederholter JVM-Abstürze in der emulierten VM offen. Die Ergebnisse beziehen sich auf isolierte Instanzen mit eigens angelegten Konten und Testbeständen. Betriebsziele, Freigabeschlüssel und Messwerte aus dem vorgesehenen Firmennetz liegen nicht vor.

## Installation und Herkunft

- Die Windows- und Linux-Archive enthalten dasselbe JAR und dieselben 38 Webdateien. Die unabhängige Prüfung unter Python 3.12 verglich die internen Manifeste mit 1822 bzw. 1296 Einträgen, alle 159 Linux-Verknüpfungen, Ausführungsrechte, Datenbankschema, Web-Build, Dokumentation und SHA-256 der Archive. Die OpenAPI-Datei wurde mit `openapi-spec-validator` geprüft.
- Die bereitgestellten Archive sind **unsignierte Testpakete**. Für die Funktionsprüfung wurden die Prüfsummen mit temporären Ed25519-Schlüsseln signiert. Der Prüfer kam aus dem separat gebauten, vertrauenswürdigen Stand. Der private Testschlüssel ist kein Freigabeschlüssel.
- Der [Offlinetest](../qa/signed-update.mjs) unter Windows wies elf Fälle ab. Geprüft wurden falscher Schlüssel, falsche Zielversion, ungeeigneter Zielordner, Schlüssel im Paketordner, fehlende oder abgeschnittene Signatur, geänderte Liste, fehlendes Plattformarchiv, abweichende interne JAR-Version, Downgrade und beschädigtes Archiv. Es wurde kein Ziel installiert oder ersetzt.
- Der [Signaturtest](../qa/release-signature.mjs) prüfte die gemeinsame Liste beider Archive, die Ablehnung einer vorhandenen Signatur beim Signieren, falsche Schlüssel und Änderungen. Das Setup benötigt nur das zu seiner Plattform passende Archiv.

## Windows und Wiederanlauf

Der [Pakettest](../qa/package.mjs) installierte das signierte Testpaket neu und startete die Anwendung über `DepotService.exe` im Konsolenmodus sowie über `Jarbor.cmd`. Beim zweiten Durchlauf lehnte der Prüfer zunächst den falschen Schlüssel ab. Konfiguration, Speicherbindung, Sicherungsliste und Programminventar blieben gleich. Mit dem richtigen Testschlüssel gelang das Update von 3.3.0 auf 3.4.0. Der Test verglich Aufträge, Revisionen, wöchentliche Bereinigung, Sicherungsplan, Monitoring, Build-Eingaben, POM-Inhalte, Moduldateien und Pfadrechte. Nach erneutem Start blieb auch die deaktivierte Bereinigung ausgeschaltet. Die separate Rücksicherung unter 3.3.0 war lesbar.

Der [Wiederanlauftest](../qa/restart.mjs) nutzte Java und PostgreSQL aus dem Windows-Paket. Er prüfte ein 128-KiB-Artefakt, dessen SHA-256 und die Prüfsummendatei mit einem pfadbeschränkten Zugang. Ein zusätzliches, mit Administratorrechten eingestelltes und überprüftes Artefakt im Nachbarpfad blieb für den Testzugang verborgen.

| Letzter Testdurchlauf | Start bis bereit | Ab Stopp bis bereit | Ab Stopp bis bestätigtem Abruf |
| --- | ---: | ---: | ---: |
| Reguläres Beenden | 5,899 s | 6,711 s | 6,836 s |
| Abbruch des Java-Kindprozesses | 6,114 s | 7,303 s | 7,408 s |

Beim Abbruch lief die eingebettete Datenbank weiter. Jarbor lehnte den erneuten Start ab. Das Testprogramm verglich Clusterpfad, Prozesskennung, Startzeit und Port mit dem erfassten Testcluster, stoppte ihn kontrolliert und startete Jarbor erneut. Der Eingriff ist in der Gesamtzeit enthalten. In beiden Fällen war das bestätigte Artefakt unverändert verfügbar. Die Einzelmessungen erlauben keine Aussage über einen unbeaufsichtigten Wiederanlauf, offene Schreibvorgänge oder einen garantierten RPO.

## Linux

Eine isolierte Debian-12-VM unter QEMU ohne externe Netzwerkverbindung verwendete die mitgelieferte systemd-Unit und PostgreSQL 17. Unter 3.3.0 wurden ein Testkonto eingerichtet, ein Artefakt geschrieben und eine Sicherung erstellt und geprüft. Ein separat gebauter Prüfer verwendete die bereits vorhandene Java-Laufzeit. Er kontrollierte die Testsignatur vor dem Dienststopp und erneut während des Updates. Die Kontrolle des neuen Archivs und der gespeicherten Sicherung sowie der Wechsel nach `/opt/depot` waren erfolgreich. Nach dem Wechsel meldete Jarbor 3.4.0. Anmeldung, SHA-256, Wartungspläne und die verifizierte Sicherung stimmten mit dem Ausgangsstand überein.

Beim ersten Start nach diesem Update auf den ersten 3.4-Kandidaten brach die Java-Laufzeit (Temurin 21.0.13.1) mit einem Speicherzugriffsfehler ab. Das Protokoll nennt `SIGSEGV` im kompilierten Code von `jdk.internal.misc.Unsafe.getIntUnaligned`. systemd startete den Dienst einmal automatisch neu. Danach waren alle geprüften Daten verfügbar. **Die Ursache ist offen.** Aus dem Lauf unter QEMU mit TCG-Emulation lässt sich weder ein Zusammenhang mit der Emulation ableiten noch ein erneuter Absturz ausschließen.

Bei zwei weiteren Systemstarts mit diesem Kandidaten lief der Dienst ohne zusätzlichen Startversuch. Der [Diensttest](../qa/linux-service.py) wies zunächst eine unveränderte Boot-ID ab. Nach dem Neustart bestätigte er die neue Boot-ID, den aktivierten Dienst, den Prozess unter `depot`, die mitgelieferte Laufzeit und den Listener auf Port 8181. Die Datenprüfungen bestanden erneut.

Unabhängig vom Absturz wertete die frühere Unit ein geordnetes Beenden mit Java-Status 143 als Fehler. Die neue Unit akzeptiert diesen Status. Die Einstellung `Restart=on-failure` bleibt erhalten.

Beim signierten Wechsel vom ersten 3.4-Kandidaten auf das finale 3.4-Paket blieben die Java-Klassen unverändert. `service refresh` verweigerte das Ersetzen einer lokal angepassten Unit, deren Inhalt bytegenau erhalten blieb. Die unveränderte Standarddatei aus 3.3 wurde erfolgreich aktualisiert. Der Dienst blieb aktiviert und bis zum ausdrücklichen Start gestoppt.

**Die Erststartprüfung nach dem Update ist unter Linux nicht bestanden.** Beim Start nach dem zweiten Paketwechsel trat erneut ein `SIGSEGV` auf, diesmal im kompilierten Code von `java.lang.invoke.VarHandleByteArrayAsInts$ArrayHandle.get`. systemd beendete auch die verbliebenen PostgreSQL-Prozesse und startete Jarbor einmal neu. Anschließend bestanden Anmeldung, Planvergleich, Prüfsummen- und Sicherungskontrolle. Beim regulären Stopp endete auch PostgreSQL. Die aktualisierte Unit meldete `Result=success`, `ExecMainStatus=143` und `ActiveState=inactive`.

Der Diensttest meldet den erreichten Zustand und wertet jetzt einen Zähler `NRestarts` größer null trotz Erreichbarkeit als Fehler. Der Zähler allein gibt keine Auskunft über die Ursache. Für die Ursachenprüfung wurden zusätzlich die systemd-Journale ausgewertet.

Nach einem weiteren Kaltstart mit dem finalen Paket antwortete die Bereitschaftsprüfung erfolgreich. Während der Anmeldung brach die Verbindung ab. Das Journal dokumentierte einen dritten JVM-Abbruch (`SIGILL`), diesmal im kompilierten Code von `sun.security.provider.DigestBase.engineUpdate`. Damit beschränkt sich der Befund unter QEMU nicht auf den Wechsel von Programmdateien. In allen drei Fällen lief QEMU mit drei virtuellen CPUs und mehrthreadiger TCG-Emulation.

Bei einem weiteren Kaltstart mit derselben Installation, einer virtuellen CPU und einthreadiger TCG-Emulation bestanden Anmeldung, Datenkontrolle und der verschärfte Diensttest mit neuer Boot-ID und `NRestarts=0`. Bei einem simulierten Zählerwert von 1 gab das Skript den erreichbaren Zustand aus und brach wie erwartet mit Exitcode 1 ab. Der abschließende reguläre Stopp gelang. Dieser einzelne Durchlauf mit geänderter CPU-Konfiguration belegt keine Fehlerursache oder Behebung.

## Maven und Gradle

Der [Buildtest mit eingeschränkten Rechten](../qa/maven/scoped.mjs) bestand alle zwölf Pilottests und 115 zusätzliche HTTP-Prüfungen. Maven veröffentlichte ein Release und einen Snapshot. Ein Verbraucher löste Parent-POM, BOM, Compiler-Plugin und Snapshot mit leerem Maven-Cache auf. Gradle verwendete drei getrennte, leere Client-Caches. Auch die Grenzen und der Entzug der Pfadrechte wurden geprüft. Die Clients erreichten Jarbor lokal über HTTP. Das ersetzt keine Abnahme des HTTPS-Zugriffs aus dem Firmennetz.

## Last

Der [Lasttest](../qa/load.mjs) lief zweimal auf dem Windows-Testhost mit lokalem HTTP, eigenen lokalen und virtuellen Test-Repositories sowie eingeschränktem Zugriff. Nebenläufige Anfragen betrafen Artefakte, POMs, Prüfsummen, 304-Antworten, HEAD, Snapshot-Uploads und die Detailansicht. Die QS verglich Dateiinhalt und Endzustand. Die Testzugänge, Repositories und der zugehörige Papierkorb wurden entfernt.

| Messgröße | [Separates PostgreSQL über lokales JDBC](3.4/lasttest.json) | [Eingebettetes PostgreSQL](3.4/lasttest-32.json) |
| --- | ---: | ---: |
| Dauer und Parallelität | 60,05 s mit 16 Clients | 120 s mit 32 Clients |
| Anfragen und Fehler | 58.367 und 0 | 118.213 und 0 |
| Durchsatz | 971,9 Anfragen/s | 985,07 Anfragen/s |
| Nutzdaten | 3.188,82 MiB | 6.455,77 MiB |
| Median | 8,50 ms | 15,27 ms |
| 95. Perzentil | 23,73 ms | 31,26 ms |
| 99. Perzentil | 42,46 ms | 52,94 ms |
| Maximum | 188,22 ms | 261,41 ms |

Der Lastgenerator begrenzte den Durchsatz auf 1.000 Anfragen/s. Auf dem Host liefen parallel weitere Prüfungen. Bei insgesamt 176.580 Anfragen traten keine Fehler auf. Durch unterschiedliche Dauer und Parallelität eignen sich die Läufe weder für einen direkten Vergleich der Datenbankvarianten noch zur Bestimmung der Lastgrenze.

## Bedienung

[Desktop](3.4/1440-abnahme.png) · [Mobil](3.4/390-abnahme.png) · [Linux-Update](3.4/1440-linux-update.png) · [Schmale Ansicht](3.4/320-linux-update.png)

Die [Browserprüfung](../qa/operations-browser.mjs) lief in Chrome bei 1440 × 900, 768 × 1024, 390 × 844 und 320 × 680 Pixeln. Geprüft wurden eingebettetes und separat angebundenes PostgreSQL, Wechsel der Plattform und des Paketmodus, Inhalt der kopierbaren Befehle, Download der Protokollvorlage ohne Serverpfade, Navigation und simulierte Abruf- und Berechtigungsfehler. Bei den Browserprüfungen startete Java direkt mit `DEPOT_SERVICE=windows-service`. Der separate Pakettest nutzte den Diensthost im Konsolenmodus. Die angezeigte Startart allein belegt keine Registrierung im Betriebssystem.

Design und UI/UX prüften acht Aufnahmen der laufenden Anwendung. Im [anwendungsweiten Test](../qa/experience-browser.mjs) mit 38 Seitenaufrufen und 62 Dialogen meldeten 119 axe-Läufe keine Verstöße. Bei 33 Kontrastprüfungen blieb das Ergebnis maschinell unentschieden. Eine vollständige manuelle Kontrast- und Screenreaderabnahme steht aus.

## Regression

TypeScript, Vite und Maven `clean verify` mit JDK 21 bestanden. 161 Java-Tests liefen ohne Fehler oder ausgelassene Tests. Die lokale Testfolge aus [Jarbor QA](../.github/workflows/qa.yml) deckte parallele Veröffentlichung, Remote-Cache, POM-Index, Monitoring, Suche, Auswirkungsanalyse, CI-Profil, signierte Webhooks, Freigaben, Konfigurationswechsel und Wartung mit realem Timer und Verlaufsgrenze ab. Die Prüfung der gleichzeitigen Downloads ergab bei 50 Anfragen einen einzigen HTTPS-Abruf von der Testquelle. Ein Lauf auf GitHub Actions und der Vergleich gegen eine externe Artifactory-Instanz stehen aus.

## Vor einer Produktivfreigabe

- Auf dem vorgesehenen Linux-System ohne QEMU-Emulation das Update von 3.3 mit der finalen Dienstdatei wiederholen und die Ursache der JVM-Abstürze klären.
- Auf einem separaten Windows-System den Dienst registrieren und den automatischen Start nach einem vollständigen Betriebssystem-Neustart nachweisen. Der Windows-Testhost wurde dafür nicht neu gestartet.
- Die Produktionspakete mit dem eigenen Freigabeschlüssel signieren und dessen öffentlichen Schlüssel unabhängig verteilen.
- Mit repräsentativem Datenbestand über HTTPS aus dem Zielnetz mehrere Stunden Last erzeugen. Wiederherstellung und mögliche Datenverluste auch während laufender Schreibvorgänge prüfen. Die Messwerte mit den vorab vereinbarten Zielen für Wiederanlaufzeit (RTO) und maximal tolerierten Datenverlust (RPO) vergleichen.
