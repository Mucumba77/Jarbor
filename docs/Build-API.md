# Depot 0.9 · Build-Informationen und Freigabe

[Historie](Builds.png) · [Detail](Build-Detail.png) · [Vorschau](Build-Freigabe.png) · [Start](../README.md)

Ab Jarbor 3.0 kann die Administration [Prüfberichte an die SHA-256 binden und geschützte Ziele festlegen](Teamfreigabe-API.md). Für diese Ziele darf nur ein vollständig geprüfter Build freigegeben werden. Die Vorschau bindet den Prüfstand und die Regeln. Dies gilt auch für POMs und weitere gemeldete Ausgaben.

Seit 1.2 führen die [Dateidetails](Maven-Suche-API.md) auch zurück zum Build. In der Build-Ansicht wird vor dem Öffnen geprüft, ob die Datei noch zum gemeldeten Stand passt.

## Vom Build zur Freigabe

Die Pipeline veröffentlicht JAR, POM und gegebenenfalls Klassifikatoren per Maven oder Gradle in einem lokalen Staging-Repository. Sie meldet anschließend die ausgewählten Ausgaben und die verwendeten Abhängigkeiten über die Build-API. Jeder Lauf hat eine eindeutige Kombination aus Name und Nummer. Depot ermittelt Zeitpunkt und Akteur aus der laufenden Anfrage. Bei einem technischen Token wird dessen Name aufgezeichnet.

In **Builds → CI einrichten** stehen Beispiele für Bash und PowerShell bereit. Für automatisierte Veröffentlichungen ein eigenes Konto mit den benötigten Pfadfreigaben verwenden. Bei Bedarf ein befristetes, an dieses Konto gebundenes Token als geschützte CI-Variable bereitstellen. Interaktiv funktioniert HTTP Basic mit Benutzername und Passwort. Schreibende Websitzungen erfordern dieselbe Herkunft und den Header `X-Depot-UI: 1`.

## Ein Lauf mit zwei Ausgaben und einer Abhängigkeit

`POST /api/v1/builds` erwartet JSON. Dieses Beispiel zeigt die Struktur. Die Beispielpfade und die drei Platzhalter für die Prüfsummen durch tatsächlich vorhandene Dateien und deren SHA-256 ersetzen.

```json
{
  "name": "kundenservice",
  "number": "2026.42",
  "artifacts": [
    {
      "module": "com.firma:kundenservice:1.2.0",
      "repo": "staging",
      "path": "com/firma/kundenservice/1.2.0/kundenservice-1.2.0.jar",
      "sha256": "<SHA-256 der JAR>"
    },
    {
      "module": "com.firma:kundenservice:1.2.0",
      "repo": "staging",
      "path": "com/firma/kundenservice/1.2.0/kundenservice-1.2.0.pom",
      "sha256": "<SHA-256 der POM>"
    }
  ],
  "dependencies": [
    {
      "module": "com.firma:kundenservice:1.2.0",
      "repo": "central-proxy",
      "path": "org/slf4j/slf4j-api/2.0.17/slf4j-api-2.0.17.jar",
      "sha256": "<SHA-256 der verwendeten Abhängigkeit>"
    }
  ]
}
```

- Name und Nummer sind Zeichenketten mit jeweils 1 bis 128 Zeichen. Beide beginnen mit einem ASCII-Buchstaben oder einer Ziffer. Danach sind auch Punkt, Unterstrich, Plus und Bindestrich zulässig. Führende Nullen bleiben erhalten.
- `module` bezeichnet das erzeugende oder verwendende Modul. Die Angabe ist optional und auf 256 Zeichen begrenzt. Es gelten dieselben Zeichen wie bei der Laufnummer, zusätzlich Doppelpunkt, @ und Tilde. Für die Dateien gilt der relative Maven-Pfad ohne führenden Schrägstrich.
- `artifacts` enthält mindestens eine lokale Ausgabe. `dependencies` ist optional und kann Dateien aus lokalen Repositories und aus einem bereits gefüllten Remote-Cache enthalten. Virtuelle Schlüssel vorher auf das tatsächliche physische Repository auflösen. Das Melden löst keinen externen Abruf aus.
- Der Absender benötigt Schreibrechte für alle Ausgaben und Lesezugriff auf alle Abhängigkeiten. Die Rechte eines technischen Zugangs gelten zusätzlich zu denen des gebundenen Kontos. Bei der Erfassung prüft Depot Pfad, Katalogprüfsumme, Vorhandensein und Größe. Der Server übernimmt keine beliebigen CI-Umgebungsdaten.
- Höchstens 2 MiB JSON und insgesamt 1.000 Einträge. Ausgabepfade müssen über alle Module hinweg eindeutig sein. Verschiedene Module dürfen dieselbe Abhängigkeit verwenden. Separate Prüfsummendateien und maven-metadata.xml sind ausgeschlossen. Die API verknüpft die gemeldeten Dateien. Sie leitet keine vollständige Abhängigkeitsliste aus einer POM ab.

Ein erfolgreicher Aufruf liefert HTTP 201 mit der Detailansicht. Die UUID in `build.id` identifiziert diesen Lauf. Eine erneute Meldung mit derselben Kombination von Name und Nummer liefert 409.

## Historie und Detail

| Aufruf | Ergebnis |
| --- | --- |
| GET /api/v1/builds | `total` und `items`, neueste zuerst. `offset` ab 0, `limit` von 1 bis 200, Standard 50. |
| GET /api/v1/builds?name=kundenservice | Alle sichtbaren Läufe dieses exakten Namens. |
| GET /api/v1/builds?q=kundenservice | Teilstringsuche über Name, Nummer, Modul, Repository, Pfad und SHA-256. Suchwerte URL-kodieren, insbesondere Pluszeichen als %2B. |
| GET /api/v1/builds/{id} | `build`, `artifacts`, `dependencies`, sichtbare `promotions` und technische Eignung `promotable`. |

Build-Zähler und Suchtreffer berücksichtigen die Leserechte vor der Seitenauswahl. Ein reguläres Konto sieht nur Läufe mit Zugriff auf sämtliche referenzierten Pfade. Die Freigabehistorie berücksichtigt zusätzlich den Zugriff auf das Ziel. Administratoren können auch nach Löschung eines Quell-Repositorys den historischen Stand nachvollziehen.

Jede Dateizeile hält die ursprünglichen Werte für Modul, Repository, Pfad, SHA-256 und Größe fest. Der aktuelle Zustand lautet `available` bei passender Katalogreferenz und lesbarer Datei der erwarteten Größe, `changed` bei abweichendem Kataloginhalt oder `missing` bei fehlender oder nicht mehr verfügbarer Quelle. Die Übersicht liest die Binärdateien nicht vollständig. Die Identität eines neu angelegten Repositorys ist auch bei gleichem Schlüssel neu. Historische Datensätze verhindern keine Speicherbereinigung.

## Release-Dateien kopieren

1. An `POST /api/v1/builds/{id}/preview` den JSON-Inhalt `{"targetRepo":"releases"}` senden. Das Ziel muss ein anderes aktives lokales Repository sein, das Releases erlaubt.
2. Die Antwort enthält `revision`, `count`, `bytes`, `paths` und `warnings`. Die Bytes beziehen sich auf die gemeldeten Ausgaben. Die tatsächliche Quotenprüfung umfasst auch abgeleitete Versionslisten. Vorschau und Bestätigung prüfen die gespeicherten Ausgaben anhand der physischen SHA-256-Werte.
3. Nach Prüfung an `POST /api/v1/builds/{id}/promote` dasselbe Ziel mit der zurückgegebenen `revision` senden. Die Vorschau ist an Build, Akteur, ausgewählte Dateien, Repository-Stände, betroffene Versionslisten und Quotenrevision gebunden. Bei Änderungen eine neue Vorschau anfordern.
4. HTTP 200 liefert Ziel, Akteur, Zeitpunkt, Anzahl und Bytes. Die Quellpfade bleiben erhalten. Depot übernimmt nur die aufgelisteten Ausgaben und aktualisiert die Maven-Versionslisten. Die Freigabe wird gemeinsam mit den Dateiverweisen und den Aktivitäten gespeichert. Bei Fehlern gibt es keine teilweise freigegebenen Pfade.

Für die Übertragung sind Leserechte auf den Build sowie Schreibrechte auf die Zielpfade und abgeleiteten Versionslisten erforderlich. Bereits belegte Pfade oder Maven-Zielversionen, geschützte Release-Pfade, geänderte und fehlende Ausgaben sowie Snapshot-Ausgaben sperren die Freigabe. Fehlende Abhängigkeiten bleiben in der Historie sichtbar und werden nicht kopiert. Ein Release mit unvollständig gemeldeten Ausgaben kann unvollständig ankommen. Die CI sollte deshalb auch POM und benötigte Klassifikatoren melden.

| HTTP | Bedeutung |
| --- | --- |
| 400 / 413 | Fehlerhafte Angaben oder zu großer Build-Bericht |
| 401 / 403 | Anmeldung fehlt oder Berechtigung unzureichend |
| 404 | Unbekannter oder nicht sichtbarer Lauf |
| 409 | Kennung vergeben, Stand verändert, Quelle abweichend oder Zielkonflikt |
| 503 / 507 | Deaktiviertes Repository oder unzureichende Speicherquote |

## Artifactory-Teilmenge

Die Schnittstelle orientiert sich an [Build Upload](https://docs.jfrog.com/integrations/reference/uploadbuild), [All Builds](https://docs.jfrog.com/integrations/reference/getallbuilds) und [Build Info](https://docs.jfrog.com/integrations/reference/getbuildinfo). Die folgenden Grenzen gelten für Depot.

- PUT auf `/artifactory/api/build` mit name, number und modules. Jedes Modul enthält id sowie artifacts und gegebenenfalls dependencies. Einträge benötigen SHA-256. Bei eindeutigem Treffer genügt die Prüfsumme, bei Ausgaben hilft zusätzlich name. Für mehrdeutige Treffer die Depot-Felder repo und path mitgeben. Erfolgreicher Import liefert 204.
- GET auf demselben Pfad liefert builds. GET mit angehängtem Namen liefert buildsNumbers. Beide zeigen höchstens 1.000 Einträge. GET mit angehängtem Namen und Laufnummer liefert buildInfo mit rekonstruierten Modulen. Als Zeit dient der Erfassungszeitpunkt in Depot.
- Projekte, Query-Parameter, Überschreiben, Vergleich, Löschung und die JFrog-Promotion-Route sind nicht enthalten. Die Freigabe erfolgt über die Depot-API mit Vorschau. Die Kompatibilität mit einer bestimmten JFrog-CLI-Version wurde nicht getestet.

Die [Sicherung im Format 2](Sicherungs-API.md) umfasst die Build-Historie samt Zuordnungen und Freigaben. Der [Maven-Test](../qa/maven/pilot.mjs) zeigt eine reale CI-Meldung mit JAR, POM und Compiler-Plugin.
