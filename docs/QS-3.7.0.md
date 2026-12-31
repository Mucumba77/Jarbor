# Jarbor 3.7.0 · Prüfbericht zu Abhängigkeitsgraphen und Versionskonflikten

[Bedienung und API](Abhaengigkeitsgraph.md) · [OpenAPI](OpenAPI-3.7.json) · [Prüfsummen](../release/SHA256SUMS-3.7.0.txt) · [Roadmap](Roadmap.md)

**Lokaler Teststand.** Die Prüfungen verwendeten isolierte Instanzen, Testkonten und eigens angelegte POMs. Die beiden Archive sind unsigniert. Für Signatur- und Updatetests wurden kurzlebige Testschlüssel erzeugt.

## Maven und Zugriffsrechte

Der [Abgleich mit Maven](../qa/resolution.mjs) erzeugte mit Maven 3.9.9 und dem Maven Dependency Plugin 3.8.1 offline 21 Referenzbäume. Die Auswahl von Gruppe, Artefakt, Version, Scope, Endung und Classifier stimmte in allen 21 Fällen mit den gewählten Knoten des Graphen sowie der bisherigen Einzelprüfung überein. Das prüft die wirksamen Abhängigkeiten. Die verworfenen Pfade wurden zusätzlich anhand eigener Erwartungen geprüft. Der Lauf der Einzelprüfung umfasste 236 HTTP-Prüfungen. Die [direkte Ansicht](../qa/dependencies.mjs) bestand weitere 123 HTTP-Prüfungen.

Der [Graphentest](../qa/graph37.mjs) bestand 77 HTTP-Prüfungen einschließlich Testdaten. Die QS prüfte die folgenden Fälle.

| Fall | Beobachtung |
| --- | --- |
| Gleich lange Wege | Im Versandportal gewinnt 2.1.0. Nach Vertauschen der Deklarationen gewinnt 2.3.0. Beide gegensätzlichen Pfade führen zur jeweiligen Quell-POM. |
| Kürzerer Weg | Die direkte Abhängigkeit 2.3.0 gewinnt gegen den indirekten Verweis auf 2.1.0. |
| Versionsverwaltung | Das Profil ladenetz importiert die BOM und setzt beide Anforderungen auf 2.4.0. Die Anzeige nennt zwei Änderungen, eine Mehrfachreferenz und keinen Konflikt. |
| Versionsbereich | Der erste Durchlauf wertete jede weitere verfügbare Version in einem Bereich als Konflikt. Die korrigierte Projektion zeigt bei `[2.0,2.4.0)` mit 2.1.0 und 2.3.0 nur die gewählte 2.3.0. Ein eigener [Java-Test](../jarbor-server/src/test/java/dev/jarbor/analysis/DependencyGraphTest.java) deckt auch die Auswahl über einen anderen Pfad ab. |
| Varianten und Scope | Classifier bleiben getrennt. Ausschnitte nach Scope behalten nötige Zwischenstufen, ohne sie zur Zahl gewählter Abhängigkeiten zu addieren. Ausschlüsse, optionale Abhängigkeiten und Maven-Properties wurden geprüft. |
| Zugriff | Fehlende Projektberechtigung ergibt 404, eine ersetzte POM 409. Bei fehlender Leseberechtigung für eine benötigte POM blieb die Auflösung unvollständig. Nach Vergabe und anschließendem Entzug war der geschützte Fundort wieder unsichtbar. |

Ein weiterer Integrationslauf prüfte eine direkte Festversion zusammen mit einem kompatiblen indirekten Bereich. Die Version erschien einmal gewählt und einmal als Mehrfachreferenz. Bei zwei unvereinbaren Bereichen lautete der Status `incomplete`. Der Abgleich von 20 echten Anfrage- und Antwortpaaren mit den Schemata von OpenAPI 3.0.3 bestand.

## Bedienung

[Graph am Desktop](3.7/1440-graph.png) · [Pfadvergleich](3.7/1440-konflikt.png) · [BOM am Tablet](3.7/768-bom.png) · [Mobilansicht](3.7/390-konflikt.png) · [Tiefer Pfad](3.7/320-tiefe.png)

Design und UI/UX begutachteten die tatsächlichen Ansichten bei 1440 × 900, 768 × 1024, 390 × 844 und 320 × 680 Pixeln. Nach der ersten Runde wurden der Suchhinweis gekürzt und die Zeilenumbrüche der Zähler sowie die Verbindungslinien schmaler Ansichten angepasst.

Die QS prüfte unter anderem die Tastaturbedienung, Rückkehr aus dem POM-Quelltext, beide anfordernden POMs, sieben Ebenen mit langem Modulnamen, 51 Classifier über zwei Seiten, Profilwechsel, erneute Abfrage nach simuliertem 409 und Wechsel zwischen direkter Ansicht und Graph. In 13 axe-Läufen für den Graphen wurden weder Verstöße noch unentschiedene Regelprüfungen gemeldet.

Ein zusätzlicher UI-Test verwendete simulierte Daten mit 20.000 Einträgen und bis zu 160 Ebenen. Blättern, Suche nach dem letzten Eintrag und das Verwerfen verspäteter Antworten nach Wechsel des Projekts oder Scope wurden geprüft. Der Test belegt die Darstellung im Browser. Er misst keine Resolver-Laufzeit für diese Größe.

## Build und Regression

TypeScript, Vite und Maven `clean verify` mit JDK 21 bestanden. Alle 171 Java-Tests liefen ohne Fehler oder Auslassungen. OpenAPI 3.0.3 wurde mit openapi-spec-validator geprüft.

Die lokale Testfolge aus [Jarbor QA](../.github/workflows/qa.yml) deckte unter anderem Remote-Cache, paralleles Veröffentlichen, Monitoring, POM-Index, Katalog mit 2.500 Modulen, Auswirkungsanalyse, CI-Vertrag, Webhooks, Freigaben, Konfigurationswechsel und Wartung ab. Nach der Korrektur der Bereichsauswahl bestand die gesamte Folge erneut mit dem finalen JAR einschließlich der zeitgesteuerten Bereinigung.

Bei der [erweiterten Suche](../qa/search36.mjs) konnte der Test nach dem Entfernen von Filtern vorübergehend die vorherige Zeile sehen. Die Prüfung wartet nun auf die neue Suchantwort und kontrolliert zusätzlich die physische Quelle. Die erweiterte Suche und der Modul-Explorer bestanden anschließend je zwölf axe-Läufe ohne Beanstandungen. Die Browserprüfungen für Maven-Suche, Artefaktverwaltung und Serverbetrieb bestanden ebenfalls.

Beim [anwendungsweiten Browsertest](../qa/experience-browser.mjs) mit 38 Seitenaufrufen und 62 Dialogen gab es in 119 axe-Läufen keine gemeldeten Verstöße. Für 35 Kontrastprüfungen war keine automatische Entscheidung möglich.

## Pakete und Windows

Die unabhängige Archivprüfung bestätigte die SHA-256-Werte und Manifeste mit 1.828 Einträgen unter Windows und 1.302 unter Linux. Beide Archive enthalten das gleiche JAR mit 37 Webdateien und je zwölf Dateien unter `docs/`. Geprüft wurden auch die Ausführungsrechte und 159 Linux-Verknüpfungen.

Der [Signaturtest](../qa/release-signature.mjs) und elf [negative Installationsfälle](../qa/signed-update.mjs) bestanden. Der [Pakettest](../qa/package.mjs) bestätigte die Neuinstallation, den Start über DepotService.exe im Konsolenmodus und Jarbor.cmd, die Abweisung eines falschen Prüfschlüssels und das signierte Update von 3.6.0 auf 3.7.0. Vor und nach einem Neustart lieferten die übernommenen POMs unter eingeschränktem Pfadrecht den erwarteten zweistufigen Testpfad mit passenden SHA-256-Werten. Die separate Rücksicherung auf 3.6.0 bestand.

Beim [Wiederanlauf](../qa/restart.mjs) blieb das bestätigte Testartefakt samt SHA-256 erhalten. Vom geplanten Stopp bis zum geprüften Abruf vergingen 6,050 Sekunden. Nach dem Abbruch des Java-Kindprozesses waren es 5,921 Sekunden einschließlich des kontrollierten Stopps des Testclusters durch das Testwerkzeug. Diese Einzelmessungen erlauben keine Aussage über einen unbeaufsichtigten Wiederanlauf.

## Linux

Die vom Netz getrennte Debian-12-VM startete in QEMU mit einer emulierten CPU und 3.4.0. Der unabhängige Prüfer bestätigte Testsignatur und Prüfsumme vor dem Dienststopp und beim direkten Update auf 3.7.0. Seine temporären Dateien lagen wegen des begrenzten Plattenplatzes in `/dev/shm`. Die Installation prüfte die letzte Sicherung und behielt die vorherigen Programmdateien bei.

Nach dem Update lief der Dienst auf Port 8181 unter dem Benutzer `depot`. systemd meldete `active`, `enabled` und `NRestarts=0`. Anmeldung, Wartungspläne, Prüfsumme des übernommenen Artefakts, Sicherung und die erweiterte Suche wurden bestätigt. Der zusätzliche Linux-Test legte vier POMs an. Der Graph meldete zwei gewählte Abhängigkeiten und einen Konflikt. Die direkt angeforderte Version 2 gewann gegen die indirekte Version 1. Beide Verweise führten zur erwarteten POM-Prüfsumme.

Der Dienst beendete sich erfolgreich, ohne eine PostgreSQL-PID-Datei zu hinterlassen. Die VM fuhr anschließend herunter. Der Rechnerstart erfolgte noch mit 3.4.0. Für 3.7.0 wurde der Dienststart nach dem Update geprüft.

## Grenzen

Die [Betriebsabnahme](Betriebsabnahme.md) bleibt offen. Ausstehend sind ein registrierter Windows-Dienst mit Rechnerneustart, ein natives Linux-Zielsystem, die Klärung der [JVM-Abstürze unter mehrthreadiger QEMU-Emulation in 3.4](QS-3.4.0.md#linux), Dauerlast im Zielnetz, eine vollständige manuelle Kontrast- und Screenreaderprüfung und ein echter Freigabeschlüssel. GitHub Actions und der Vergleich gegen einen externen Artifactory-Server wurden in diesem Durchlauf nicht ausgeführt.
