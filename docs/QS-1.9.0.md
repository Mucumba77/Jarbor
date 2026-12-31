# Depot 1.9.0 · Abnahme

[Bedienung](../README.md) · [Prüfplan und Verlauf](Integritaet-API.md) · [Monitoring](Monitoring-API.md) · [OpenAPI](OpenAPI-1.9.json) · [Prüfsummen](../release/SHA256SUMS-1.9.0.txt)

## Ziel

Als nächsten Schritt für Betrieb und Wiederanlauf nach den Abschnitten 10 und 11 des [Produktkonzepts](../output/pdf/Maven-Produktkonzept.md) haben wir planbare Integritätsprüfungen, einen begrenzten Berichtsverlauf und Meldungen zu Schäden und ausgefallenen Prüfungen gewählt. Der Zeitplan ist zunächst ausgeschaltet. Es gibt keine automatische Reparatur. Für die [Einzelreparatur](Reparatur-API.md) gilt weiterhin nur der aktuelle vollständig abgeschlossene Lauf.

## Funktionsprüfung

- TypeScript, Vite und Maven mit JDK 21 erfolgreich. 100 Java-Tests ohne Fehler oder ausgelassene Tests. Die [fünf Kalendertests](../jarbor-server/src/test/java/dev/jarbor/operations/IntegrityPlanTest.java) prüfen tägliche und wöchentliche Termine, Tages- und Jahreswechsel, die einstündige Wartefrist sowie die Zeitumstellungen in Berlin.
- Die QS prüfte die gemeinsame Transaktion für Terminfortschreibung und Auftragsstart, die Bindung an die aktuelle Planrevision, die Migration des Berichts aus 1.8 und die Trennung von Verlauf und Alarmzustand im [Prüfplan](../jarbor-server/src/main/java/dev/jarbor/operations/IntegrityPlan.java) und der [Auftragsverarbeitung](../jarbor-server/src/main/java/dev/jarbor/operations/Integrity.java).
- Der [HTTP-Test](../qa/integrity-plan.mjs) bestand im Windows-Paket 186 Prüfungen einschließlich Statusabfragen. Ein echter Termin startete eine Prüfung. Herkunft und Folgetermin stimmten. Der Test prüfte unter anderem Lesekonto, Sitzungsprüfung, konkurrierende Änderungen, ungültige Zeiten und den Export. Nach 31 Läufen blieben die jüngsten 30 erhalten. Aus einem alten Bericht ließ sich keine Reparatur anstoßen.
- Eine eigene Testdatei wurde zeitweise aus dem erwarteten Pfad genommen. Die kritische Meldung blieb nach dem Quittieren und auch nach einem abgebrochenen Folgelauf bestehen. Erst die vollständige fehlerfreie Prüfung nach Rückgabe der Datei löste sie auf.
- Für den Neustarttest wurde in einer isolierten Entwicklungsdatenbank ein Termin kurz vor dem Stopp gesetzt. Nach dem Wiederanlauf war der überfällige Termin übersprungen, der nächste Termin lag in der Zukunft. Das Monitoring meldete den Ausfall. Die nächste erfolgreiche Prüfung löste die Warnung auf.
- In derselben Testdatenbank wurde das Einfügen eines Endberichts vorübergehend blockiert. Der Start einer weiteren Prüfung lieferte HTTP 503. Nach Freigabe wurde derselbe Bericht genau einmal im Verlauf gespeichert. Der JSON-Export stimmte mit dem ursprünglichen Auftrag überein.

## Oberfläche

Im Windows-Paket speicherte Chrome einen Wochenplan für Sonntag um 03:30 Uhr in Europe/Berlin. Der Server lieferte für den nächsten Termin den 27. Dezember 2026 um 02:30 UTC. Der heruntergeladene Bericht entsprach dem vollständigen historischen API-Ergebnis. Plan, Änderung, Verlauf und ursprünglicher Bericht wurden gegen die Schemas geprüft.

| Ansicht | Desktop | Mobil |
| --- | --- | --- |
| Wochenplan | [Dialog](1.9/pruefplan.png) | [Dialog](1.9/mobil-pruefplan.png) |
| Nächster Termin | [Speicher](1.9/speicher.png) | [Prüfstatus](1.9/mobil-verlauf.png) |
| Berichtsauswahl | [Prüfverlauf](1.9/verlauf2.png) | [Prüfverlauf](1.9/mobil-verlauf2.png) |

Design und UI/UX prüften die Integration im Speicherbereich, die Navigation vom Monitoring und die Paketbilder. Der Designer überprüfte simulierte Zustände bei zwölf Breiten von 320 bis 1.440 Pixeln, einschließlich unterschiedlicher Zeitzonen für Browser und Server. Der [Browser-Test](../qa/integrity-plan-browser.mjs) kombiniert reale Lesezugriffe mit simulierten Zuständen für Änderungen, überholte Revisionen, Fälligkeit, Rechteverlust, Verweise aus dem Monitoring und Download. Er lief bei 1.440 × 900, 390 × 844 und 320 × 700 Pixeln.

## Regressionen

- [Monitoring](../qa/monitoring.mjs) bestand 126 HTTP-Prüfungen, die [Speicherverwaltung](../qa/storage.mjs) 234, die [Einzelreparatur](../qa/repair.mjs) 130 und die [Integritätsprüfung](../qa/integrity.mjs) 227. Die Zahl der Statusabfragen hängt von der Laufzeit ab. Die Prüfung von 101 Fehlern bestätigte die Begrenzung auf 100 Details.
- [Aktivitäten](../qa/activities.mjs) bestanden 203 HTTP-Prüfungen, die [Quellenvorschau](../qa/preview.mjs) 172 und die [POM-Abhängigkeiten](../qa/dependencies.mjs) 123. Abrufdiagnose und Quellenvorschau wurden gegen lokale Daten geprüft.
- Der [Sicherungstest](../qa/backups.mjs) bestand 105 HTTP-Prüfungen und verglich die Prüfsummen von 160 Objekten in einem separaten Ziel. Für diese Sicherung war der wöchentliche Prüfplan eingeschaltet. Beide Testarchive hatten Format 4, die Haltefristen für verwaiste Objekte betrugen 7 und 14 Tage. Die Gesamtprüfsummen und jeweils 19 im Manifest vermerkte Prüfsummen stimmten überein.
- Der [Oberflächentest](../qa/experience-browser.mjs) mit Admin- und Lesekonto deckte 46 Seitenaufrufe und 76 Dialoge ab. 160 Läufe von axe-core 4.14.1 meldeten keine automatischen Verstöße. Bei 76 Regelprüfungen zum Farbkontrast war das Ergebnis maschinell unentschieden. Das temporäre Lesekonto wurde anschließend entfernt.
- Alle zwölf [Maven- und Gradle-Tests](../qa/maven/pilot.mjs) bestanden. Geprüft wurden Releases, Snapshots, Metadaten, CI-Meldung, Parent-POM, BOM, Plugin und der erneute Build mit leerem Maven-Cache und abgeschalteter Quelle. Der technische Testzugang wurde widerrufen.
- Die wiederhergestellte Instanz startete mit leerem Prüfverlauf und ausgeschaltetem Zeitplan. Die Haltefrist von 14 Tagen blieb erhalten. Papierkorb, Eigenschaften, zwei Releases und der Snapshot entsprachen dem Stand der Sicherung. Der Kontrolllauf prüfte 160 von 160 Objekten und las 134.336.501 Bytes ohne Fehler. Der Export entsprach dem Status.

## Pakete

Die unabhängige QS bestätigte die Prüfsummen der beiden 1.9-Archive und der [1.8-Archive](../release/SHA256SUMS-1.8.0.txt). Alle 1.815 Dateien im ausgepackten Windows-Paket stimmten mit dem ZIP überein. Das Linux-Paket enthält 1.130 reguläre Dateien und 159 interne auflösbare Verknüpfungen. Dateirechte, Inventare, Starter, PostgreSQL, JRE, Version, JAR und 17 Webdateien wurden kontrolliert.

Der [Installationstest](../qa/package.mjs) bestätigte unter Windows die Neuinstallation und das Update von 1.8.0. Der Diensthost lief im Konsolenmodus. Der bisherige Bericht war nach dem Update einmal im Verlauf enthalten. Beim erneuten Start blieben die Kennungen und die Reihenfolge beider Berichte, der Wochenplan samt nächstem Termin sowie die historische Abrufdiagnose erhalten. Auch POM, Eigenschaften, Build, Pfadberechtigung, Sicherung und Haltefrist wurden kontrolliert.

## Grenzen

Die Laufzeittests erfolgten unter Windows x64 mit isolierten Datenverzeichnissen und integriertem PostgreSQL 17. Linux wurde statisch geprüft. Der Betrieb mit systemd sowie der Rechnerneustart mit installiertem Windows-Dienst sind offen. Die Tests ersetzen keine vollständige manuelle Abnahme der Barrierefreiheit und keine Lastmessung mit dem produktiven Katalog.

Der Prüfplan verwendet die Serverzeitzone. Eine laufende Sicherung verzögert den automatischen Prüfstart. Eine später begonnene Sicherung kann parallel lesen. Zur Begrenzung der E/A-Last sind getrennte Zeitfenster sinnvoll. Die Grenze des einstündigen Wartefensters wurde mit Zeitwerten getestet. Eine reale einstündige Blockierung wurde nicht nachgestellt.
