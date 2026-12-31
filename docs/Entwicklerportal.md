# Jarbor 4.0.0 · Entwicklerportal

Für einzelne Dateien kannst du im Portal **Jarbor CLI** wählen. [Anleitung und Befehle](CLI.md)

## Eine JAR einbinden

1. Öffne **Entwicklerportal**, wähle **Maven** oder **Gradle Kotlin** und das gewünschte Repository. Wenn du bereits in den Details einer JAR bist, führt **Im Entwicklerportal öffnen** direkt zur physischen Datei.
2. Lass die Aufgabe auf **Pakete abrufen**. Suche nach einem Teil des Pfads, der Group-ID oder des Dateinamens. Bei einer Abfrage mit Doppelpunkt verwendet Jarbor den exakten Maven-Filter. Bei mehreren Treffern prüfe die Version und den Namen der physischen Quelle.
3. Wähle die JAR. Die hervorgehobene Zeile oder der markierte Block in der Vorschau enthält deine Abhängigkeit. Unter **Ordner öffnen** siehst du die zugehörigen Dateien.
4. Lege für die Beispiele einen neuen Projektordner an. Lade bei Maven **settings.xml** und **pom.xml** in denselben Ordner, bei Gradle **build.gradle.kts**. Die Kopieraktion übernimmt die vollständige angezeigte Datei. Für ein bestehendes Projekt übernimm nur die benötigten Einträge und erhalte die vorhandenen Einstellungen.
5. Setze die angezeigte Umgebungsvariable im Prozess deines Build-Werkzeugs. Führe den passenden Befehl im neuen Ordner aus.

| Werkzeug | Mit ausgewählter JAR | Ohne ausgewählte JAR |
| --- | --- | --- |
| Maven | `mvn -s settings.xml dependency:resolve` | `mvn -s settings.xml validate` |
| Gradle Kotlin | `gradle resolveJarbor` | `gradle help` |

Ohne JAR prüfst du die Projektkonfiguration. Das bestätigt keine Verbindung zum Repository. Der Gradle-Task `resolveJarbor` ist Teil der erzeugten Beispieldatei. Für Maven und Gradle muss das jeweilige Werkzeug mit einem passenden JDK installiert sein.

**Zugang.** Bei **Konto und Passwort** steht der Benutzername in der Vorlage, das Passwort kommt aus `DEPOT_PASSWORD`. Bei **CI mit Token** steht der technische Benutzer `depot` in der Vorlage. Das Token kommt aus `DEPOT_TOKEN`. Die Firmenanmeldung bietet nur diese technische Variante für den Build an. Unterschiedliche Konten und Tokens können unterschiedliche Pfade lesen oder beschreiben. Weder Passwörter noch Tokens gehören in die Projektdateien. Verwende im Netzwerk HTTPS. Die Gradle-Vorlage schaltet die Prüfung unsicherer HTTP-Quellen nicht ab.

**Herkunft.** Jarbor prüft bei der Auswahl die SHA-256 der gespeicherten Datei. Liefert eine virtuelle Gruppe unter demselben Pfad einen anderen Inhalt, bleibt die Vorlage gesperrt. Wähle dann den Treffer aus der vorrangigen Quelle oder ein anderes Repository. Bei unveränderten Kopien akzeptiert Jarbor auch eine identische Prüfsumme. Ein Direktlink mit veralteter Prüfsumme erfordert eine neue Auswahl.

Die Vorschau zeigt den lesbaren Katalogbestand zum Zeitpunkt der Auswahl. Sie lädt keine Abhängigkeiten nach. Die erzeugten Dateien enthalten Maven-Koordinaten und keine feste Prüfsummenbindung. Zeitgestempelte Snapshots verwenden die veränderliche Basisversion. Classifier wie `sources` bleiben erhalten. Für einen zuverlässigen Herkunftsnachweis prüfe die tatsächlichen Abrufe und die SHA-256 im Build. Lokale Caches, weitere Maven-Quellen wie Central oder fehlende transitive POMs können das Ergebnis beeinflussen. Maven kann auch Plugins separat beziehen.

## Ein eigenes Projekt veröffentlichen

Wähle ein lokales Repository mit Schreibrecht und die Aufgabe **Veröffentlichen**. Bei geschützten Zielen führt der Weg über die Freigabe unter **Builds**. Virtuelle und externe Repositories sind keine direkten Schreibziele. Prüfe bei individuellen Rechten, ob der Projektpfad freigegeben ist.

Passe vor dem ersten Upload die Beispielkoordinaten `com.example:jarbor-demo` und die Version an. Für reine Release-Ziele schlägt das Portal `1.0.0` vor, für Snapshot- und gemischte Ziele `1.0.0-SNAPSHOT`. Bei gemischten Zielen enthält die Maven-Vorlage beide Veröffentlichungseinträge.

Die Befehle `mvn -s settings.xml deploy` und `gradle publish` veröffentlichen tatsächlich Artefakte. Das Öffnen des Portals, Kopieren und Herunterladen ändern den Bestand nicht. Ein leeres Beispielprojekt enthält noch keinen eigenen Programmcode.

## Verwendete Schnittstellen

| Abruf | Zweck |
| --- | --- |
| `GET /api/v1/overview` | Sichtbare Repositories, Versionsrichtlinie, Zugang und mögliche Schreibziele |
| `GET /api/v1/artifacts?repo=libs-release-local&extension=jar&match=exact&q=paket-client&limit=5&offset=0` | Gespeicherte JARs suchen und seitenweise anzeigen |
| `GET /api/v1/artifacts/detail?repo=…&path=…` | Physische Datei, Koordinaten, Fundorte und Prüfsummen lesen |
| `/artifactory/{repo}/{path}` | Dateien durch das Build-Werkzeug abrufen oder veröffentlichen |

Die Vorlagen entstehen im Browser. Der bestehende Dialog **Projekt verbinden** liefert weiterhin kurze Ausschnitte. Über **Zum Entwicklerportal** öffnet sich die vollständige Vorlage für das Repository.

[OpenAPI](OpenAPI-3.9.json) · [Prüfbericht](QS-3.9.0.md) · [Anleitung](../README.md)
