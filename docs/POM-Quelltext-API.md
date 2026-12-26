# Depot 2.2.0 · POM-Quelltext

[Bedienung](../README.md) · [Moduldateien](Moduldateien-API.md) · [OpenAPI](OpenAPI-2.2.json) · [Abnahme](QS-2.2.0.md)

## Die richtige Datei finden

Unter **Abhängigkeiten** öffnet **POM öffnen** den Graphen und **POM-Quelltext** die gespeicherte Projektdatei. Die Textansicht ist schon in der Trefferliste verfügbar, auch wenn sich die POM nicht als XML auswerten lässt. Im Graphen ist sie am Startmodul und je Fundort erreichbar. Bei einem JAR unter **Artefakte** wird die POM derselben Veröffentlichung im selben physischen Repository angeboten.

Die Suche ignoriert Groß- und Kleinschreibung. Sie findet wörtliche, nicht überlappende Treffer innerhalb einer Zeile über alle Seiten. **Strg + F** oder **⌘ + F** legt den Fokus ins Suchfeld. Mit **Eingabe**, **Umschalt + Eingabe** oder den Pfeilschaltflächen springt man zum nächsten oder vorherigen Treffer. Der Treffer bleibt auch nach dem Umschalten des Zeilenumbruchs markiert. Große Dokumente sind in Abschnitte mit maximal 180 Zeilen und 20.000 UTF-16-Codeeinheiten aufgeteilt. Die Zeilennummern beziehen sich auf die Datei. Die Hervorhebung von XML-Namen und Kommentaren entfällt bei besonders dichtem oder nicht unterstütztem Markup.

**Quelltext kopieren** übergibt den vollständigen dekodierten Text an die Zwischenablage. Dafür benötigt der Browser einen erlaubten Zugriff auf die Zwischenablage. Für die unveränderten Originalbytes einschließlich einer etwaigen Byte Order Mark den Datei-Download verwenden. Vor der Weitergabe Kommentare und interne Angaben prüfen.

## HTTP-Anfrage

`GET /api/v1/artifacts/pom-source` benötigt eine gültige Anmeldung. Genau einmal die drei Parameter als URL-kodierte Werte angeben.

| Parameter | Herkunft |
| --- | --- |
| `repo` | Schlüssel des physischen lokalen Repositorys oder des Remote-Caches |
| `path` | Relativer Pfad der gewünschten POM mit Maven-Koordinaten und Endung `pom` |
| `sha256` | 64 kleine Hexadezimalzeichen der gewählten POM |

Bei einer direkt ausgewählten POM gelten `repo`, `path` und `sha256` des Treffers. Auch eine POM mit Classifier kann so geöffnet werden. Für die zum JAR gehörende Haupt-POM liefert `GET /api/v1/artifacts/detail` die Felder `pomPath` und `pomSha256`. Beide sind bei fehlender oder nicht lesbarer Zuordnung `null`. Bei einem zeitgestempelten Snapshot muss die POM zum Zeitstempel und zur Buildnummer passen. Die Prüfsumme des JAR ist für diese Anfrage ungeeignet.

```sh
curl -u leser --get 'http://127.0.0.1:8181/api/v1/artifacts/pom-source' \
  --data-urlencode 'repo=libs-release-local' \
  --data-urlencode 'path=de/werft/routenplaner/2.4.0/routenplaner-2.4.0.pom' \
  --data-urlencode "sha256=$DEPOT_POM_SHA256"
```

Die JSON-Antwort enthält `repo`, `path`, `sha256`, `size` in Bytes, `encoding` und `text`. Größe und SHA-256 beziehen sich auf die Originaldatei. Depot prüft Größe und Inhalt gegen den Katalog, entfernt eine führende Byte Order Mark bei der Dekodierung und erhält die Zeilenenden im Text. Die Anzeige vereinheitlicht Zeilenumbrüche. Standard ist UTF-8. Unterstützt sind auch UTF-16LE und UTF-16BE mit Kennung oder erkennbarem XML-Anfang sowie deklarierte US-ASCII-, ISO-8859-1- und Windows-1252-Dateien.

Es wird kein XML-Modell aufgebaut. Platzhalter, Entities und Kommentare bleiben im Text erhalten. Es gibt keine Aufrufe externer Quellen, keine Parent-Auflösung und keine Auswertung von Profilen.

| Status | Bedeutung |
| --- | --- |
| 400 | Fehlender, doppelter oder ungültiger Parameter, virtuelle Quelle oder unpassende Datei |
| 401 | Anmeldung erforderlich |
| 404 | Datei fehlt oder ist nicht sichtbar |
| 409 | SHA-256 stimmt nicht mehr mit der Auswahl überein. Ausgangsansicht aktualisieren und neu auswählen. |
| 413 | Mehr als 2 MiB |
| 415 | Ungültige Bytes, nicht unterstützte oder widersprüchliche Kodierung oder Steuerzeichen unter U+0020 außer Tab, CR und LF |
| 429 | Zu viele Anmeldeversuche |
| 503 | Quelle deaktiviert oder gespeichertes Objekt fehlt, ist beschädigt oder nicht lesbar |
