# JFrog Artifactory und ein eigenes Maven-Repository

## 1. Eigenes Maven-Repository

Ein Produktkonzept für Windows und Linux mit einer modernen Weboberfläche und gezielter Kompatibilität zu Artifactory.

> **Entscheidungsvorschlag.** Einen eigenständigen Maven-Dienst für neue Projekte planen. Der Pilot startet mit leeren Repositories und eigenen Testprojekten. Er benötigt weder einen Export noch Zugang zur bisherigen Installation.

### Was die erste Version leisten soll
Ein Team kann den Dienst auf Windows oder Linux installieren, eine externe Quelle anbinden und eine eigene Bibliothek veröffentlichen. Ein zweites Projekt bezieht diese Bibliothek und ihre Abhängigkeiten über eine gemeinsame URL.

Für die Schnittstellen dient die aktuelle öffentliche JFrog-Dokumentation als Referenz. Die Abnahme basiert auf reproduzierbaren Testprojekten. Die Übernahme vorhandener Bestände bleibt eine gesonderte spätere Entscheidung.

| Entscheidung | Vorschlag für die erste produktive Version |
| --- | --- |
| Produktumfang | Maven-Releases, Snapshots, Plugins, private und öffentliche Quellen. Maven- und Gradle-Builds als wichtigste Clients. |
| Schnittstellen | Die wichtigsten Lese- und Schreibvorgänge mit Beispielanfragen testen. Die unterstützten JFrog-Aufrufe explizit dokumentieren. |
| Bedienung | Weboberfläche für Quellen, Artefakte, Zugriffsrechte, Herkunft und Cache. |
| Betrieb | Ein Serverdienst mit eigener aktualisierbarer Laufzeit. Getrennte Datenablage und getesteter Wiederanlauf auf beiden Systemen. |
| Spätere Optionen | Weitere Paketformate, komplexe Suche, Sicherheitsdienste und mehrere Standorte jeweils separat bewerten. |

### Leseschlüssel
Seiten 2 bis 4 beschreiben den Pilotumfang und den JFrog-Umfang. Seiten 5 bis 9 beschreiben das Zielprodukt. Seiten 10 bis 12 behandeln Betrieb, Einführung und Aufwand. Seite 13 verlinkt die Primärquellen. Alle Vorschläge und Schätzungen sind Planungswerte.

**Stand 26. Dezember 2026** · Entscheidungsentwurf 0.3 · Planungsstand vor Entwicklungsbeginn.

## 2. Ein Pilot mit zwei Testprojekten

Ein kleines Projekt veröffentlicht eine Bibliothek. Ein zweites Projekt nutzt sie zusammen mit öffentlichen Abhängigkeiten. Damit lassen sich Schreibrechte, Quellenauswahl und Cache ohne Altdaten gezielt prüfen.

**Bibliothek** (Maven veröffentlicht) → **Repository** (speichert und vermittelt) → **Anwendung** (Gradle lädt und baut)

### Testaufbau
| Baustein | Konfiguration im Pilot | Erwartetes Ergebnis |
| --- | --- | --- |
| Lokale Ziele | Releases und Snapshots getrennt anlegen. Ein Dienstkonto erhält Schreibrechte für die Testgruppe. [4](https://docs.jfrog.com/artifactory/docs/maven-repositories) | Die Bibliothek lässt sich als Release und Snapshot veröffentlichen. Ein Lesekonto darf keinen Upload durchführen. |
| Externe Quelle | Maven Central als Remote-Repository mit zunächst leerem Cache einrichten. [3](https://docs.jfrog.com/artifactory/docs/remote-repositories) | Der erste Build lädt nur die angeforderten Dateien. Erneute Abrufe fester Releases nutzen den Cache. |
| Gemeinsamer Zugang | Ein virtuelles Repository verbindet die Ziele. Ein Maven-Beispiel zeigt Mirror und Server-ID. Gradle nutzt dieselbe Lese-URL. [2](https://docs.jfrog.com/artifactory/docs/repository-management-overview) [6](https://maven.apache.org/guides/mini/guide-mirror-settings.html) [36](https://maven.apache.org/settings.html) | Beide Werkzeuge erhalten die vorgesehene Version. Der Dienst fragt interne Paketnamen ausschließlich lokal ab. |

### So wird der Pilot abgenommen
**Veröffentlichen.** Das Maven-Projekt erstellt eine Bibliothek mit POM und JAR. Nach einer neuen Snapshot-Veröffentlichung nennt die nächste frische Metadatenabfrage die passende Version.

**Verwenden.** Die Anwendung wird mit Gradle und leerem Client-Cache gebaut. Ein Maven-Testlauf prüft ergänzend die Plugin-Auflösung. Die erwarteten Versionen und Prüfsummen stehen im Testprotokoll.

**Automatisieren.** Ein Testskript lädt die Datei über den Artifactory-kompatiblen Pfad. Ab Version 1 sucht es zusätzlich per Prüfsumme, folgt der Ergebnis-URI und liest Dateiinformationen. Auch der Fall ohne Treffer wird dokumentiert. [22](https://docs.jfrog.com/artifactory/reference/getstorageitem) [24](https://docs.jfrog.com/artifactory/reference/searchchecksum)

> **Ergebnis.** Dieselben Tests laufen auf jeder frischen Installation unter Windows und Linux. Eigene Testdaten erlauben es, die Ergebnisse nach einem Update exakt zu vergleichen.

## 3. Was Artifactory im Kern leistet

Vergleichsbasis ist die öffentlich dokumentierte, selbst betriebene JFrog-Plattform. Der Funktionsumfang hängt von Edition und Version ab. Die Spalte rechts beschreibt unseren Vorschlag, nicht den Zustand eurer Installation. [1](https://docs.jfrog.com/installation/docs/feature-comparison-matrix-for-self-mangaged-jpds)

| Funktionsbereich | JFrog als Referenz | Eigenes Produkt |
| --- | --- | --- |
| Lokale Repositories | Eigene Binärdateien unter stabilen Pfaden speichern, verteilen und verwalten. [2](https://docs.jfrog.com/artifactory/docs/repository-management-overview) [4](https://docs.jfrog.com/artifactory/docs/maven-repositories) | **Pilot** · Releases und Snapshots trennen. Eigentümer, Ursprung, Zeit und Prüfsumme festhalten. |
| Remote-Repositories | Quellen bei Bedarf abfragen, Treffer speichern, Metadaten und Fehlversuche zeitlich begrenzen. Offline-Modus und Proxy-Einstellungen. [3](https://docs.jfrog.com/artifactory/docs/remote-repositories) | **Pilot** · Pro Quelle URL, Verbindungstest, Zugangsdaten, Cache und Ausfallregeln. |
| Virtuelle Repositories | Mehrere Quellen unter einer URL. Reihenfolge, Filter, Berechtigungen und Maven-Metadaten beeinflussen das Ergebnis. [2](https://docs.jfrog.com/artifactory/docs/repository-management-overview) [4](https://docs.jfrog.com/artifactory/docs/maven-repositories) | **Pilot** · Ein Leseweg mit Herkunftsnachweis. Interne Namensräume bleiben intern. |
| Maven-Verhalten | Auflösung und Deployment. Virtuelle Metadaten können mehrere Versionslisten zusammenführen. [4](https://docs.jfrog.com/artifactory/docs/maven-repositories) [5](https://maven.apache.org/repositories/metadata.html) | **Pilot** · Plugins, POMs, BOMs, Klassifikatoren und zeitgestempelte Snapshots mit echten Builds prüfen. |
| Binärspeicher | Derselbe Dateiinhalt kann über mehrere logische Pfade referenziert werden. Kopien müssen keine weiteren Binärdaten erzeugen. [9](https://docs.jfrog.com/installation/docs/checksum-based-storage-implementation) | **Pilot** · SHA-256 als Inhaltsschlüssel. Pfade und Rechte getrennt verwalten. |
| Artefaktverwaltung | Hochladen, Kopieren, Verschieben, Löschen und Zugriff per API. [1](https://docs.jfrog.com/installation/docs/feature-comparison-matrix-for-self-mangaged-jpds) [20](https://docs.jfrog.com/artifactory/reference/deployartifact) | **Version 1** · Änderungen protokollieren, geschützte Releases gegen Überschreiben sichern, Löschung vorab anzeigen. |
| Suche und Eigenschaften | Dateinamen, Prüfsummen, Eigenschaften und flexible AQL-Abfragen, abhängig von der Edition. [1](https://docs.jfrog.com/installation/docs/feature-comparison-matrix-for-self-mangaged-jpds) [11](https://docs.jfrog.com/artifactory/docs/artifactory-query-language) | **Version 1** · Suche nach Koordinaten, Pfad, Hash und eigenen Attributen. AQL nach realem Bedarf. |

> **Wichtiger Unterschied.** Die Suche umfasst eigene und bereits geladene Artefakte. Eine Suche im gesamten Bestand externer Quellen wäre eine zusätzliche Funktion mit eigenen Index- und Aktualisierungskosten.

## 4. Wo die JFrog-Plattform weitergeht

Für die Entscheidung zählt, welche Abläufe das neue Produkt zuerst unterstützen soll. Ein zusätzliches JFrog-Produkt kann in einer Lizenz enthalten sein und trotzdem einen eigenen Dienst darstellen. [1](https://docs.jfrog.com/installation/docs/feature-comparison-matrix-for-self-mangaged-jpds)

| Bereich | Referenzfunktion | Entscheidungsvorschlag |
| --- | --- | --- |
| Weitere Paketformate | Kommerzielle Editionen decken neben Maven zahlreiche Formate ab. Die OSS-Ausgabe nennt unter anderem Maven, Gradle und Generic. [1](https://docs.jfrog.com/installation/docs/feature-comparison-matrix-for-self-mangaged-jpds) | **Ausbau** · Zuerst Maven. Generische Dateien sind der nächste einfache Schritt. OCI, npm oder NuGet jeweils mit eigenem Protokoll und Tests. |
| Identitäten und Rechte | Benutzer, Gruppen, Projekte, Berechtigungen, externe Identitäten und Access-Tokens. [1](https://docs.jfrog.com/installation/docs/feature-comparison-matrix-for-self-mangaged-jpds) [10](https://docs.jfrog.com/administration/docs/permissions) [32](https://docs.jfrog.com/administration/reference/createtoken) | **Version 1** · Dienstkonten, Rollen, Pfadregeln, Token-Ablauf und Widerruf. Firmeneigene Anmeldung bei Bedarf vor Produktivstart. |
| CI und Build-Info | Build-Name und Nummer verbinden Module, Eingaben und Ergebnisse. Promotion ändert den Status und kann Dateien kopieren oder verschieben. [12](https://docs.jfrog.com/integrations/docs/about-build-info) [30](https://docs.jfrog.com/integrations/reference/promotebuild) | **Ausbau** · Nachvollziehbare Freigabe derselben Binärdatei ohne Neubau. Vorziehen, falls eine bestehende Pipeline das voraussetzt. |
| Automatisierung | REST, CLI, Webhooks für Änderungen und Integrationen in Build-Systeme. [1](https://docs.jfrog.com/installation/docs/feature-comparison-matrix-for-self-mangaged-jpds) [13](https://docs.jfrog.com/integrations/docs/webhook-event-types) | **Version 1** · REST und protokollierte Änderungen. Danach signierte Webhooks mit Wiederholung und Ereignis-ID. |
| Speicher und Betrieb | Bereinigung, alternative Speicher, Replikation, föderierte Repositories und Hochverfügbarkeit. [1](https://docs.jfrog.com/installation/docs/feature-comparison-matrix-for-self-mangaged-jpds) [14](https://docs.jfrog.com/administration/docs/cleanup-policies) [15](https://docs.jfrog.com/artifactory/docs/repository-replication) [16](https://docs.jfrog.com/artifactory/docs/federated-repositories) | **Version 1** · Quoten, Vorschau, Sicherung und Wiederherstellung. Cluster und Standortabgleich erst bei belegtem Bedarf. |
| Sicherheitsanalyse | Xray analysiert Schwachstellen und Lizenzen. Advanced Security hat eigene Leistungsmerkmale. [1](https://docs.jfrog.com/installation/docs/feature-comparison-matrix-for-self-mangaged-jpds) | **Integration** · Vorhandene Scanner anbinden, Ergebnisse und geprüften Hash speichern. Kein selbst gepflegter Schwachstellenkatalog. |
| Verteilung | Release Bundles und Verteilung an Edge-Standorte haben eigene Editionsgrenzen. [1](https://docs.jfrog.com/installation/docs/feature-comparison-matrix-for-self-mangaged-jpds) | **Später** · Nur mit definierten Zielstandorten, Freigabeverfahren und Regeln für unterbrochene Verbindungen. |

**Einordnung.** Die Matrix nennt Xray ab Pro X, föderierte Repositories und Artifactory-HA ab Enterprise X sowie die Verteilung von Release Bundles mit Enterprise+. [1](https://docs.jfrog.com/installation/docs/feature-comparison-matrix-for-self-mangaged-jpds)

## 5. Welche APIs zuerst nötig sind

Das Produkt bietet zwei Schnittstellen. Bestehende Clients erhalten einen Adapter unter /artifactory. Die eigene Oberfläche nutzt eine versionierte API unter /api/v1 mit OpenAPI-Beschreibung. Beide rufen dieselben Fachfunktionen und Rechteprüfungen auf.

### Geplante Teilmenge des Artifactory-Vertrags
Die Pfade in der Tabelle folgen auf /artifactory. Die Auswahl ist ein Vorschlag. HEAD und weitere Client-Details werden gegen die Zielversion geprüft.

| Methode und Pfad | Verbindliches Testbeispiel | Stufe |
| --- | --- | --- |
| GET /api/system/ping [18](https://docs.jfrog.com/administration/reference/artifactoryping) | Textantwort, Statuscode und Zugriff wie bei der Referenz. Eigene Bereitschaftsprüfung separat. | Pilot |
| GET, HEAD /{repo}/{pfad} [19](https://docs.jfrog.com/artifactory/reference/retrieveartifact) | POM, JAR, Prüfsummen und Metadaten. HEAD ohne Inhalt. Länge, Cache-Header, Fehler und Zugriff abgleichen. | Pilot |
| PUT /{repo}/{pfad} [20](https://docs.jfrog.com/artifactory/reference/deployartifact) | Upload mit X-Checksum-Sha256 bzw. -Sha1. HTTP 201 bei Erfolg. Konflikt und falsche Prüfsumme getrennt testen. | Pilot |
| GET /api/repositories [21](https://docs.jfrog.com/artifactory/reference/getrepositoriesbytypeandproject) | Liste mit key, type, url und packageType. Zugelassene Filter und Seitennavigation je Referenzversion prüfen. | V1 |
| GET /api/storage/{repo}/{pfad} [22](https://docs.jfrog.com/artifactory/reference/getstorageitem) | Datei und Ordner unterscheiden. URI, children, Größe und Prüfsummen mit echten Antworten vergleichen. | V1 |
| GET /api/search/artifact und /api/search/checksum [23](https://docs.jfrog.com/artifactory/reference/searchartifact) [24](https://docs.jfrog.com/artifactory/reference/searchchecksum) | Dateiname oder Hash und repos-Filter. Nur zugängliche Treffer als results mit uri zurückgeben. | V1 |
| PUT /{repo}/{pfad} mit X-Checksum-Deploy [25](https://docs.jfrog.com/artifactory/reference/deployartifactbychecksum) | Vorhandenen, lesbaren Inhalt referenzieren. Fehlt er, erwartet der Client einen regulären Upload nach 404. | V1 |

### Der Test entscheidet über Kompatibilität
Eine aktuelle Referenzversion festlegen. Beispielanfragen mit eigenen Daten in isolierten Testumgebungen ausführen. Status, Header, Medientyp, JSON-Felder, Prüfsummen und tatsächliche Seiteneffekte vergleichen. Zeitstempel und Hostnamen nur dort normalisieren, wo sie zwangsläufig abweichen.

> **Versionsfalle.** JFrog dokumentiert limit und offset für die Repository-Liste erst ab 7.173.x. Ein nicht unterstützter Filter darf nie unbemerkt eine breitere Trefferliste liefern. [21](https://docs.jfrog.com/artifactory/reference/getrepositoriesbytypeandproject)

## 6. Grenzen der Kompatibilität

Ein erfolgreicher Maven-Build belegt die getesteten Maven-Abläufe. JFrog CLI, Jenkins-Plugins und eigene Skripte können zusätzliche Dienste, Felder oder Abfragesprachen voraussetzen.

| Erweiterung | Dokumentierter Aufruf | Wann übernehmen? |
| --- | --- | --- |
| Repositories | PUT /api/repositories/{key} legt an. POST auf denselben Pfad ändert die Konfiguration. [26](https://docs.jfrog.com/artifactory/reference/createrepository) [27](https://docs.jfrog.com/artifactory/reference/updaterepositoryconfiguration) | Wenn bestehende Automatisierung Repositories einrichtet. Vorher über die eigene API administrieren. |
| Eigenschaften | PUT /api/storage/{repo}/{pfad} mit properties-Parametern. [28](https://docs.jfrog.com/artifactory/reference/setItemProperties) | Sobald bestehende Pipelines Tags, Freigaben oder Aufräumregeln darauf aufbauen. |
| Build-Info | PUT /api/build mit einem Build-Dokument. [12](https://docs.jfrog.com/integrations/docs/about-build-info) [29](https://docs.jfrog.com/integrations/reference/uploadBuild) | Wenn der Zusammenhang zwischen Build, Abhängigkeiten und Ergebnis übernommen werden muss. Geheimnisse vor dem Speichern entfernen. |
| Promotion | POST /api/build/promote/{name}/{nr} [30](https://docs.jfrog.com/integrations/reference/promotebuild) | Wenn bestehende Freigaben denselben Inhalt kontrolliert in ein Ziel übernehmen. Rollen und Wiederholbarkeit testen. |
| Artifactory Query Language | POST /api/search/aql mit einer Abfrage im Request-Body. [11](https://docs.jfrog.com/artifactory/docs/artifactory-query-language) [31](https://docs.jfrog.com/artifactory/reference/searchaql) | Zuerst tatsächlich genutzte Ausdrücke sammeln. Nur validierte Operatoren unterstützen, Aufwand und Ergebnismenge begrenzen. |
| Token-Dienst | POST /access/api/v1/tokens liegt außerhalb des Artifactory-Präfixes. [32](https://docs.jfrog.com/administration/reference/createtoken) | Eigene kurzlebige Tokens vorsehen. JFrog Access nur bei belegtem Bedarf gezielt integrieren. Alte Tokens nicht übernehmen. |

### Eigene Schnittstellen
**Verwaltung.** /api/v1/repositories, /api/v1/permissions und /api/v1/tokens bedienen die Weboberfläche. Änderungen mit Versionsprüfung absichern. Verbindungsprüfungen nur für administrativ freigegebene Ziele zulassen.

**Betrieb.** Getrennte Endpunkte für Prozesszustand, Betriebsbereitschaft und geschützte Metriken. Für Wartungsaufträge Fortschritt und Fehler anzeigen. Jede Anfrage bekommt eine übertragbare Vorgangs-ID.

**Veröffentlichung.** Je Client und Version eine Tabelle mit vollständig, teilweise oder nicht unterstützten Funktionen führen. Fehlende Operationen eindeutig ablehnen. Keine fremde Produktversion vortäuschen.

## 7. Wie eine Maven-Anfrage abläuft

Beispielkonfiguration mit drei Quelltypen. Die Namen sind Platzhalter. Repository-Schlüssel und Pfade können pro Installation gewählt werden.

**maven-public** (virtueller Lesepfad) → **Regeln + Rechte** (Gruppe und Version) → **Lokal oder Remote** (genau eine Herkunft)

### Regeln im vorgeschlagenen Dienst
**1 · Anfrage einordnen.** Den Pfad einmal kanonisieren. Repository, Gruppe, Artefakt, Version, Erweiterung und optionalen Klassifikator ermitteln. Plugin-Metadaten auf Gruppenebene getrennt behandeln. Rechte gelten für den virtuellen Zugang und die tatsächlich ausgewählte Quelle. [5](https://maven.apache.org/repositories/metadata.html) [10](https://docs.jfrog.com/administration/docs/permissions)

**2 · Quelle wählen.** com.firma.* ausschließlich aus internen Repositories beziehen. Releases gehen nach libs-release-local, Entwicklungsstände nach libs-snapshot-local. Für externe Gruppen gelten eine feste Reihenfolge und Positivlisten. Veröffentlichung direkt ins lokale Ziel, optional später über ein eindeutig konfiguriertes virtuelles Ziel.

**3 · Metadaten bilden.** Bei Versionsabfragen die erlaubten Listen zusammenführen und Maven-Versionsregeln beachten. Bei zeitgestempelten Snapshots müssen POM, JAR und Klassifikatoren zu einer konsistenten Veröffentlichung passen. Prüfsummen für erzeugte XML-Daten aus den tatsächlich ausgelieferten Bytes berechnen. [4](https://docs.jfrog.com/artifactory/docs/maven-repositories) [5](https://maven.apache.org/repositories/metadata.html)

**4 · Daten beschaffen.** Pro Quelle und Pfad nur einen gleichzeitigen Download starten. Daten mit begrenztem Speicherverbrauch in eine temporäre Datei schreiben. Länge und verfügbare Prüfsummen prüfen, dann atomar freigeben. Ein lokaler Hash allein belegt nicht die Herkunft.

| Situation | Verhalten im Zielprodukt |
| --- | --- |
| Gespeichertes Release | Unveränderliche Version direkt ausliefern. Herkunft, Zeitpunkt und SHA-256 erhalten. |
| Metadaten oder Snapshot | Kurze, getrennte Fristen. Bei Änderung neu validieren. Nach Deployment betroffene Listen sofort aktualisieren. |
| Echte 404-Antwort | Kurz je Quelle und Pfad merken. Nur in freigegebenen Alternativen weitersuchen. |
| TLS-Fehler, 401/403, 429 oder 5xx | Ursache behalten. Keine falsche 404 speichern. Bei 429 Wartezeit beachten, bei Störung begrenzt wiederholen. Keine internen Namen nach außen senden. [8](https://central.sonatype.org/faq/429-error/) |

**Abnahme.** Ein neuer Client mit leerem lokalem Cache baut ein Projekt mit Parent-POM, BOM, Plugin und Snapshot. Nach Sperren des externen Zugriffs gelingt derselbe fest versionierte Build aus dem vollständig gefüllten Dienst.

## 8. Architektur des eigenen Produkts

Ein modularer Serverprozess hält Installation, Wartung und Fehleranalyse überschaubar. Der wichtigste Architekturentscheid ist die Trennung von Maven-Verhalten, Speicher und Kompatibilitäts-API.

- **Zugang** über Maven/Gradle, REST-Adapter und Weboberfläche
- **Fachlogik** für Zugriff, Routing, Maven-Metadaten, Download und Upload
- **Daten** aus PostgreSQL, Dateispeicher und externen Quellen

### Technologieempfehlung unter Vorbehalt
**Server.** Java mit einer aktuell gepflegten LTS-Laufzeit und Spring Boot als Kandidat. Der Vorteil liegt in vorhandenen Maven-Bibliotheken für Versionsvergleich und Metadaten. Die Serverinstallation bringt ihre eigene Laufzeit mit. Sie führt keine fremden Builds aus und benötigt kein installiertes Maven.

**Oberfläche.** TypeScript und React als statisch ausgeliefertes Webpaket. Kein Node.js auf dem Zielserver. Die Oberfläche kann separat entwickelt werden, ohne einen zweiten Dienst im Betrieb zu erfordern.

**Daten.** PostgreSQL als einzige unterstützte Datenbank für den Produktivbetrieb. Das kostet einen zusätzlichen Dienst, vereinfacht aber parallele Änderungen, konsistente Abfragen und Wiederherstellung. Binärdaten zunächst auf lokalem Datenträger, später über einen geprüften S3-Adapter.

**Warum wieder Java?** Die entscheidende Betriebsfrage ist, wer die Laufzeit pflegt. Das Produktteam müsste Sicherheitsupdates regelmäßig ausliefern und gegen eure Quellen testen. Ohne diese Verantwortung würde auch eine mitgelieferte Laufzeit veralten. Ein Laufzeitwechsel im Produkt bleibt unabhängig von den JDKs der Build-Agenten.

### Wie Daten konsistent bleiben
Ein Repository besitzt logische Pfade. Jeder Pfad referenziert einen unveränderlichen Inhalt über SHA-256. An der Pfadzuordnung hängen Quelle, Version, Berechtigungsbereich und Eigenschaften. Ein weiterer Pfad kann denselben Inhalt verwenden. Das Grundprinzip der Deduplizierung ist auch bei Artifactory dokumentiert. [9](https://docs.jfrog.com/installation/docs/checksum-based-storage-implementation)

Dateisystem und Datenbank teilen keine Transaktion. Deshalb zuerst den geprüften Inhalt dauerhaft ablegen, dann Pfad und Ereignis gemeinsam in der Datenbank bestätigen. Verwaiste Dateien erst nach Haltefrist und erneuter Referenzprüfung entfernen. Gleichzeitige Uploads desselben Releases dürfen keine abweichenden Bytes veröffentlichen.

## 9. Woher ein Artefakt kommt

Die Detailansicht zeigt, über welche URL ein Paket angefordert wurde, welche Quelle es geliefert hat und ob der Dienst dafür auf den Cache zurückgreifen konnte.

> **Oberflächenentwurf mit Beispieldaten** für com.firma:demo-api:1.0
>
> maven-public → GET → Lokal → 1.0 → 200 OK. Quelle libs-release-local. Die Gruppe com.firma ist intern reserviert. Es wurde keine externe Quelle angefragt.
>
> Pfad /artifactory/maven-public/com/firma/demo-api/1.0/demo-api-1.0.jar · Aktion „Pfad kopieren“.

### Vier Wege durch die Anwendung
| Rolle und Aufgabe | Was die Oberfläche leisten soll |
| --- | --- |
| Entwicklung · Paket finden | Suche per groupId:artifactId:version, Dateiname oder Hash. Versionsverlauf, Herkunft, POM, Prüfsummen und kopierbare Maven- oder Gradle-Konfiguration im Detailbereich. |
| Betrieb · Quelle hinzufügen | Typ, Basis-URL, Proxy und Zugangsdaten wählen. Einen konkreten Artefaktpfad testen, Namensräume sperren und Auswirkung auf virtuelle Gruppen vor dem Speichern zeigen. |
| Betrieb · Build untersuchen | Anhand der Vorgangs-ID den Weg bis zum Cache oder zur Quelle verfolgen. Zeitpunkt, gewählte Quelle und wirksame Regel anzeigen. Diagnosedaten bereinigt exportieren. |
| Administration · Rechte prüfen | Eine Identität und einen Pfad auswählen. Erlaubte und verweigerte Aktionen samt wirksamer Regel anzeigen. Änderungen und Token-Widerrufe im Audit-Protokoll nachverfolgen. |

**Gestaltungsmaßstab.** Tastaturbedienung, erkennbare Fokusmarkierung, Text zusätzlich zu Statusfarben, klare leere Zustände und keine Geheimnisse in URLs oder kopierten Beispielen. Lange Listen serverseitig filtern und seitenweise laden.

## 10. Installation, Sicherheit und Updates

Windows und Linux sind gleichwertige Ziele. Der Vorschlag umfasst native Dienste auf beiden Systemen. Ein Container kann den Linux-Betrieb ergänzen. Auch JFrog dokumentiert unterschiedliche Installationswege. [34](https://docs.jfrog.com/installation/docs/installing-artifactory)

| Betriebsfrage | Vorgesehene Lösung |
| --- | --- |
| Windows x64 | Signiertes MSI, dediziertes Dienstkonto, Windows-Dienst mit automatischem Start. Programme unter Program Files, veränderliche Daten unter ProgramData oder auf gewähltem Volume. |
| Linux x64 | Paket für die zuerst vereinbarte Distribution, zusätzlich Archiv mit systemd-Unit. Eigener Systemnutzer, Konfiguration unter /etc, Daten unter /var/lib, Protokolle im Journal. |
| Erster Start | Nur lokal erreichbare Einrichtung mit einmaligem Schlüssel. PostgreSQL prüfen, Speicherort testen, Admin anlegen, Zertifikat oder vertrauenswürdigen Reverse Proxy konfigurieren. |
| Netzwerk | TLS am Dienst oder am vorgeschalteten Proxy. Nur explizit vertraute Proxys dürfen weitergereichte Header setzen. Pro Quelle eigene CA-Ergänzungen und bei Bedarf Clientzertifikate. [7](https://docs.oracle.com/en/java/javase/21/security/java-secure-socket-extension-jsse-reference-guide.html) |
| Laufzeitpflege | Eigene Laufzeit unabhängig vom System-Java aktualisieren. Signierte Pakete, Prüfsummen, Versionsanzeige, angekündigte Supportfristen und Test gegen definierte TLS-Gegenstellen. |
| Upgrade | Vorprüfung von Speicher und Datenbankschema, konsistente Sicherung, protokollierte Schemaänderung und Funktionstest. Bei inkompatiblem Schema zusammengehörigen alten Stand wiederherstellen. |

### Schutzmaßnahmen, die zur ersten Version gehören
**Zugriff.** Standardmäßig kein anonymer Zugriff. Lesen, Publizieren, Überschreiben, Löschen und Verwalten getrennt vergeben. Für bestehende Maven-Clients einen Benutzernamen mit Token als Passwort anbieten. Tokens begrenzen, sicher speichern und widerrufbar machen. [10](https://docs.jfrog.com/administration/docs/permissions) [36](https://maven.apache.org/settings.html)

**Ausgehende Ziele.** Nur freigegebene Protokolle und Hosts. DNS-Ergebnisse und Weiterleitungen prüfen, private Ziele nur nach expliziter Freigabe. Quellzugangsdaten nie an andere Hosts weiterreichen. Zusätzlich ausgehenden Netzwerkverkehr begrenzen. [33](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)

**Ausfallvorsorge.** Datenbank, Binärspeicher, Konfiguration und Schlüsselmaterial abgestimmt sichern und separat schützen. Regelmäßig in einer leeren Umgebung wiederherstellen. Verfügbaren Platz, Fehlerraten, Zertifikate, Antwortzeiten und Alter der letzten Sicherung überwachen. [35](https://docs.jfrog.com/installation/docs/backups)

## 11. Start mit leeren Repositories

Der Pilot erhält eine eigene Adresse, eigene Konten und ein separates Datenverzeichnis. Alle Testprojekte verwenden ausschließlich diesen Dienst und ausdrücklich freigegebene Quellen.

| Schritt | Vorgehen und erwartetes Ergebnis |
| --- | --- |
| 01 · Installieren | Eine leere Datenbank und einen eigenen Speicherort einrichten. Der Dienst startet nach einem Neustart automatisch. Die Oberfläche zeigt den freien Speicher und noch keine Artefakte. |
| 02 · Zugriffe festlegen | Einen Administrator, ein CI-Konto und ein Lesekonto einrichten. Erlaubte und verweigerte Aktionen für die Testgruppe dokumentieren und prüfen. |
| 03 · Quellen einrichten | Lokale Ziele für Releases und Snapshots, eine externe Quelle und eine virtuelle Gruppe anlegen. Die interne Gruppe von externen Anfragen ausschließen. |
| 04 · Projekte anbinden | Die zwei Testprojekte von Seite 2 mit der neuen URL konfigurieren. Die Bibliothek veröffentlichen und das zweite Projekt bauen. Herkunft und Prüfsummen vergleichen. |
| 05 · Betrieb erproben | Gleichzeitige Abrufe, unterbrochene Downloads und fehlende Pakete simulieren. Ein Neustart erhält die lokalen Artefakte. Berechtigungen bleiben wirksam. |
| 06 · Wiederherstellen | Die neu erzeugten Testdaten sichern und in einer zweiten leeren Umgebung wiederherstellen. Versionslisten, Prüfsummen und Rechte vergleichen und den Build wiederholen. |

### Was die erste Freigabe bedeutet
Nach erfolgreicher Abnahme kann ein neues Projekt den Dienst verwenden. Die Freigabe umfasst keine Änderung bisheriger URLs und keine Umschaltung bestehender Build-Pipelines. Beide Umgebungen können unabhängig bleiben.

**Spätere Option.** Falls eine Übernahme gewünscht wird, werden Exportformat, Datenumfang, Rechtezuordnung und Rückfallweg in einem eigenen Arbeitspaket bewertet. JFrog dokumentiert dafür mehrere Exportmöglichkeiten. [17](https://docs.jfrog.com/installation/docs/import-and-export)

> **Abgrenzung.** Die Übernahme von Artefakten, Cache, Konten und Konfigurationen aus der alten Installation ist zurückgestellt. Sie ist weder Voraussetzung für die erste Version noch in der Schätzung enthalten.

## 12. Aufwand und Entscheidung

Erste Planung für eine Organisation, einen Standort, einen aktiven Server und einen begrenzten Satz Maven-Clients. Eine Personenwoche entspricht fünf Arbeitstagen. Die Werte sind eigene Schätzungen für eine Neuinstallation.

| Arbeitspaket | Prüfergebnis vor der nächsten Stufe | Personenwochen |
| --- | --- | --- |
| A · Testumfang | Testprojekte, Zielversionen und die zuerst unterstützten API-Aufrufe festgelegt. | 1 |
| B · Maven-Pilot | Lokale, entfernte und virtuelle Quellen. GET, HEAD, PUT, Rechtebasis und Herkunftsnachweis. Echte Builds und Störfälle auf beiden Betriebssystemen. | 6 bis 10 |
| C · Produktversion | Oberfläche, Administration, API-Teilmenge, Installer, Updates, Sicherung, Suche, Bereinigung und Betriebshandbuch. | 10 bis 18 |
| D · Abnahme | Last- und Sicherheitstests, Neuinstallation, Testlauf mit eigenen Projekten und Wiederherstellung auf beiden Systemen. | 2 bis 4 |
| Summe A bis D | Maven-Dienst für den beschriebenen Einzelstandort. Laufender Betrieb und spätere Funktionen separat. | **19 bis 33** |

Bei zwei voll verfügbaren Fachkräften ergeben sich rechnerisch rund 10 bis 17 Arbeitswochen. Abhängigkeiten, Beschaffung von Signaturzertifikaten, Sicherheitsprüfung und Testfenster können die Kalenderdauer verlängern. Cluster, vollständige AQL- und CLI-Abdeckung, zusätzliche Paketformate und eigene Schwachstellenanalyse sind nicht eingerechnet.

### Konkrete Tests für den Pilotbetrieb
**Kompatibilität.** Release-, Snapshot- und Plugin-Builds mit den beiden neuen Testprojekten. Mindestens ein fehlgeschlagener Upload wegen falscher Prüfsumme. Ein gesperrter interner Paketname erzeugt keine externe Anfrage.

**Last und Störungen.** Als erster Testwert 50 parallele Anfragen auf dasselbe neue Release. Bei gesunder Quelle genau ein Abruf der betreffenden Datei. Abbruch hinterlässt keinen sichtbaren Teilinhalt. Zertifikatsfehler, volle Platte und HTTP 429 werden getrennt gemeldet.

**Betrieb.** Installation, Neustart, Upgrade, Rücksicherung und Testbuild unter Windows und Linux. Ziele für Antwortzeit, zulässigen Datenverlust und Wiederanlauf anhand der Pilotmessungen festlegen.

> **Empfehlung.** Zuerst eine kleine Auswahl verpflichtender Builds und API-Aufrufe festlegen. Die Ergebnisse des Piloten bestimmen, welche weiteren Funktionen für den Einsatz in neuen Projekten erforderlich sind.

## 13. Quellen und Geltungsbereich

Die Nummern im Text und die Einträge unten führen zur jeweiligen Primärquelle. Grundlage sind die öffentlich zugänglichen Dokumentationen zum Abrufzeitpunkt. Die Seiten können sich mit neuen Releases ändern.

1. [JFrog · Editionen und Funktionsmatrix](https://docs.jfrog.com/installation/docs/feature-comparison-matrix-for-self-mangaged-jpds)
2. [JFrog · Repository-Typen und Reihenfolge](https://docs.jfrog.com/artifactory/docs/repository-management-overview)
3. [JFrog · Remote-Repositories und Cache](https://docs.jfrog.com/artifactory/docs/remote-repositories)
4. [JFrog · Maven und virtuelle Metadaten](https://docs.jfrog.com/artifactory/docs/maven-repositories)
5. [Apache Maven · Metadaten auf drei Ebenen](https://maven.apache.org/repositories/metadata.html)
6. [Apache Maven · Mirror-Auswahl](https://maven.apache.org/guides/mini/guide-mirror-settings.html)
7. [Oracle · Java 21 und TLS mit JSSE](https://docs.oracle.com/en/java/javase/21/security/java-secure-socket-extension-jsse-reference-guide.html)
8. [Sonatype · Central und HTTP 429](https://central.sonatype.org/faq/429-error/)
9. [JFrog · Inhaltsbasierter Speicher](https://docs.jfrog.com/installation/docs/checksum-based-storage-implementation)
10. [JFrog · Berechtigungen](https://docs.jfrog.com/administration/docs/permissions)
11. [JFrog · AQL und Suchrechte](https://docs.jfrog.com/artifactory/docs/artifactory-query-language)
12. [JFrog · Build-Info](https://docs.jfrog.com/integrations/docs/about-build-info)
13. [JFrog · Webhook-Ereignisse](https://docs.jfrog.com/integrations/docs/webhook-event-types)
14. [JFrog · Aufbewahrungsregeln](https://docs.jfrog.com/administration/docs/cleanup-policies)
15. [JFrog · Replikation](https://docs.jfrog.com/artifactory/docs/repository-replication)
16. [JFrog · Föderierte Repositories](https://docs.jfrog.com/artifactory/docs/federated-repositories)
17. [JFrog · Export und Import](https://docs.jfrog.com/installation/docs/import-and-export)
18. [JFrog · Erreichbarkeit](https://docs.jfrog.com/administration/reference/artifactoryping)
19. [JFrog · Artefakt herunterladen](https://docs.jfrog.com/artifactory/reference/retrieveartifact)
20. [JFrog · Artefakt hochladen](https://docs.jfrog.com/artifactory/reference/deployartifact)
21. [JFrog · Repository-Liste und Filter](https://docs.jfrog.com/artifactory/reference/getrepositoriesbytypeandproject)
22. [JFrog · Datei- und Ordnerinformationen](https://docs.jfrog.com/artifactory/reference/getstorageitem)
23. [JFrog · Suche nach Dateinamen](https://docs.jfrog.com/artifactory/reference/searchartifact)
24. [JFrog · Suche nach Prüfsummen](https://docs.jfrog.com/artifactory/reference/searchchecksum)
25. [JFrog · Upload per Prüfsumme](https://docs.jfrog.com/artifactory/reference/deployartifactbychecksum)
26. [JFrog · Repository anlegen](https://docs.jfrog.com/artifactory/reference/createrepository)
27. [JFrog · Repository ändern](https://docs.jfrog.com/artifactory/reference/updaterepositoryconfiguration)
28. [JFrog · Eigenschaften schreiben](https://docs.jfrog.com/artifactory/reference/setItemProperties)
29. [JFrog · Build veröffentlichen](https://docs.jfrog.com/integrations/reference/uploadBuild)
30. [JFrog · Build freigeben](https://docs.jfrog.com/integrations/reference/promotebuild)
31. [JFrog · AQL-Endpunkt](https://docs.jfrog.com/artifactory/reference/searchaql)
32. [JFrog · Access und Tokens](https://docs.jfrog.com/administration/reference/createtoken)
33. [OWASP · Ausgehende Zugriffe absichern](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
34. [JFrog · Installation und Plattformen](https://docs.jfrog.com/installation/docs/installing-artifactory)
35. [JFrog · Sicherung und Wiederherstellung](https://docs.jfrog.com/installation/docs/backups)
36. [Apache Maven · Settings und Server-IDs](https://maven.apache.org/settings.html)

### Was noch zu belegen ist
Die dokumentierten Funktionen und API-Beispiele sind Planungsgrundlagen. Ihre Kompatibilität mit einem bestimmten JFrog-Patchstand muss anhand von Testanfragen geprüft werden.

Für den Piloten die Zielversionen von Maven und Gradle, die unterstützten Betriebssysteme und die wichtigsten API-Aufrufe festlegen. Den Aufwand nach den ersten Tests mit eigenen Beispieldaten aktualisieren.
