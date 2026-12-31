# Jarbor 4.0.0 · Release-Abnahme in Schritt 17

**Keine Produktionsfreigabe.** Der neue Kandidat enthält die Änderungen aus [Schritt 15](QS-Spring-Integration-4.0.md) und [Schritt 16](QS-Hibernate-4.0.md). Die Ergebnisse aus [Schritt 14](QS-4.0.0.md) beziehen sich auf ältere Binärdateien. Die neuen Archive liegen separat in `tmp/step17/release`. Die Versionsnummer entspricht der Vorgabe des Installers. Es gab keine Veröffentlichung und keine Signatur mit dem Freigabeschlüssel.

## Identität und Build

| Prüfling | SHA-256 |
| --- | --- |
| Server 4.0.0 | `f7ef56678ff0e5c97b9045468419b4d4c1a74f14ffa3b4161e008df6c343ee2c` |
| Jarbor-4.0.0-windows-x64.zip | `4d0df01e0656821d72526b43405659ee81ac31113b5a4ca0f8bd8707599e42e4` |
| Jarbor-4.0.0-linux-x64.tar.gz | `6517882466f7b1d79abe1ce93feea3c2fe47c5baf95de15386fe05638105e1ab` |
| Server 3.9.0 aus beiden Originalarchiven | `e20fb1bdc334be7fadd79b6f9fdd8358f6c9da340ad500c56a0e0f7b01f4c69e` |

Unter Windows x64 mit Java 21.0.13.1 und PostgreSQL 17.12 lief nach `npm ci` der Build `mvn -B -ntp "-Ppostgres-it,coverage" "-Djarbor.it.postgres=local" clean verify`. Alle 271 regulären und 16 Integrationstests bestanden ohne Auslassungen. Die Abdeckungsgrenzen sind erfüllt. Im Server wurden 50,46 % der Zeilen und 38,68 % der Zweige erreicht. Die Modulprüfung bestätigte fünf Module, 39 Web-Ressourcen, die CLI und zyklenfreie Pakete.

Die [Stückliste](Jarbor-4.0-Schritt17.cdx.json) ließ sich bytegenau reproduzieren. [OSV und npm audit](QS-Release-4.0-Abgleich.json) meldeten am Prüftag keine Treffer bei den 120 externen Koordinaten bzw. im Web-Lockfile. Die eingebetteten nativen Laufzeiten erfordern eine eigene Bewertung. [Archivprüfung](../qa/release_candidate.py) mit 1.832 ZIP- und 1.403 TAR-Einträgen, übereinstimmenden Versionen und identischem Server-JAR. Signaturtests verwendeten kurzlebige Testschlüssel.

[Flyway und JPA](../qa/flyway.py) bestanden einschließlich Rücksicherung der Formate 1 bis 6, vier negativer Rücksicherungen und 122 Prüfungen der Bereinigung. Der erste Lauf im Sandboxpfad mit Ausrufezeichen erreichte die erwartete Prüfung der PostgreSQL-Konfiguration nicht. Der Wiederholungslauf mit regulärem Testpfad bestand unverändert. Vite und Node benötigten ebenfalls einen regulären Prozesskontext für `realpath`, QEMU für die WHPX-Beschleunigung.

## Linux

Debian 12.15 x86-64 in einer QEMU-VM unter WHPX, ohne externe Netzwerkschnittstelle. Für die Pakettests liefen die Prozesse als `depot`. Signierte Neuinstallation, Ersteinrichtung, beide Startbefehle, Anmeldung und Stopps bestanden. Update von 3.9.0 mit POM-Quellen, Build-Verweisen, Pfadrechten, Suche und Integritätsprüfung sowie separate Rücksicherung unter 3.9.0 bestanden. Die Prüfung lehnte 3.8.0 vor der Datenprüfung ab. Der Signaturtest bestätigte zwölf Ablehnungen ohne Installationsreste.

Zusätzlicher Test mit eigenem VM-Overlay, vorhandenem Dienstkonto, frischem Datenverzeichnis und aktualisierter Paket-Unit. [Dienstprüfung](../qa/linux-service.py) vor und nach Dienstneustart sowie nach vollständigem Aus- und Einschalten der VM mit geänderter Boot-ID bestanden. Die Unit war aktiviert, das Konto `depot` besaß den Java-Prozess und dessen Listener auf Port 8181. Bereitschaft bestätigt, kein automatischer Neustart und keine Fehler im Dienstjournal des zweiten Starts. Der JAR-Hash stimmte nach dem Booten weiterhin überein. Das Stoppen hinterließ keine PostgreSQL-PID-Datei.

## Windows

Die [Dienstprüfung](../qa/windows-service.ps1) meldete keinen registrierten Dienst auf dem Entwicklungsrechner. Der Konsolentest von `DepotService.exe` und `Jarbor.cmd` bestand mit Ersteinrichtung, Neustart, Anmeldung und Stopp. Der erste Upgrade-Versuch brach an der Portprüfung vor dem Update ab, weil eine zusätzliche QS-Instanz 55439 belegte.

Im ersten HTTP-Lauf innerhalb der Windows-Sandbox stürzte Java beim zweiten Herunterfahren in `ProcessImpl.create` mit `EXCEPTION_INVALID_HANDLE` ab. Der Stack führte über `LocalDatabase.close` zum Start von `pg_ctl`. Der zurückgebliebene PostgreSQL-Prozess des Wegwerftests wurde anhand von PID, Datenverzeichnis und Port identifiziert und beendet. Die genaue Ursache ist offen.

Die HTTP-Suite mit lokal angepasster Startumgebung aus dem [CI-Ablauf](../.github/workflows/qa.yml) bestand anschließend außerhalb der Sandbox mit 14 Serverstarts und Stopps einschließlich zeitgesteuerter Bereinigung, Katalog mit 2.500 Modulen, Zugriffsschutz, Build-Prüfungen, Konfigurationswechsel, Reparatur und Sicherungen. Der separate Sicherheitslauf bestand nach Bereitstellung des vorhandenen axe-core im Modulsuchpfad. Er enthält HTTPS, 125 OIDC-Prüfungen mit 14 Code-Austauschen, die Betriebsansicht in vier Fenstergrößen von 320 bis 1.440 Pixel Breite, Spring Security, Monitoring, Remote-Repositories, Konten und Einstellungen.

Der isoliert wiederholte Update-Test von 3.9.0 auf 4.0.0 einschließlich separater Rücksicherung unter 3.9.0 bestand. Pfadgrenzen, Eigenschaften, POM-Quellen, Suchergebnisse, Builds und Integritätsverlauf blieben überprüfbar. Die Tests lehnten ein Update von 3.8.0 und zwölf ungültige Signatur- bzw. Installationsfälle ab.

## Wiederanlauf aus den Paketen

[Wiederanlauftest](../qa/restart.mjs) vom Stopp bis zum ersten bestätigten Lesezugriff mit übereinstimmendem SHA-256. Je Plattform wurde dasselbe zuvor bestätigte Artefakt zweimal geprüft.

| System | Geplanter Stopp | Java-Abbruch und kontrollierter PostgreSQL-Stopp | Fehlende Artefakte |
| --- | ---: | ---: | ---: |
| Windows x64 | 11,997 s | 14,188 s | 0 |
| Debian x64 | 9,012 s | 10,282 s | 0 |

Ein einzelnes bestätigtes Artefakt bei intaktem Datenverzeichnis liefert keine allgemeine RPO-Garantie. Ein Stromausfall oder Verlust des Speichermediums war kein Bestandteil dieses Tests.

## Lastprofil

[Messablauf](../qa/benchmark.py) je Betriebssystem mit der Reihenfolge 3.9, 4.0, 4.0, 3.9. Jeder Lauf erhält eine eigene Kopie eines unter 3.9 angelegten Katalogs mit 20.000 Einträgen. Gleiche Server-JARs, Messsonde, vier für die JVM sichtbare Prozessoren, G1, 256 bis 768 MiB Heap und zehn Datenbankverbindungen. Unter Debian liefen Client und Server gemeinsam in der VM mit 2.290 MiB RAM. Der Vergleich gilt jeweils innerhalb einer Plattform. Die Startzeit schließt den Datenbankstart und bei 4.0 die erstmalige Migration ein.

Nach dem Aufwärmen folgen je Lauf 2.872 Anfragen mit fester Arbeitsmenge und ein 30-Sekunden-Mix mit 16 parallelen Clients. Der Generator begrenzt auf 100 Starts je 100 ms. Die CPU-Zeit bezieht sich auf den Java-Prozess. PostgreSQL und Client sind darin nicht enthalten. Die Heap-Spitze ist der höchste abgetastete Wert, kein Maß für dauerhaft gebundenen Speicher. Die Tabellen mitteln jeweils zwei Läufe, auch bei den Laufperzentilen. Positive Zeitdifferenzen bedeuten längere Laufzeiten. Zwei Wiederholungen genügen nicht für eine belastbare Kapazitätsprognose.

Die Rohdaten führen den neuen Windows-Build als `4.0-dev`. Sein SHA-256 entspricht dem Server 4.0.0 in beiden Paketen. Die Einzelwerte stehen je Version in zeitlicher Reihenfolge. Die Zahl nach × bezeichnet parallele Clients.

### Windows

[Messdaten](QS-Release-4.0-Windows.json) · 131.266 gewertete Anfragen.

| Messwert | 3.9 Einzelwerte | 4.0 Einzelwerte | Ø 3.9 | Ø 4.0 | Änderung |
| --- | ---: | ---: | ---: | ---: | ---: |
| Start mit Datenbank (s) | 3,562 / 3,031 | 8,375 / 11,718 | 3,30 | 10,05 | +204,8 % |
| CPU, fest (s) | 7,797 / 6,016 | 11,281 / 13,953 | 6,91 | 12,62 | +82,7 % |
| Dauer, fest (ms) | 3725,67 / 2914,23 | 4263,92 / 4561,63 | 3319,95 | 4412,77 | +32,9 % |
| Anfragen/s | 999,73 / 999,6 | 996,29 / 995,93 | 999,66 | 996,11 | -0,4 % |
| p50 (ms) | 6,21 / 5,77 | 7,62 / 6,21 | 5,99 | 6,92 | +15,4 % |
| p95 (ms) | 12,63 / 11,67 | 18,93 / 17,37 | 12,15 | 18,15 | +49,4 % |
| p99 (ms) | 16,38 / 15,43 | 26,67 / 24,87 | 15,90 | 25,77 | +62,0 % |
| Heap-Spitze (MiB) | 176,6 / 173,9 | 223,4 / 224,4 | 175,25 | 223,90 | +27,8 % |
| CPU (ms/Anfrage) | 1,27137 / 1,33803 | 2,44643 / 2,10472 | 1,30 | 2,28 | +74,4 % |
| Abruf × 1 (ms, p95) | 3,06 / 1,87 | 2,86 / 3,53 | 2,46 | 3,19 | +29,6 % |
| Abruf × 8 (ms, p95) | 6,37 / 5,15 | 6,61 / 7,43 | 5,76 | 7,02 | +21,9 % |
| Abruf × 16 (ms, p95) | 12,39 / 8,17 | 15,88 / 13,47 | 10,28 | 14,68 | +42,8 % |
| PUT × 8 (ms, p95) | 20,82 / 15,4 | 36,41 / 41,05 | 18,11 | 38,73 | +113,9 % |
| Mix × 1 (ms, p95) | 8,41 / 7,46 | 9,12 / 9,45 | 7,94 | 9,29 | +17,0 % |
| Mix × 8 (ms, p95) | 16,73 / 12,99 | 18,58 / 20,33 | 14,86 | 19,45 | +30,9 % |
| Mix × 16 (ms, p95) | 23,49 / 18,38 | 24,39 / 25,89 | 20,93 | 25,14 | +20,1 % |
| Exakt × 1 (ms, p95) | 2,92 / 3,72 | 4,01 / 4,56 | 3,32 | 4,29 | +29,1 % |
| Fragment × 1 (ms, p95) | 8,81 / 8,52 | 9,66 / 11,04 | 8,66 | 10,35 | +19,4 % |
| Detail × 1 (ms, p95) | 2,62 / 2,94 | 5,28 / 4,54 | 2,78 | 4,91 | +76,6 % |

### Linux

[Messdaten](QS-Release-4.0-Linux.json) · 115.774 gewertete Anfragen.

| Messwert | 3.9 Einzelwerte | 4.0 Einzelwerte | Ø 3.9 | Ø 4.0 | Änderung |
| --- | ---: | ---: | ---: | ---: | ---: |
| Start mit Datenbank (s) | 5,016 / 4,014 | 10,63 / 7,214 | 4,52 | 8,92 | +97,6 % |
| CPU, fest (s) | 10,2 / 7,51 | 13,54 / 11,56 | 8,86 | 12,55 | +41,7 % |
| Dauer, fest (ms) | 10233,7 / 7093,4 | 7800,06 / 6607,52 | 8663,53 | 7203,79 | -16,8 % |
| Anfragen/s | 756,74 / 988,57 | 854,86 / 874,84 | 872,65 | 864,85 | -0,9 % |
| p50 (ms) | 18,41 / 11,42 | 15,17 / 15,4 | 14,91 | 15,29 | +2,5 % |
| p95 (ms) | 42,05 / 24,19 | 37,3 / 36,46 | 33,12 | 36,88 | +11,4 % |
| p99 (ms) | 63,27 / 33,82 | 55,74 / 54,26 | 48,55 | 55,00 | +13,3 % |
| Heap-Spitze (MiB) | 176 / 175,3 | 221 / 224,1 | 175,65 | 222,55 | +26,7 % |
| CPU (ms/Anfrage) | 1,72412 / 0,966198 | 1,98666 / 1,95818 | 1,35 | 1,97 | +46,6 % |
| Abruf × 1 (ms, p95) | 14,87 / 6,05 | 6,26 / 4,64 | 10,46 | 5,45 | -47,9 % |
| Abruf × 8 (ms, p95) | 20,48 / 15,66 | 30,68 / 14,17 | 18,07 | 22,43 | +24,1 % |
| Abruf × 16 (ms, p95) | 20,24 / 25,6 | 47,16 / 29,39 | 22,92 | 38,27 | +67,0 % |
| PUT × 8 (ms, p95) | 71,68 / 54,78 | 100,7 / 80,6 | 63,23 | 90,65 | +43,4 % |
| Mix × 1 (ms, p95) | 17,39 / 13,74 | 16,91 / 16,07 | 15,57 | 16,49 | +5,9 % |
| Mix × 8 (ms, p95) | 43,69 / 31,96 | 31,71 / 34,95 | 37,83 | 33,33 | -11,9 % |
| Mix × 16 (ms, p95) | 54,4 / 39,38 | 49,33 / 42,98 | 46,89 | 46,16 | -1,6 % |
| Exakt × 1 (ms, p95) | 11,65 / 2,32 | 2,76 / 2,81 | 6,99 | 2,79 | -60,1 % |
| Fragment × 1 (ms, p95) | 10,9 / 5,18 | 6,3 / 7,72 | 8,04 | 7,01 | -12,8 % |
| Detail × 1 (ms, p95) | 6,66 / 3,4 | 7,84 / 6,35 | 5,03 | 7,09 | +41,1 % |

## Bewertung und Freigabe

Insgesamt 247.040 erfolgreiche gewertete Anfragen, davon 224.064 im Lastmix und 22.976 in festen Phasen. Alle acht Durchgänge bestätigten 394 Dateien bytegenau, konkurrierende Erstablagen und anschließende Betriebsbereitschaft. Keine Messlücken laut Stichprobenprüfung. Alle acht Durchgänge erreichten mindestens zeitweise das Clientlimit. Der Durchsatz lässt damit keine Aussage über die Sättigungsgrenze zu.

Unter Windows lag die p95-Latenz beider 4.0-Läufe im Lastmix über beiden 3.9-Läufen. Unter Linux kehrte sich die Reihenfolge bei Durchsatz und p95 zwischen den Paaren um. Der 3.9-Durchsatz schwankte dort zwischen 757 und 989 Anfragen/s. Aus den Linux-Mittelwerten lässt sich kein verlässlicher Geschwindigkeitsvorteil ableiten.

In allen vier Paaren benötigte 4.0 für die feste Arbeitsmenge mehr JVM-CPU-Zeit. Auch die p95-Zeiten für acht parallele PUTs und 16 parallele Abrufe stiegen in jedem Paar. Die feste Arbeitsmenge war unter Linux trotz höherer CPU-Zeit im Mittel schneller fertig. Die Messung erlaubt keine kausale Zuordnung zum ORM, zu Spring Security oder zu einzelnen SQL-Abfragen.

**Vor einer Freigabe bleiben folgende Punkte offen.**

1. Parallele Veröffentlichungen und Downloads mit JVM-Profiling und PostgreSQL-Messwerten untersuchen. Nach der Optimierung das Profil wiederholen und ergänzend auf dedizierter Hardware mit separatem Lastgenerator und vorab vereinbarten Leistungsgrenzen messen.
2. Unter Windows auf einem isolierten Diensthost den Service Control Manager mit Dienstkonto, Stopp, Protokollierung und Betriebssystemneustart prüfen. Den Fehler beim Erzeugen des Prozesses zum PostgreSQL-Stopp mit verschiedenen Standardhandles nachstellen und den Datenbankstopp verifizieren.
3. Beide CI-Builds aus dem festgeschriebenen Quellstand einschließlich Linux mit Testcontainers durchführen. Proxy, TLS, OIDC, echte Maven-Quellen und CI-Clients im Zielnetz abnehmen. Mehrstündige Last, Fehlerrate und Wiederherstellung auf separatem System gegen vereinbarte RTO- und RPO-Ziele prüfen.
4. Bei einem neuen Build Binärnachweise und Stückliste erneuern. Erst nach fachlicher Freigabe die finale Prüfsummenliste extern signieren und unabhängig verifizieren.

Die lokalen Detailprotokolle liegen in `tmp/step17`. Die Wiederholungsläufe sind in `rebuild.log`, `flyway.log`, `http2.log`, `extra2.log`, `win2.log` (bis einschließlich Neuinstallation) und `win3.log` (Update und Wiederanlauf) dokumentiert. Die VM-Protokolle liegen unter `linux/pkg-ine4kcn5`, `service/pkg-1y23ovwl` und `bench/abba-t13aytkh`. Die Prüfungen veränderten keine Produktivinstallation.
