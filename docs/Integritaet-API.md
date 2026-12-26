# Depot 1.9.0 · Integritätsprüfung

[Speicherverwaltung](Speicher-API.md) · [Sicherungen](Sicherungs-API.md) · [Einzelreparatur](Reparatur-API.md) · [OpenAPI](OpenAPI-1.9.json)

## Bestand prüfen

Unter **Speicher → Integritätsprüfung** starten Administratoren einen Hintergrundlauf. Depot vergleicht Länge und SHA-256 der lokalen Binärdateien mit den in PostgreSQL gespeicherten Werten. Als Grundlage dienen die beim Erfassen sichtbaren aktiven Dateien einschließlich Remote-Cache und die Dateien im Papierkorb. Jede SHA-256 wird einmal geprüft. Verwaiste Dateien und temporäre Uploads gehören nicht zu dieser Auswahl.

Nach einer Wiederherstellung im neuen Ziel eine Prüfung starten und die erwarteten Maven-Artefakte zusätzlich mit dem Build-Client abrufen. Eine saubere Prüfung belegt die Übereinstimmung der geprüften Binärdaten mit dem Katalog. Sie erkennt weder fehlende Katalogeinträge noch eine koordinierte Änderung von Katalog und Binärdaten. Für Sicherungsarchive gibt es die separate [Archivprüfung](Sicherungs-API.md).

## Aufrufe

Alle Aufrufe benötigen ein Administratorkonto. Direkte API-Clients können HTTP Basic verwenden. Die Webanwendung verwendet eine Sitzung auf derselben Herkunft mit `X-Depot-UI: 1` für Änderungen. Technische Build-Zugänge und Lesekonten haben keinen Zugriff. Alle Pfade beginnen mit `/api/v1/storage/integrity`. Keine Query-Parameter senden.

| Methode und Pfad relativ zur Basis | Eingabe | Antwort |
| --- | --- | --- |
| GET auf die Basis | – | 200 mit `{"job":null}` vor dem ersten Start, danach `{"job":{…}}` |
| POST auf die Basis | JSON `{}` | 202 mit dem neuen Auftrag. Die Antwort liefert unter anderem die Laufkennung `id`. |
| POST `/{id}/cancel` | JSON `{}` | 202 mit dem Auftrag im Zustand `cancelling`. Den Endzustand über GET abfragen. |
| GET `/{id}/export.json` | – | 200 mit dem letzten beendeten Auftrag als JSON-Anhang. Die Datei enthält auch bei Abbruch den erreichten Stand. |

Für automatisierte Clients nach dem Start die Kennung speichern, den Status mit Pause zwischen den Aufrufen lesen und vor der Auswertung die Kennung vergleichen. Während der Erfassung ist die Gesamtzahl noch unbekannt und steht auf 0. Nur bei `status == "completed"` und `errors == 0` ist der gesamte geprüfte Bestand ohne Befund. Ein leerer Bestand hat zusätzlich `total == 0`.

Ungültige Parameter ergeben 400, fehlende Anmeldung 401 und fehlende Rechte 403. Für eine ersetzte oder unbekannte UUID gilt 404. Bei gleichzeitigem Start, Export eines aktiven Laufs oder Abbruch eines abgeschlossenen Laufs kann 409 zurückkommen. Während der Prüfung lehnt Depot Bereinigung und manuelle Erfassung verwaister Objekte mit 409 ab. Die Prüfung wartet auf eine bereits ausgeführte Bereinigung, wenn diese den Speicher bereits exklusiv hält.

## Prüfplan und Verlauf ab 1.9

Die folgenden Routen verwenden dieselbe Basis. Nur Administratorkonten dürfen den Plan anzeigen und ändern oder historische Berichte lesen.

| Methode und Pfad | Ergebnis bei Erfolg |
| --- | --- |
| GET `/schedule` | 200 mit Zeitplan, Serverzeitzone `zone` und nächstem Termin `next` in UTC. Bei ausgeschaltetem Plan ist `next` null. |
| PUT `/schedule` | 200 mit gespeichertem Plan und neuer `revision`. Die Änderung betrifft zukünftige Starts. |
| GET `/history` | 200 mit `items`, den letzten 30 beendeten Läufen, neueste zuerst. Jeder Eintrag enthält die Berichtsfelder ohne `issues` sowie `scheduled` für den Start per Zeitplan. |
| GET `/history/{id}/export.json` | 200 mit dem Originalbericht einschließlich der Fehlerdetails als JSON-Anhang oder 404 bei einer unbekannten oder inzwischen entfernten Kennung. |

Zuerst den Plan laden. Für PUT genau diese vier Felder senden und die Beispielkennung durch die aktuelle Revision ersetzen.

```json
{
  "revision": "41e17a1b-2d0b-491b-99d7-ae3cd49d5130",
  "enabled": true,
  "time": "03:30",
  "weekday": 7
}
```

`weekday` ist eine ganze Zahl. 0 steht für täglich, 1 bis 7 für Montag bis Sonntag. Die Serverzeit `time` hat das Format HH:mm von 00:00 bis 23:59. Eine konkurrierende Änderung führt bei überholter Revision zu 409. Dann den Plan erneut lesen und den Entwurf prüfen. Beim Ausschalten alle vier Felder mit `enabled: false` senden. Eine laufende Prüfung endet dadurch nicht.

Der Plan ist standardmäßig ausgeschaltet. Beim Speichern berechnet Depot den nächsten zukünftigen Termin in der Serverzeitzone. Eine ausgelassene Uhrzeit bei der Zeitumstellung verschiebt sich um die Zeitlücke. Bei doppelter Stunde gilt der erste Zeitpunkt. Depot prüft die Fälligkeit im Abstand von etwa zehn Sekunden. Die Fortschreibung des Termins und der Start des Auftrags werden gemeinsam gespeichert.

Eine laufende Prüfung, eine exklusive Speicheroperation oder ein bereits aktiver Sicherungsauftrag verzögern den Start. Im laufenden Betrieb versucht Depot es bis zu einer Stunde nach dem Termin erneut. Später gestartete Sicherungen können parallel lesen. Bei großen Beständen Sicherungen und Integritätsprüfungen zeitlich trennen. Beim Serverstart berechnet Depot den nächsten zukünftigen Termin neu. Ein bereits fälliger Termin gilt als verpasst und löst eine Warnung aus. Nach längerer Ausfallzeit wird nur der zuletzt gespeicherte Termin als verpasst protokolliert.

Ein neuer Lauf ersetzt den aktuellen Bericht für die [Reparatur](Reparatur-API.md). Der Verlauf ist schreibgeschützt. Die ältere Export-Route außerhalb von `/history` bleibt auf den aktuellen Bericht begrenzt. Werden historische Befunde erneut relevant, eine neue Prüfung starten. Im [Monitoring](Monitoring-API.md) bleiben bekannte Schäden bis zum fehlerfreien vollständigen Lauf gemeldet, auch wenn der ursprüngliche Bericht aus dem Verlauf fällt.

## Felder im Prüfbericht

| Feld | Inhalt |
| --- | --- |
| id | UUID des Laufs |
| status | `running`, `cancelling`, `completed`, `cancelled` oder `failed`. Ein beendeter Lauf mit einzelnen defekten Dateien hat den Zustand `completed` und einen positiven Fehlerzähler. |
| started, finished | Beginn und Ende als Zeitstempel in UTC. Während der Prüfung ist `finished` null. |
| total, checked | Zahl der verschiedenen referenzierten Binärobjekte und der abschließend geprüften Objekte, jeweils einschließlich fehlerhafter Objekte |
| bytesRead | Gelesene Bytes, auch von teilweise gelesenen oder fehlerhaften Objekten. Bei abweichender Länge genügt die Dateigröße zur Erkennung. |
| errors | Zahl der fehlerhaften Objekte, auch über 100 hinaus |
| issues | Höchstens 100 Beispiele in SHA-256-Reihenfolge. Je Objekt werden erwartete `sha256`, ein `repo` und `path`, die Papierkorbzuordnung `trash`, die Gesamtzahl der Verweise `references` und der Grund `reason` geliefert. Ein aktiver Pfad erhält Vorrang vor einem Papierkorbpfad. |
| message | Hinweis bei Abbruch oder fehlgeschlagener Prüfung, sonst leer |

| Grund | Bedeutung |
| --- | --- |
| missing | Datei oder Unterverzeichnis fehlt |
| size | Länge der Datei weicht ab |
| checksum | Größe ist korrekt, SHA-256 des Inhalts weicht ab |
| unreadable | Kein reguläres Objekt, unzulässiger Pfad, Lesefehler oder Datei während der Prüfung ausgetauscht |
| metadata | Ungültige Objektkennung, unzulässige Länge oder widersprüchliche Größenangaben für denselben Inhalt |

Bei Bedarf Berichte vor dem Ausscheiden aus dem Verlauf extern sichern. Er enthält interne Pfade und Prüfsummen. Die Integritätsprüfung überschreibt oder löscht keine Dateien und ruft keine externe Quelle ab. Bei einer falschen Speicherzuordnung scheitert der Lauf als Ganzes. Für die Befunde `missing`, `size` und `checksum` aus einem abgeschlossenen Lauf kann ein Administrator eine separate [Reparatur aus einer geprüften Sicherung](Reparatur-API.md) bestätigen.

## Betrieb und Grenzen

Manuelle und geplante Prüfungen laufen unabhängig vom geöffneten Browser. Uploads und Downloads bleiben möglich. Nach der Bestandsaufnahme vorgenommene Änderungen gehören zum nächsten Lauf. Die Datenbank stellt die nach Inhalt gruppierte Liste über einen gehaltenen Cursor in Blöcken zu 128 Zeilen bereit. Während des Lesens bleibt eine Datenbankverbindung belegt. PostgreSQL benötigt für die Sortierung und Zwischenspeicherung unter Umständen temporären Plattenplatz. Je Objekt liest der Dienst in Blöcken bis 128 KiB. Der Abbruch fordert bei laufender Bestandsaufnahme den Abbruch der SQL-Anweisung an. Ein Dateizugriff kann noch bis zum Abschluss des aktuellen Lesevorgangs dauern.

Der Server speichert den Start und das Endergebnis des jeweils letzten Laufs in seiner Datenbank. Währenddessen ist der Fortschritt im Arbeitsspeicher verfügbar. Bei einem harten Prozessabbruch erscheint der unterbrochene Lauf nach dem Neustart als fehlgeschlagen ohne Fortschrittsdaten. Bei einer vorübergehenden Störung beim Speichern des Endberichts versucht der laufende Server die Speicherung erneut. Bis zum erfolgreichen Nachtrag erscheint der Zustand vorübergehend als `failed`. Ein neuer Start liefert in dieser Zeit 503. Der Verlauf und die Meldungen aktualisieren sich nach dem Speichern. Nach dem Update von 1.8 erscheint der bisherige Bericht einmal im Verlauf. Planänderungen, verpasste Termine, Start, Abbruchanforderung und Ende werden in den Aktivitäten vermerkt. Verlauf und Prüfplan gehören zur laufenden Instanz und werden nicht in Sicherungen übernommen. Das Sicherungsformat bleibt bei 4.

Das Objektverzeichnis ist ausschließlich durch diesen Depot-Prozess zu verwalten. Gleichzeitige externe Änderungen am Dateisystem sind kein unterstützter Betriebsmodus.
