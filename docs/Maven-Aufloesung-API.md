# Depot 2.5.0 · Maven-Auflösung

[Anleitung](../README.md) · [Verwendungsanalyse](Verwendungsanalyse-API.md) · [OpenAPI](OpenAPI-2.5.json) · [Prüfbericht](QS-2.5.0.md)

Seit Jarbor 3.7 lässt sich der [Graph eines ganzen Projekts](Abhaengigkeitsgraph.md) ohne Auswahl einer Zieldatei prüfen. Seit Jarbor 2.8 lassen sich [mehrere Projekte gemeinsam prüfen](Auswirkungsanalyse-API.md). Die Einzelprüfung und die bestehenden Verweislisten bleiben verfügbar.

## Welche Version verwendet das Hafenportal?

In diesem Beispiel möchtest du die JAR `seekarten-1.8.2.jar` ablösen. Das Hafenportal bindet den Routenplaner ein. Der Routenplaner fordert die Seekarten in Version 1.8.2 an. Für den Flottenbetrieb gilt zusätzlich eine zentrale Versionsvorgabe.

1. Öffne **Artefakte → seekarten-1.8.2.jar → Verwendung prüfen → Maven**. Suche nach `de.werft:hafenportal:3.7.1` und wähle die Projekt-POM. Aus einer der beiden Verweislisten kannst du die POM auch mit **Mit Maven prüfen** übernehmen.
2. Lass **Profile** zunächst leer und **Scope** auf **Alle**. Klicke auf **Auflösung prüfen**. Im [Standardfall](2.5/1440-standard.png) wählt Maven 1.8.2.
3. Trage `flotte` unter **Profile** ein. Das bisherige Ergebnis verschwindet. Starte die Prüfung erneut und öffne **Abhängigkeitspfad**. Jetzt wählt Maven [1.9.0 statt 1.8.2](2.5/1440-profil.png). Dasselbe Beispiel ist [auf dem Smartphone](2.5/390-profil.png) zu sehen.
4. Öffne **Ausgewertete POMs**. Das Profil `flotte` importiert `de.werft:flotten-bom:5.1.0`. Diese [zusätzliche Quelle](2.5/1440-quellen.png) gibt die Version zentral vor. Öffne ihren Quelltext und suche nach `1.9.0`. In [Zeile 8](2.5/1440-bom.png) steht die verwaltete Version.
5. Prüfe vor dem Entfernen der JAR auch die Builds ohne Flottenprofil. Der Profilwechsel hat nur die Auswahl für diese Berechnung geändert. Die gespeicherten POMs bleiben unverändert.

## Was bedeutet das Ergebnis?

| Befund | Feld `status` | Bedeutung |
| --- | --- | --- |
| Geprüfte Version gewählt | `selected` | Gruppe, Artefakt, Endung, Classifier und Version sind im gewählten Klassenpfad enthalten. |
| Andere Version gewählt | `different` | Maven hat dieselbe Abhängigkeit mit abweichender Version ausgewählt. |
| Abhängigkeit nicht enthalten | `absent` | Das Projektmodell ist aufgelöst. Die Abhängigkeit fehlt im gewählten Klassenpfad. Eine POM kann trotzdem als Eltern-POM oder BOM ins Modell eingehen. |
| Auflösung unvollständig | `incomplete` | Die Berechnung liefert keine belastbare Entscheidung, etwa bei einer fehlenden oder widersprüchlichen POM. `issues` nennt den Grund. Leere Listen haben hier keine Aussagekraft zur Verwendung. |

Die drei Zähler unter **Verwendung prüfen** zählen Buildberichte, direkte und indirekte Verweise. Der Reiter **Maven** prüft gezielt ein Projekt mit einer definierten Konfiguration. Er ist auch dann nutzbar, wenn die Verweislisten keinen Kandidaten zeigen. Der Server startet keine vollständige Maven-Auflösung für alle Projekte beim Verschieben oder Löschen. Ein einzelner Befund gibt keine Löschung frei.

## Eingaben und Modell

- **Ausgangsprojekt** ist eine physische Haupt-POM ohne Classifier. Der Projektfinder nutzt `GET /api/v1/artifacts?mainPom=true`. Der Filter gilt vor der Zählung und Seitenwahl.
- **Profile** sind Profil-IDs der Projekt-POM oder ihrer Eltern. Trenne sie durch Kommas. `!betrieb` deaktiviert ein Profil. Unbekannte IDs führen zu einer unvollständigen Auflösung. `activeProfiles` zeigt die im Ausgangsprojekt und seinen Eltern aktiven Profil-IDs.
- **Scope** filtert nach der Konfliktentscheidung den Klassenpfad. `all` umfasst alle ausgewählten Abhängigkeiten. `compile` enthält auch bereitgestellte Abhängigkeiten. `runtime` enthält Compile- und Laufzeitabhängigkeiten. `test` umfasst den Testklassenpfad.
- **Maven-Properties** sind Benutzerwerte wie `region=ost`, je Zeile ein Paar. Sie können Profile aktivieren und Platzhalter im Ausgangsprojekt setzen. Für Abhängigkeitsmodelle fließen sie entsprechend dem Maven-Deskriptorverfahren als Systemwerte in die Modellbildung ein. Keine Zugangsdaten eintragen.
- Maximal 20 Profile und 20 Properties sind zulässig. Namen bestehen aus 1 bis 100 ASCII-Buchstaben, Ziffern, Punkten, Bindestrichen oder Unterstrichen. Werte dürfen bis zu 256 Zeichen ohne Steuerzeichen enthalten.

Depot verwendet den [Apache Maven Model Builder 3.9.16](https://maven.apache.org/ref/3.9.16/maven-model-builder/) für das effektive Modell und Maven Resolver 1.9.27 für die Projektauswahl. Dazu gehören Vererbung, importierte Stücklisten (BOMs), lokale Versionsverwaltung, Ausschlüsse, optionale Abhängigkeiten, Versionsbereiche und konkurrierende Pfade. Die [Maven-Dokumentation](https://maven.apache.org/guides/introduction/introduction-to-dependency-mechanism.html) beschreibt Versionsauswahl und Gültigkeitsbereiche.

## Welche Quellen werden berücksichtigt?

Die Analyse verwendet die für das aktuelle Konto lesbaren POMs in aktivierten physischen Repositories und im vorhandenen Remote-Cache. Die Berechtigungen gelten separat für Ausgangsprojekt, Ziel und jede weitere POM. Für die gesamte Anfrage gilt derselbe Datenbankstand.

Bei mehreren Fundorten derselben Koordinaten hat das Repository des Ausgangsprojekts Vorrang. Sind dort keine passenden Daten vorhanden und weichen die verfügbaren POMs anderer Quellen voneinander ab, lautet der Befund `incomplete`. Für Versionsbereiche kommen nur sichtbare Haupt-POMs infrage. Bei einem normalen SNAPSHOT-Verweis zählt die zuletzt gespeicherte passende POM im jeweiligen Repository. Der Vergleich mit der Zielversion bezieht sich auf die SNAPSHOT-Basisversion. Bei einem fest angegebenen Zeitstempel muss genau die zugehörige POM vorliegen. Dann berücksichtigt der Vergleich auch den Zeitstempel im Zieldateinamen.

Depot ermittelt den Abhängigkeitsgraphen anhand gespeicherter Projektmodelle. Es lädt keine Binärdateien nach und prüft nicht die Verfügbarkeit jeder JAR. Der Befund beweist weder einen historischen Abruf noch eine konkrete Herkunft der eingelesenen Binärdatei. Prüfe dafür Buildberichte und Abrufe. Lokale Änderungen einer Entwickler-Workstation, Reactor-Projekte ohne veröffentlichte POM, private Maven-Einstellungen, Mirrors, Plugins und Build-Erweiterungen werden nicht ausgeführt oder übernommen.

## REST-Schnittstelle

`POST /api/v1/artifacts/resolution` mit Anmeldung und `Content-Type: application/json`. Die Weboberfläche setzt zusätzlich `X-Depot-UI: 1`. Für `target` und `project` jeweils Repository, Pfad und aktuelle SHA-256 der Datei aus den Dateidetails oder der Suche übernehmen. Beide Variablen im Beispiel stehen für 64 kleine Hexadezimalzeichen.

```sh
curl -u leser -H 'Content-Type: application/json' \
  http://127.0.0.1:8181/api/v1/artifacts/resolution --data-binary @- <<JSON
{
  "target": {
    "repo": "libs-release-local",
    "path": "de/werft/seekarten/1.8.2/seekarten-1.8.2.jar",
    "sha256": "$DEPOT_DATEI_SHA256"
  },
  "project": {
    "repo": "libs-release-local",
    "path": "de/werft/hafenportal/3.7.1/hafenportal-3.7.1.pom",
    "sha256": "$DEPOT_PROJEKT_SHA256"
  },
  "scope": "all",
  "profiles": ["flotte"],
  "properties": {}
}
JSON
```

Die Antwort enthält `selectedVersion` und den wirksamen `scope` der Zielabhängigkeit oder jeweils `null`. `steps` führt vom Projekt bis zur letzten verweisenden POM. Jeder Schritt beschreibt die ausgehende Abhängigkeit mit dem im Graphen ermittelten Scope. `omittedVersions` enthält erkennbare verworfene oder überschriebene Versionsangaben. Diese Liste ist keine vollständige Änderungshistorie des Modells. `dependencies` enthält die ausgewählten Abhängigkeiten des Klassenpfads und `dependencyCount` ihre Anzahl. `sources` nennt die eingelesenen POMs einschließlich der Quellen, die bei der Auswahl konkurrierender Pfade berücksichtigt wurden.

HTTP 200 enthält auch den fachlichen Status `incomplete`. Ungültige Eingaben ergeben 400, fehlende Anmeldung 401, ein nicht sichtbares oder fehlendes Ziel bzw. Projekt 404 und ein geänderter Dateistand 409. Bei belegten Prüfplätzen meldet Depot 429. Eine deaktivierte ausgewählte Quelle kann 503 liefern.

## Betriebsgrenzen

Jede Prüfung läuft in einem separaten Java-Prozess ohne Depot-Anmeldedaten. Nur der Server liest den berechtigten Bestand. Die Kommunikation erfolgt über private Prozesskanäle. Der Prozess ist keine Betriebssystem-Sandbox. Maven erhält Modelle aus dem Speicher. Repository-URLs aus POMs, relative Elternpfade und lokale Maven-Einstellungen liefern keine Quellen. Dateibasierte Profilaktivierung und `systemPath` ergeben einen unvollständigen Befund. Automatische JDK- und OS-Profile beziehen sich auf die Java- und Betriebssystemumgebung des Prüfprozesses.

Zwei gleichzeitige Prüfungen sind vorgesehen. Pro Prozess gelten 192 MiB Java-Heap und 30 Sekunden Laufzeit. Dazu kommt die Zeit für Datenbankzugriffe und HTTP. Depot begrenzt die Berechnung auf 2 MiB je POM, 32 MiB POM-Daten, 1.024 Nachfragen beim Katalog, 2.048 sichtbare Versionen je Bereichsabfrage und 20.000 besuchte Graphknoten. Die Grenze von acht Schritten aus dem Reiter **Transitiv** gilt für die Maven-Auflösung nicht.
