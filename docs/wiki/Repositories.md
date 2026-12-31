# Repositories und Auflösungsreihenfolge

| Schlüssel ab Werk | Typ | Zweck |
| --- | --- | --- |
| `libs-release-local` | lokal | Veröffentlichte Versionen wie `1.0.0` |
| `libs-snapshot-local` | lokal | Entwicklungsstände wie `1.1.0-SNAPSHOT` |
| `central-proxy` | extern | Artefakte aus Maven Central abrufen und zwischenspeichern |
| `maven-public` | virtuell | Gemeinsamer Lesezugang zu den drei Quellen in dieser Reihenfolge |

Eine virtuelle Gruppe besitzt keine zusätzliche Kopie der Datei. Bei gleichem Pfad entscheidet die Auflösungsreihenfolge. Die Gruppe `maven-public` verwendet standardmäßig die URL `http://127.0.0.1:8181/artifactory/maven-public/`. Für eigene Deployments wählst du ein beschreibbares lokales Repository.

## Eine externe Quelle einrichten

1. Prüfe im Bereich **Repositories** zuerst, ob eine vorhandene Quelle den Zweck erfüllt. Lege für eine andere Quelle einen eigenen Schlüssel und ihre HTTPS-Basis-URL fest. Verwende die Repository-Wurzel, keine HTML-Suchseite.
2. Prüfe die Freigabe des Zielhosts, das passende Zertifikatsprofil und gegebenenfalls den ausgehenden Proxy. Begrenze die erlaubten Gruppen auf den benötigten Namensraum.
3. Nutze den Verbindungstest mit einem bekannten POM-Pfad. Prüfe bei Fehlern DNS, TLS-Vertrauen, Zugang und den Pfad getrennt.
4. Übernimm die Quelle in die gewünschte virtuelle Gruppe. Teste in der Vorschau einen konkreten Pfad wie `com/example/demo/1.0.0/demo-1.0.0.jar` vor und nach der Änderung.
5. Kontrolliere die tatsächlich gelieferte Datei mit dem Konto, das auch der Build verwendet. Vergleiche die Prüfsumme mit der erwarteten Quelle.

**Verbindungen** zeigt die Gruppen einer Quelle und die Reihenfolge der Quellen einer Gruppe. Die Vorschau arbeitet mit lokal verfügbaren Informationen. Ein Verbindungstest und der [historische Abruf](Suche-und-Herkunft.md) beantworten andere Fragen.

[Zurück zum Handbuch](Home.md)
