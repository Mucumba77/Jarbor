# Depot 1.5.0 · Abnahme

[Bedienung](../README.md) · [Repository-Vorschau](Repository-Vorschau-API.md) · [OpenAPI-Teilbeschreibung](OpenAPI-1.5.json) · [Prüfsummen](../release/SHA256SUMS-1.5.0.txt)

## Ziel und Abgrenzung

Abschnitt 9 des [Produktkonzepts](../output/pdf/Maven-Produktkonzept.md) fordert die Prüfung von Auswirkungen auf virtuelle Gruppen vor dem Speichern. Der Administrator kann einen Maven-Pfad aus dem Abrufverlauf übernehmen oder frei eingeben und den heutigen Bestand mit seinem Entwurf vergleichen. Die [Implementierung](../jarbor-server/src/main/java/dev/jarbor/maven/RepositoryPreview.java) liest beide Varianten innerhalb einer schreibgeschützten PostgreSQL-Transaktion mit wiederholbarer Sicht. Für Quellenauswahl und Gültigkeit des Caches gelten die gleichen Funktionen wie beim Download.

Der Vergleich umfasst die lokal gespeicherten Dateien, die Konfiguration der Lesewege und die gespeicherten Cache-Fristen. Er bewertet weder individuelle Benutzerrechte noch die tatsächliche Verfügbarkeit der externen Quelle. Ein Wechsel der Quelle und ein Wechsel des Inhalts sind verschiedene Ergebnisse. Bei zusammengeführten Metadaten vergleicht Depot die Beiträge, ohne XML-Dateien zusammenzusetzen. Der Umfang ist in der [Schnittstellenbeschreibung](Repository-Vorschau-API.md) dokumentiert.

## Funktion und Rechte

- Web-Build mit TypeScript und Vite sowie Maven mit JDK 21 erfolgreich. 82 Java-Tests ohne Fehler oder ausgelassene Tests. Die [sieben neuen Tests](../jarbor-server/src/test/java/dev/jarbor/maven/RepositoryPreviewTest.java) prüfen u. a. Ablaufzeitpunkt, interne Gruppen, Reihenfolge, Hashvergleich, Snapshot-Bindung und Metadaten.
- Die [HTTP-Prüfung](../qa/preview.mjs) bestand im Windows-Paket mit 192 Antworten plus 34 aus der [lokalen HTTPS-Testquelle](../qa/remote.mjs). Geprüft wurden alle sieben Änderungsarten, tatsächliche Downloads vor und nach dem Speichern, Gruppenpräfixe, Prüfsummen, 1.500 Zeichen plus Endung, Snapshot-Metadaten, abgelaufene und fehlende Cache-Einträge. Während der Vorschau wurde kein Verbindungsversuch zur überwachten Testquelle beobachtet.
- Eine veraltete Revision liefert HTTP 409. Bei Wiederanlage unter demselben Schlüssel wechselt die Instanz-ID. Administratoren sehen die aktuelle Zuordnung, Lesekonten und technische Schreibzugänge erhalten eine leere Zuordnung und HTTP 403 auf der Vorschau. Die Vorschau akzeptiert weder Verbindungs- noch Anmeldedaten.
- Das [Update von 1.4](../qa/package.mjs) erhielt POM, Eigenschaften, Build-Verweise, Pfadberechtigung, Sicherung, Aktivitäten und historische Abrufberichte. Eine simulierte Deaktivierung änderte die Revision nicht. Nach einem weiteren Neustart blieben die Diagnosen erhalten. Eine getrennte Ersteinrichtung mit anschließendem Neustart, Anmeldung und Stopp gelang.
- Gegen das Windows-Paket wurden außerdem 141 HTTP-Antworten für [Repositories](../qa/repositories.mjs), 203 für [Aktivitäten](../qa/activities.mjs) und 245 für die [Abrufdiagnose](../qa/retrievals.mjs) einschließlich HTTPS-Unterlauf geprüft. Die OpenAPI-Teilbeschreibung wurde mit Ajv anhand der Entwürfe einer Neuanlage und einer Änderung sowie der zugehörigen Antworten, der Aktivitäten, der POM-Ansicht und des Abrufberichts geprüft. Für CSV wurden Medientyp und Kopfzeile geprüft.
- Die [POM-Prüfung](../qa/dependencies.mjs) umfasste 123 HTTP-Antworten. Die Aufbewahrungsprüfung der historischen Abrufe wurde mit 100.001 Datensätzen an den Grenzen von 30 Tagen und 100.000 Einträgen wiederholt. Alle zwölf [Maven- und Gradle-Tests](../qa/maven/pilot.mjs) einschließlich Release, Snapshot, Parent-POM, BOM, Plugin und Wiederholung mit abgeschalteter Quelle und leerem Maven-Cache bestanden. Der technische Testzugang wurde widerrufen.

## Oberfläche

Der [Browserablauf](../qa/preview-browser.mjs) prüft in Chrome Administrationszugriffe bei 1.440, 390 und 320 Pixeln und ein Lesekonto bei 320 Pixeln. Ein verspäteter Vergleich darf den aktuellen Entwurf nicht überschreiben. Enter im Pfadfeld prüft ausschließlich den Entwurf. Die Prüfung umfasst alte Links nach Neuanlage, einen bereits offenen Entwurf, Fokus, ungültige Pfade, eine inzwischen geänderte Revision und den Ausschluss von Zugangsdaten im Vergleichsaufruf.

Design und UI/UX wurden mit Testdaten bei 320, 390, 620, 621, 768 und 1.440 Pixeln sowie 568 × 320 kontrolliert. Beim Wechsel vom Desktop- ins Mobilformat kann nach dem Umbruch erneut gescrollt werden. Der [Rundgang](../qa/journeys-browser.mjs) im Paket umfasste auch Übersicht, Sicherungszeitplan, beide Kartenrichtungen, Maven-Suche und Modulnavigation.

[Übernahme](1.5/uebernahme.png) · [Vergleich](1.5/vergleich.png) · [Mobilansicht](1.5/mobil-vorschau.png)

Die [allgemeine Bedienprüfung](../qa/experience-browser.mjs) bei 1.366 und 320 Pixeln ergab mit Admin- und Lesekonto 46 Seitenaufrufe und 76 Dialoge. Bei 160 Läufen von axe-core 4.14.1 gab es keine automatisch festgestellten Verstöße. 77 Einzelprüfungen zum Farbkontrast blieben maschinell unentschieden. Auch bei zusätzlich geöffneten Suchwegen und ungültiger Pfadeingabe gab es keine automatischen Befunde, aber offene Kontrastprüfungen. Für sichtbare Textknoten der aufgeklappten Vorschau mit unbekannter Remote-Quelle ergab die Stichprobe bei 1.440 Pixeln anhand der CSS-Farben mindestens 6,20 zu 1. Diese Kontrollen ersetzen keine vollständige Prüfung auf Barrierefreiheit.

## Katalogprobe

Der [Katalogtest](../qa/maven-catalog.mjs) mit `DEPOT_QA_PREVIEW_CATALOG=1` schrieb 2.500 kleine Testdateien mit fünf parallelen Clients in 4,519 Sekunden. Die Vorschau simulierte einen ausschließenden Gruppenfilter für 31 verschiedene Pfade. Das ursprüngliche Repository und zwölf virtuelle Gruppen meldeten jeweils den erwarteten Trefferverlust. Ein Vergleich der Repository-Daten vor und nach dem Durchlauf bestätigte den unveränderten Stand.

| Lokales HTTP mit Administrationssitzung | Erster Aufruf | Median der folgenden 30 | 95. Perzentil |
| --- | ---: | ---: | ---: |
| Vorschau mit zwölf Gruppen | 3,57 ms | 2,86 ms | 3,41 ms |
| Exakte Artifact-ID | 5,38 ms | 3,80 ms | 4,40 ms |
| Teil der Artifact-ID | 3,12 ms | 2,75 ms | 3,61 ms |
| Kein Treffer | 3,08 ms | 3,18 ms | 4,21 ms |
| Kombinierter Filter, letzte Seite | 6,17 ms | 5,45 ms | 6,18 ms |

Diese Stichprobe belegt keine Leistungsgrenze für den Produktionsbetrieb. Ein repräsentativer Katalog und Last im Zielnetz stehen aus.

## Auslieferung

Beide Archive stimmen mit ihren SHA-256-Summen überein. Alle 1.815 entpackten Windows-Dateien stimmen mit dem ZIP überein. Das Linux-Archiv enthält 1.130 reguläre Dateien und 159 interne Verknüpfungen. Beide Pakete enthalten dasselbe Server-JAR und die 15 Dateien des Web-Builds. Der Test verwendete eigene temporäre Datenverzeichnisse auf Windows x64, das eingebettete PostgreSQL und den Windows-Diensthost im Konsolenmodus. Die Installation als Systemdienst mit Rechnerneustart und der Lauf unter Linux mit systemd wurden nicht durchgeführt. Vorhandene Installationen und Produktivdaten blieben unverändert.
