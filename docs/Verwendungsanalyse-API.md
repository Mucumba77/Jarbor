# Depot 2.5.0 · Verwendungsanalyse

[Anleitung](../README.md) · [Buildberichte](Build-API.md) · [POM-Quelltext](POM-Quelltext-API.md) · [Maven-Auflösung](Maven-Aufloesung-API.md) · [OpenAPI](OpenAPI-2.5.json) · [Prüfbericht](QS-2.5.0.md)

Seit Jarbor 2.8 lassen sich [mehrere Projekte gemeinsam prüfen](Auswirkungsanalyse-API.md). Die Einzelprüfung und die bestehenden Verweislisten bleiben verfügbar.

## Eine Version ablösen

Öffne unter **Artefakte** die tatsächlich verteilte Datei, zum Beispiel `seekarten-1.8.2.jar`, und wähle **Verwendung prüfen**. Bei einer Modulversion mit mehreren Dateien kann die JAR andere Verwender haben als die POM oder die Test-JAR.

1. Unter **Buildberichte** die zuletzt gemeldeten Läufe öffnen. Jeder Bericht zählt einmal, selbst wenn mehrere seiner Module dieselbe Eingabedatei melden. Prüfe, welche Pipelines nach einem Versionswechsel erneut ausgeführt werden müssen.
2. Unter **POM-Deklarationen** über **POM-Quelltext** die Versionsangabe und den Scope prüfen. Bei einer festen Angabe wie `1.8.2` ändert die Veröffentlichung von `1.9.0` den Verweis im Projekt nicht. Auch einen Verweis auf eine lokale Property oder die eigene `dependencyManagement`-Sektion beachten.
3. Öffne **Transitiv**. Hier stehen Projekte, die die Datei über andere Module anfordern. Klappe **Abhängigkeitspfad** auf und öffne bei Bedarf den Quelltext einer Zwischenstation. Die Suche filtert die Ausgangsprojekte. Ein Zwischenmodul muss den Suchtext nicht enthalten.
4. Wähle **Mit Maven prüfen**, um für ein Projekt die tatsächlich ausgewählte Version im gespeicherten POM-Modell zu ermitteln. Im Reiter **Maven** kannst du auch eine andere Projekt-POM suchen. So erfasst du Projekte, die erst durch Vererbung oder ein Profil auf diese Abhängigkeit verweisen. Die [Anleitung zur Maven-Auflösung](Maven-Aufloesung-API.md) beschreibt das Beispiel mit einer importierten BOM.
5. Nach dem Wechsel die neuen Builds prüfen. Alte Berichte bleiben als historische Nachweise sichtbar. Eine POM, die weiterhin die alte Version nennt, kann zu einem bereits außer Betrieb genommenen Projekt gehören.
6. Vor dem Verschieben oder Löschen die Dateivorschau prüfen. Erscheinen ausstehende oder fehlerhafte Auswertungen, den Stand aktualisieren und die offenen Fälle einzeln klären. Ein leerer Bericht ist keine Zusicherung, dass eine Änderung folgenlos bleibt.

### Beispiel aus Depot 2.4

Das Hafenportal 3.7.1 verwendet den Routenplaner 2.4.0. Der Routenplaner braucht Seekarten 1.8.2. Du möchtest wissen, welche Projekte du beim Ablösen der Seekarten testen solltest.

1. Öffne die [indirekten Verweise auf die JAR](2.4/1440-liste.png). In diesem Testbestand findest du Hafenportal, Leitstelle und Werftatlas. Der Routenplaner steht bei den direkten Verweisen.
2. Klappe den [Pfad des Hafenportals](2.4/390-pfad.png) auf. Der erste Schritt zeigt den Verweis des Hafenportals auf den Routenplaner. Der zweite zeigt den Verweis des Routenplaners auf die Seekarten.
3. Öffne beim Routenplaner **POM-Quelltext** und suche nach `seekarten`. In [Zeile 6](2.4/1440-quelle.png) steht die feste Version. Ändere die Version im Quellprojekt und prüfe anschließend die betroffenen Builds. Die Leitstelle verwendet das Hafenportal und ist damit einen Schritt weiter entfernt.
4. Die [Vorschau](2.4/390-vorschau.png) zeigt die drei Zähler zusammen. Buildberichte und POMs können dasselbe Projekt betreffen. Die Summe ist keine Projektzahl.

### Früheres Beispiel aus Depot 2.3 mit einem anderen Testbestand

Für `seekarten-1.8.2.jar` gibt es [drei Buildberichte](2.3/1440-builds.png). Die [drei direkten Verweise](2.3/1440-poms.png) stammen von Hafenportal, Kartenimport und Routenplaner. Öffne beim Routenplaner **POM-Quelltext** und suche nach `seekarten`. In [Zeile 6](2.3/1440-quelle.png) steht die feste Version `1.8.2`. Wer das Projekt auf eine neuere Ausgabe umstellt, muss diese Angabe im Projekt ändern und neu bauen.

Die gelbe Meldung bezieht sich auf alle 561 für das Testkonto sichtbaren Haupt-POMs. 20 ließen sich nicht auswerten, 147 nur teilweise. Die drei Treffer sind damit bekannte Verweise. Weitere können fehlen. Die [Löschvorschau auf dem Smartphone](2.3/390-vorschau.png) zeigt diese Einschränkung ebenfalls.

## Was wird gezählt?

| Nachweis | Zuordnung | Grenzen |
| --- | --- | --- |
| Buildbericht | Der Bericht nennt die Datei als Abhängigkeit. Repository-Instanz, Pfad, Größe und SHA-256 stimmen mit dem ausgewählten Katalogeintrag überein. | Die gleiche Prüfsumme an einem anderen Pfad genügt nicht. Ausgaben und Freigaben bleiben in den Dateidetails verlinkt. Ein CI-Bericht ist kein Abrufprotokoll. |
| Direkte POM | Eine direkte Deklaration nennt dieselbe groupId, artifactId und Version sowie passende Endung und Classifier. Jede sichtbare Haupt-POM zählt einmal. Doppelte Scopes werden zusammengefasst. | Der konkrete Abrufort und der Zeitstempel eines Snapshots sind damit nicht belegt. Dieselbe Projektdatei in zwei physischen Quellen ist an beiden Orten sichtbar. Virtuelle Gruppen erzeugen keine zusätzlichen Treffer. |
| Indirekte POM | Über mindestens eine Zwischen-POM lässt sich ein passender Verweis auf die ausgewählte Datei verfolgen. | Eine fehlende oder unlesbare Zwischenstation kann den Weg unterbrechen. Ein Treffer belegt keine tatsächlich geladene Version. |
| Maven | Berechnet die wirksamen Abhängigkeiten für ein ausgewähltes Projekt mit Profilen, Properties und Klassenpfad. | Projektbezogene Prüfung ohne eigenen Gesamtzähler. Die POMs müssen im lesbaren Bestand verfügbar sein. |

Für die beiden Listen direkter und indirekter Verweise wertet Depot gespeicherte Haupt-POMs mit Maven-Koordinaten und ohne Classifier aus. Es liest dabei lokale Repositories und den vorhandenen Remote-Cache. Die Analyse führt keine externen Abrufe aus. Sie bezieht auch optionale und Testabhängigkeiten ein. Reine Verwaltungseinträge, Parent-Verweise, importierte BOMs, Profile, Plugin-Abhängigkeiten und eine vollständige Maven-Auflösung gehören nicht dazu. Ein JAR-Verweis wird für die JAR gezählt, nicht zusätzlich für deren POM. Für Dateien ohne Maven-Koordinaten sind nur Buildberichte möglich.

Der Standardtyp ist `jar`. Die Typen `maven-plugin` und `ejb` werden als JAR behandelt. `test-jar`, `java-source`, `javadoc` und `ejb-client` verwenden die Endung `jar` und standardmäßig die Classifier `tests`, `sources`, `javadoc` und `client`. Ein expliziter Classifier hat Vorrang. Weitere Typen werden wörtlich als Dateiendung behandelt. Versionsbereiche, LATEST, RELEASE und unaufgelöste Platzhalter in groupId, artifactId, Version, Typ oder Classifier ergeben keine exakten Treffer. Bleibt nur der Scope ungeklärt, zeigt Depot den direkten Verweis mit Scope `unbekannt` und kennzeichnet die Auswertung als teilweise abgeschlossen. Die Pfadsuche verwirft diesen Schritt.

## Wie entstehen die Pfade?

Depot geht vom Ziel rückwärts durch die sichtbaren Deklarationen. Der letzte Verweis muss zu Gruppe, Artefakt, Version, Endung und Classifier der Datei passen. Ein Zwischenschritt verbindet die referenzierte Gruppe, Artefakt-ID und Version mit einer passenden Haupt-POM. Verschiedene Classifier eines Moduls können sich dieselbe Haupt-POM teilen. Die Existenz einer zugehörigen Binärdatei wird an Zwischenstationen nicht vorausgesetzt.

- Jede indirekt verweisende POM erscheint einmal je Repository und Pfad. Hat sie auch einen direkten Verweis, erscheint sie nur unter **POM-Deklarationen**. Depot zeigt einen der kürzesten gefundenen Pfade. Mehrere Fundorte derselben Koordinaten können alternative Wege ergeben.
- Am Ausgangsprojekt sind die Scopes `compile`, `runtime`, `provided` und `test` sowie optionale Verweise zugelassen. An den folgenden Stationen werden nur nicht optionale `compile`- und `runtime`-Verweise weiterverfolgt. Die Anzeige nennt den deklarierten Scope pro Schritt. [Maven beschreibt die Kombination der Scopes in der Dependency Mechanism Reference.](https://maven.apache.org/guides/introduction/introduction-to-dependency-mechanism.html)
- Ein Ausschluss gilt für alle nachfolgenden Schritte des betreffenden Pfades. `*` darf für Gruppe oder Artefakt stehen. Wenn der kürzeste Weg ausgeschlossen ist, kann ein anderer Weg zum Ziel führen. Eine erneute Station mit derselben Gruppe, Artefakt-ID und Version im selben Pfad beendet diesen Zweig.
- Teilweise aufgelöste Modelle können zusätzliche oder fehlende Treffer verursachen. Das gilt auch bei nicht auflösbaren Platzhaltern in Optionalität oder Ausschlüssen. Die Pfadsuche im Reiter **Transitiv** berücksichtigt keine vollständige Maven-Konfliktentscheidung zwischen konkurrierenden Versionen. Prüfe für den tatsächlichen Build das aufgelöste Projekt und dessen CI-Bericht.

Pro Suche gelten Grenzen von acht Schritten, 2.048 nachgeschlagenen Zwischenmodulen, 8.192 eingelesenen Verweisen, 8 MiB für die zur Auswertung angenommenen JSON-Daten und 32.768 geprüften Pfadfortsetzungen. Wenn dadurch die Suche abbricht, sind die gefundenen Treffer eine Untergrenze. Die Suche nach Projektnamen wird erst bei der Trefferwahl angewendet. Sie hebt kein Limit auf.

## Aktualität und Berechtigungen

Beim Update von 2.3 ergänzt Depot den Index um Optionalität und Ausschlüsse. Bereits vorhandene direkte Einträge bleiben währenddessen abrufbar. Die transitive Suche durchläuft nur neu ausgewertete Einträge. Auch nach einer Wiederherstellung baut Depot den Index aus den vorhandenen Dateien auf. Ein Hintergrundprozess sucht im Leerlauf alle zwei Sekunden nach offenen Einträgen und verarbeitet bei Rückstand Gruppen von bis zu 64 POMs. Nach Veröffentlichung, Kopie oder Wiederherstellung kann die Liste daher vorübergehend unvollständig sein. Ein geänderter Inhalt verliert beim Ersetzen den alten Indexeintrag. Die spätere Zuordnung prüft Pfad, SHA-256 und Größe. Beim Entfernen der POM verschwindet auch ihr Eintrag.

**Aktualisieren** liest den neuen Stand. Die Anzeige nennt nur für das aktuelle Konto sichtbare Haupt-POMs. Unauswertbare Einträge umfassen etwa beschädigte Dateien, ungültiges XML und Überschreitungen der POM-Grenzen von 2 MiB oder 250 direkten Abhängigkeiten. Bei einer Teilauswertung bleiben bekannte Einträge sichtbar. Die Analyse ersetzt keine Integritätsprüfung.

Die Vorschau für eine einzelne Datei wartet bis zu acht Sekunden auf die Verwendung. Bei Zeitüberschreitung oder nicht verfügbarer Analyse wird dies kenntlich gemacht. Die normale Bestätigung bleibt danach möglich. Bei verschwundener oder ersetzter Datei muss die Auswahl erneuert werden. Für eine ganze Version gibt es keine zusammengefasste Aussage. Die Analyse ist eine Momentaufnahme. Die bestehende Freigabe und Revisionsprüfung der Dateiaktion bleiben maßgeblich.

## Schnittstelle

`GET /api/v1/artifacts/usage` mit gültiger Sitzung, HTTP Basic oder einem technischen Zugang. Jeden Parameter nur einmal angeben.

| Parameter | Bedeutung |
| --- | --- |
| `repo`, `path`, `sha256` | Pflichtangaben der gewählten physischen Datei aus den Dateidetails. SHA-256 als 64 kleine Hexadezimalzeichen. |
| `view` | `builds` als Standard, `poms` oder `transitive` |
| `transitive` | `true` ergänzt auch bei den anderen Ansichten die indirekte Trefferzahl. Ohne Erweiterung oder mit `false` bleibt die Antwort von 2.3 erhalten. Bei `view=transitive` ist `true` impliziert und `false` unzulässig. |
| `q` | Optionaler Teiltext in Buildname oder Nummer bzw. Repository, Pfad oder GAV der verwendenden POM. Maximal 511 Zeichen ohne Steuerzeichen, unabhängig von Groß- und Kleinschreibung. |
| `offset`, `limit` | Beginn bei 0. Standardmäßig 10 Treffer, zulässig sind 1 bis 100. |

```sh
curl -u leser --get 'http://127.0.0.1:8181/api/v1/artifacts/usage' \
  --data-urlencode 'repo=libs-release-local' \
  --data-urlencode 'path=de/werft/seekarten/1.8.2/seekarten-1.8.2.jar' \
  --data-urlencode "sha256=$DEPOT_DATEI_SHA256" \
  --data-urlencode 'view=transitive'
```

Die JSON-Antwort enthält beide gefilterten Gesamtzahlen `buildCount` und `pomCount`. Nur die ausgewählte Liste ist gefüllt. `builds` ist nach Zeitpunkt absteigend und ID sortiert. `poms` ist nach Repository und Pfad sortiert und liefert zusätzlich die Koordinaten, die Prüfsumme der Projektdatei und die Scopes. `coverage` bezieht sich unabhängig vom Filter auf alle sichtbaren Haupt-POMs. `total` umfasst auch die offenen (`pending`), nicht auswertbaren (`failed`) und teilweise ausgewerteten (`partial`) Dateien.

Mit Erweiterung enthält die Antwort zusätzlich `transitiveCount`, `truncated` und `transitive`. Nur bei `view=transitive` enthält die Liste die nach Repository und Pfad sortierten Treffer. Jeder Treffer enthält `steps` in Leserichtung vom Ausgangsprojekt bis zur direkt verweisenden POM. Das Ziel selbst ist die ausgewählte Datei und wird nicht zusätzlich angehängt. Jeder Schritt enthält `repo`, `path`, `sha256`, `groupId`, `artifactId` und `version` der POM. `scope`, `optional`, `extension` und `classifier` beschreiben deren Verweis auf die nächste Station. `truncated` betrifft die Suchgrenzen, `coverage` die Auswertung der POMs.

Die Leserechte gelten für jeden einzelnen Schritt vor Zählung und Seitenwahl. Ein Build ist nur nach den bestehenden Sichtbarkeitsregeln für den gesamten Bericht sichtbar. Jede Abfrage liest einen konsistenten Datenbankstand. Zwischen zwei Seiten können neue Meldungen eintreffen.

Ungültige Parameter oder eine virtuelle Ausgangsquelle ergeben HTTP 400. Ohne Anmeldung gilt 401, bei fehlender oder nicht lesbarer Ausgangsdatei 404, bei geänderter Prüfsumme 409 und bei deaktivierter zulässiger Quelle 503.
