# Maven verbinden und veröffentlichen

## Vorhandene Bibliothek einbinden

Öffne **Entwicklerportal → Maven → Pakete abrufen**. Wähle `maven-public` für den gemeinsamen Lesezugang oder ein bestimmtes Repository für eine gezielte Probe. Suche eine vorhandene JAR und prüfe Quelle, Version und Classifier. Bei einer frischen Installation kannst du zuerst das Beispiel unten veröffentlichen.

Lade die erzeugten Dateien `settings.xml` und `pom.xml` in einen neuen Projektordner. Für ein bestehendes Projekt übernimm nur die erforderlichen Einträge. Die Server-ID in den Einstellungen muss mit der ID übereinstimmen, die Maven für den betreffenden Zugriff benutzt. Die Portalvorlage liest bei der Kontovariante `DEPOT_PASSWORD` aus der Umgebung.

```bash
read -rs -p 'Jarbor-Passwort: ' DEPOT_PASSWORD
echo
export DEPOT_PASSWORD
mvn -s settings.xml dependency:resolve
unset DEPOT_PASSWORD
```

`mvn -s settings.xml validate` prüft die Projektstruktur. Für den Nachweis der Herkunft kontrolliere den tatsächlich aufgelösten Download. Ein bereits gefülltes lokales Maven-Repository kann Abrufe vermeiden.

## Das erste Deployment

1. Erzeuge in einem separaten Ordner über **Veröffentlichen** eine Maven-Vorlage für `libs-release-local`. Verwende ein Konto mit Schreibrecht für `com/example/`.
2. Setze im Beispielprojekt `groupId` auf `com.example`, `artifactId` auf `demo` und `version` auf `1.0.0`. Prüfe in `distributionManagement` Ziel-URL und ID. Bei Entwicklungsständen verwende das Snapshot-Ziel und eine Version mit `-SNAPSHOT`.
3. Setze das Passwort wie oben für den Prozess. `mvn -s settings.xml deploy` lädt das Projekt tatsächlich hoch. Entferne die Variable nach dem Lauf.
4. Suche in **Artefakte** nach `com.example:demo:1.0.0`. Prüfe JAR, POM und [virtuelle Zugriffe](Suche-und-Herkunft.md). Ein manueller Einzelupload erzeugt die übrigen Maven-Dateien nicht.

Bei einem geschützten Ziel verwende die [Build-Freigabe](Builds-und-Webhooks.md).

[Zurück zum Handbuch](Home.md)
