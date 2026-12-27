# Depot 1.9.0 · Sicherungs-API

Für einen einzelnen defekten Inhalt gibt es die [Reparatur aus einem geprüften Archiv](Reparatur-API.md). Sie wirkt auf das laufende System. Die hier beschriebene vollständige Wiederherstellung erzeugt weiterhin ein separates Ziel.

Alle Endpunkte unter `/api/v1/backups` benötigen ein Administratorkonto. Für direkte API-Aufrufe HTTP Basic mit einem solchen Konto verwenden. Die Webanwendung verwendet eine Sitzung auf derselben Herkunft und bei Änderungen den Header `X-Depot-UI: 1`. Build-Tokens und individuelle Repository-Rechte gewähren keinen Zugriff.

Jarbor 3.0 schreibt Format 6 und liest auch die Formate 1 bis 5. Der abgeleitete [Maven-Index](Maven-Suche-API.md) wird nach dem Wiederherstellen beim ersten Start aus den Pfaden neu aufgebaut. Der letzte Bericht der [Integritätsprüfung](Integritaet-API.md) gehört zur laufenden Instanz. Im wiederhergestellten Ziel beginnt die Prüfung mit leerem Verlauf und ausgeschaltetem Prüfplan.

## Instanzkonfiguration ab 3.1

Die [Systemkonfiguration](Systemkonfiguration-API.md) einschließlich Verlauf in `settings.json` muss separat gesichert werden. Das Datenarchiv enthält die **aktiven** öffentlichen Zertifikatsprofile als PEM-Dateien, auch wenn sie in der Oberfläche angelegt wurden. Nach Rücksicherung ohne die zugehörige Instanzkonfiguration erscheinen sie als externe Profile. Bei zusätzlicher Wiederherstellung der Konfiguration auf gleichnamige Zertifikate achten. Abweichende Inhalte verhindern den Start.

## Prüfberichte und Freigaben ab Format 6

Das Archiv enthält die Prüfhistorie einschließlich Sperrgründen und die Zuordnung einer Freigabe zu Build, Zielinstanz, Prüfsumme, Prüfrevision, Akteur, Zeitpunkt und Regelstand. Frühere Formate stellen diese Einträge nicht bereit. Ältere Jarbor-Versionen können Format 6 nicht lesen.

**Vor dem Wiederanlauf** die [Freigaberegeln und OIDC-Einstellungen](Teamfreigabe-API.md) aus der separat verwahrten Betriebsumgebung wieder einrichten. Insbesondere fehlen ohne `DEPOT_RELEASE_REPOS` die Schreibbeschränkungen der bisher geschützten Ziele. Sitzungen und externe Gruppenanmeldungen werden nicht wiederhergestellt.

## Webhooks ab Format 5

`db/webhooks.copy` und `db/webhook_events.copy` enthalten Ziele, verschlüsselte Signaturschlüssel, Ereignisse und Zustellstatus. Das Archiv enthält auch `connections.key` und die verwendeten PEM-Profile. Der Zugriff auf eine Sicherung erlaubt daher die Wiederherstellung der Schlüssel. Eine fehlende referenzierte PEM-Datei verhindert die Sicherung.

Im wiederhergestellten Ziel sind alle Webhooks deaktiviert. Zum Zeitpunkt der Sicherung laufende Übertragungen werden wieder als wartend markiert. Vor dem Aktivieren die Zieladressen, Freigaben und bereits verarbeiteten Ereignis-IDs mit der Pipeline abgleichen. Ein Ereignis kann auf dem ursprünglichen System schon verarbeitet worden sein. Das normale Update eines Datenverzeichnisses behält aktive Ziele bei. Bei einer Rückkehr zu 2.8 nur die vor dem Update erstellte Sicherung der alten Version verwenden.

## Haltefrist im Format 4

Die Datei `db/storage_policy-v4.copy` enthält die globale Haltefrist für verwaiste Binärobjekte. Beim Wiederherstellen bleibt diese Frist erhalten. Für ältere Formate gilt der Standard von sieben Tagen. Die automatische Bereinigung ist nach jeder Wiederherstellung ausgeschaltet.

Binärobjekte ohne Verweis aus aktiven Dateien oder dem Papierkorb und ihre Erfassungszeitpunkte gehören nicht zum Archiv. Das gilt auch während der Haltefrist. Ein endgültig geleerter Papierkorb lässt sich aus einer danach erstellten Sicherung nicht zurückholen. Für eine Rückkehr zu Depot 1.5 oder älter ist eine Sicherung der entsprechenden Version erforderlich.

## Ablauf

| Anfrage | Antwort |
| --- | --- |
| `GET /api/v1/backups` | 200 mit Sicherungskatalog, Auftragsverlauf und Zeitplan |
| `POST /api/v1/backups` | 202 mit Auftrag für eine vollständige Sicherung |
| `POST /api/v1/backups/{id}/verify` | 202 mit Auftrag zur Integritätsprüfung |
| `POST /api/v1/backups/{id}/restore` | 202 mit Auftrag zum Aufbau einer neuen lokalen Kopie |
| `PUT /api/v1/backups/schedule` | 204 nach Änderung des täglichen Zeitplans |

**202 bedeutet, dass der Server den Auftrag angenommen hat.** Für den Abschluss wiederholt die Übersicht abrufen und unter `jobs` nach der zurückgegebenen Auftrags-ID suchen. Ein Intervall von ein bis zwei Sekunden genügt. Die Aktionen zur Sicherung, Prüfung und Wiederherstellung laufen nacheinander. Ein weiterer Start während eines laufenden Auftrags ergibt 409. Ein Abbruch der Browseranfrage beendet den Auftrag nicht. Vor einem erneuten Start immer den Verlauf prüfen.

### Felder der Übersicht

| Feld | Inhalt |
| --- | --- |
| directory, restoreRoot | Absolute Pfade auf dem Server |
| zone, windows | Zeitzone des Servers und Angabe des Betriebssystems für die Startanleitung |
| enabled, time, revision, nextRun | Aktivierung, Uhrzeit, Änderungsversion des Zeitplans und nächster Termin. Ohne Zeitplan ist nextRun null. |
| busy | Derzeit läuft ein Auftrag. |
| items | Sicherungen mit id, created, scheduled, bytes, objects, files, sha256, verified, valid und available |
| jobs | Die letzten 100 Aufträge mit id, action, backupId, scheduled, started, finished, status, message und target |

Zeitstempel verwenden ISO 8601. Die Aktionen heißen `create`, `verify` und `restore`. Ein Auftrag beginnt mit `running` und endet mit `success` oder `failed`. Nach einem Neustart steht ein unterbrochener Auftrag als fehlgeschlagen im Verlauf. Das Ergebnis einer Wiederherstellung steht bei Erfolg in `target`. Die Sicherungs-ID in `backupId` ist unabhängig von der Auftrags-ID.

`files` zählt aktive Dateipfade und Dateien im Papierkorb, `objects` die dafür benötigten verschiedenen Binärdateien und `bytes` die Größe des ZIP-Archivs. `available` bedeutet, dass ZIP und JSON vorliegen. `valid` ist zunächst null und zeigt danach das Ergebnis der letzten Prüfung. `verified` nennt den Zeitpunkt. Eine manuelle Sicherung muss separat geprüft werden. Der tägliche Lauf schließt die Prüfung ein.

## Beispiel einer Wiederherstellung

1. `POST /api/v1/backups` ohne Inhalt oder mit `{}` senden. Auf erfolgreichen Abschluss warten und den Eintrag zu `backupId` in `items` suchen.
2. `POST /api/v1/backups/{id}/verify` ohne Inhalt oder mit `{}` senden. Auf erfolgreichen Abschluss warten und prüfen, dass `available` und `valid` beide wahr sind.
3. Erst nach fachlicher Freigabe `POST /api/v1/backups/{id}/restore` mit `Content-Type: application/json` und dem SHA-256-Wert des geprüften Archivs senden.

```json
{
  "sha256": "<vollständiger SHA-256-Wert aus items>",
  "confirm": "WIEDERHERSTELLEN"
}
```

4. Die Wiederherstellung kopiert das Archiv in einen privaten Arbeitsordner, prüft es erneut und lädt ausschließlich fest definierte Tabellen in ein neues PostgreSQL. Die SQL-Befehle und die Zieldateistruktur stammen aus Depot. Die Objektverweise müssen mit dem geprüften Archiv übereinstimmen. Das temporäre PostgreSQL auf 127.0.0.1, Port 55439, wird danach beendet. Erst dann wird der neue Ordner unter `target` veröffentlicht.
5. Die Anwendung schaltet nicht automatisch auf die Kopie um. Den alten Dienst vollständig stoppen und beim Neustart `DEPOT_DATA` auf das Ziel setzen. `DEPOT_JDBC` für den Start der Kopie entfernen. Da das Ziel unter dem bisherigen Datenverzeichnis liegt, den Elternordner erhalten. Die Kopie hat ein neues Datenbankpasswort und eine eigene Zuordnung zwischen Objektverzeichnis und Datenbank. Beide automatischen Zeitpläne sind ausgeschaltet. Wiederhergestellte Konten, Mitgliedschaften und Tokens vor weiteren Zugriffen prüfen.

## Zeitplan

`PUT /api/v1/backups/schedule` erwartet JSON mit der aktuellen globalen Revision aus der Sicherungsübersicht.

```json
{
  "enabled": true,
  "time": "02:30",
  "revision": "<Revision des Zeitplans>"
}
```

Zum Abschalten `enabled` auf false setzen und weiterhin eine gültige Zeit sowie die aktuelle Revision mitsenden. Die Zeitzone richtet sich nach dem Server. Der Timer prüft etwa alle 15 Sekunden. Bei der Umstellung auf Sommerzeit verschiebt sich eine übersprungene Uhrzeit um die Dauer der Lücke. Bei doppelten Ortszeiten wird der frühere Zeitpunkt gewählt. Nach längerer Unterbrechung wird nur ein ausstehender Termin nachgeholt. Ein fehlgeschlagener Versuch führt zum nächsten regulären Termin. Eine zwischenzeitliche manuelle Sicherung ist möglich.

## Fehler und Betrieb

| Status | Vorgehen |
| --- | --- |
| 400 | Uhrzeit, Pflichtfelder, IDs und Bestätigungswort prüfen. |
| 401 / 403 | Erneut anmelden, Rolle und bei Webanfragen den Schutzheader prüfen. |
| 404 | Sicherungs-ID und beide Dateien des Paares prüfen. |
| 409 | Verlauf und Revision aktualisieren, laufenden Auftrag abwarten oder Archiv erneut prüfen. |
| 503 | Erreichbarkeit und Lesbarkeit des Sicherungsordners prüfen. |
| Auftrag failed | Meldung und Serverprotokoll prüfen. Verfügbaren Platz, Dateien, lokale PostgreSQL-Programme und Port 55439 kontrollieren. |

Der Sicherungsordner ist ein vertrauenswürdiger lokaler Speicherort. Bei einer neuen Installation liest Depot dort vorhandene vollständige Paare mit UUID-Dateinamen ein. Bei der ersten Übernahme den SHA-256-Wert mit einem gesondert gesicherten Referenzwert abgleichen. Bereits bekannte Prüfsummen werden nicht aus einer veränderten JSON-Datei übernommen. Archive sind unverschlüsselt und enthalten sensible Daten einschließlich des Schlüssels für Remote-Zugänge. Es gibt keinen Datei-Upload oder Download über diese API. Nur Administratoren dürfen Zugriff auf den privaten Ablageort erhalten. Die Sicherung ist kein Ersatz für eine externe Kopie.

[Installation und Wiederanlauf](../README.md) · [Speicherverwaltung](Speicher-API.md) · [QS-Bericht](QS-0.7.0.md)

## Archivversion ab Depot 0.9

Format 2 ergänzt die fest definierten Tabellen builds, build_files und build_promotions. Ein Verweis im Build-Verlauf allein hält kein Binärobjekt im Archiv. Maßgeblich sind aktive Dateien und der Papierkorb. Beim Wiederherstellen eines Archivs aus 0.7 oder 0.8 im Format 1 bleiben die drei neuen Tabellen leer. Die Zuordnung der Archivversion zur Tabellenliste wird vor dem Import geprüft. Frühere Depot-Versionen können Archive im Format 2 nicht lesen.

## Archivversion ab Depot 1.1

Format 3 schreibt die aktiven Artefakte und den Papierkorb einschließlich der Eigenschaften in `db/artifacts-v3.copy` und `db/trash_files-v3.copy`. Anders benannte Einträge verhindern eine Verwechslung der Spaltenlisten mit älteren Sicherungen. Bei der Wiederherstellung erzeugt Depot neue Revisionskennungen. Entwürfe aus der ursprünglichen Instanz können dadurch den wiederhergestellten Stand nicht unbemerkt überschreiben. Formate 1 und 2 bleiben lesbar und erhalten je Datei einen leeren Eigenschaftensatz.
