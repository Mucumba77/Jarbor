# Jarbor 3.3 · Wartung

Unter **Wartung** sehen Administratoren die nächsten Termine und den gemeinsamen Verlauf. Die Zeitpläne sind dieselben wie unter **Sicherungen** und **Speicher**. Änderungen gelten sofort auf allen drei Seiten. Eine Warnung bei gleicher Startzeit hilft, Termine zu versetzen. Sie reserviert kein Zeitfenster und kann Überschneidungen durch lange Laufzeiten nicht vorhersagen.

## Übersicht lesen

`GET /api/v1/maintenance` nimmt keine Parameter an. Alle hier beschriebenen Aufrufe erfordern Administratorrechte. Bei fehlender Anmeldung antwortet Jarbor mit 401, bei fehlender Berechtigung mit 403. Für schreibende Aufrufe der Weboberfläche gelten die vorhandenen Sitzungs- und Herkunftsprüfungen. Das regelmäßige Lesen der Übersicht verlängert die Inaktivitätsfrist der Sitzung nicht.

| Feld | Inhalt |
| --- | --- |
| `time`, `zone` | Serverzeit als ISO-Zeitstempel und Zeitzone des Servers |
| `plans` | Je ein Eintrag für `backup`, `integrity` und `cleanup`. Anhand von `task` auswählen. |
| `runs` | Bis zu 100 der neuesten verfügbaren Vorgänge, absteigend nach `started` |

Ein Plan enthält `task`, `revision`, `enabled`, `frequency`, `time`, `weekday`, `next`, `days` und `orphanDays`. Die Uhrzeit ist eine Serveruhrzeit im Format `HH:mm`. `next` ist ein absoluter Zeitstempel oder bei ausgeschaltetem Plan `null`. Die Tagesfristen sind nur für die Bereinigung relevant, sonst jeweils 0.

## Pläne ändern

Den aktuellen Wert von `revision` aus dem jeweiligen Plan verwenden. Bei Erfolg liefert die Integritätsprüfung 200 mit dem aktualisierten Plan. Sicherung und Bereinigung liefern 204. Danach die Übersicht neu einlesen. Bei 409 den aktuellen Stand laden und die Änderung erneut prüfen. Ungültige Eingaben führen zu 400.

| Aufgabe | PUT unter `/api/v1` | Felder |
| --- | --- | --- |
| Sicherung | `/backups/schedule` | `revision`, `enabled`, `time` für tägliche Ausführung |
| Integritätsprüfung | `/storage/integrity/schedule` | `revision`, `enabled`, `time`, `weekday` für tägliche oder wöchentliche Ausführung |
| Bereinigung | `/storage/retention` | `revision`, `days` und gegebenenfalls `orphanDays`, `confirm` sowie die drei Zeitplanfelder |

Beispiel für eine **aktive, endgültige Bereinigung** mittwochs um 04:12 Uhr mit 90 Tagen im Papierkorb und sieben Tagen Haltefrist für verwaiste Binärobjekte. Vor dem Senden die Beispielrevision ersetzen.

```json
{
  "revision": "25b73148-db90-45ab-8819-fd672bcc06ad",
  "days": 90,
  "orphanDays": 7,
  "frequency": "weekly",
  "time": "04:12",
  "weekday": 3,
  "confirm": "AKTIVIEREN"
}
```

- `days` von 1 bis 3650 aktiviert die Automatik. Mit 0 wird sie ausgeschaltet. `orphanDays` liegt zwischen 1 und 3650. Ohne Angabe bleibt die bisherige Haltefrist erhalten. Bei aktiver Automatik oder einer Änderung der Haltefrist ist die Bestätigung erforderlich.
- `frequency`, `time` und `weekday` zusammen übergeben oder alle weglassen, um den bisherigen Rhythmus beizubehalten. Für `weekly` gilt 1 für Montag bis 7 für Sonntag. Bei `daily` und `hourly` ist der Wochentag 0. Bei stündlicher Ausführung bestimmt `time` keine feste Startminute. Eine Änderung dieses Felds setzt den nächsten Termin auf eine Stunde nach dem Speichern.
- Bei einer Neuinstallation ist die Automatik aus. Ein neu aktivierter stündlicher Plan startet nach einer Stunde. Beim Update von 3.2 bleibt eine aktive Automatik stündlich. Da vorher kein nächster Termin gespeichert wurde, kann der erste Lauf wie bisher etwa 30 Sekunden nach dem Start erfolgen.
- Tages- und Wochenpläne der Bereinigung folgen der Serverzeitzone. Eine übersprungene Uhrzeit bei Sommerzeitbeginn verschiebt sich um die Zeitlücke. Bei doppelten Uhrzeiten zählt die erste. Nach einem Neustart berechnet Jarbor zukünftige Kalendertermine der Bereinigung in der aktuellen Serverzeitzone neu.
- Der Dienst prüft nach rund 30 Sekunden erstmals und anschließend etwa alle 15 Sekunden auf fällige Bereinigungen. Bei einer laufenden Sicherung oder gesperrtem Speicher wartet die Bereinigung. Ab einer Stunde Verspätung überspringt Jarbor den Termin, protokolliert ihn als verpasst und plant den nächsten Lauf.

**Löschwirkung.** Automatische Läufe benötigen keine weitere Bestätigung. Sie entfernen fällige Papierkorbeinträge und bereits zuvor erkannte, ausreichend alte verwaiste Binärobjekte. Aktive Artefakte und referenzierte Binärobjekte bleiben geschützt. Für eine manuelle Bereinigung führt die Wartungsseite über **Bereinigung prüfen** zur Vorschau mit Bestätigung unter **Speicher**. Ein abgelehnter oder veralteter Vorschlag startet keinen Lauf.

## Verlauf auswerten

Jeder Eintrag enthält `id`, `task`, `action`, `scheduled`, `status`, `started`, `finished` und `summary`. `scheduled` unterscheidet geplante von manuellen Vorgängen. Bei einem verpassten Termin bezeichnet `started` den geplanten Zeitpunkt. Während der Ausführung ist `finished` leer. Die Kurztexte enthalten keine Dateipfade oder Archivziele.

| Aufgabe | Aktionen |
| --- | --- |
| Sicherung | `create` erstellen, `verify` prüfen, `restore` eigenständige Kopie vorbereiten |
| Integrität | `check` prüfen |
| Bereinigung | `trash` Papierkorb, `orphans` verwaiste Binärobjekte, `auto` automatischer Lauf |

Statuswerte sind `running`, `success`, `warning` (Prüfung mit Befunden), `failed`, `cancelled` und `missed`. Eine durch Serverstopp unterbrochene, bereits registrierte Bereinigung wird beim Wiederanlauf als fehlgeschlagen markiert. Details zu Prüfungen und Sicherungen bleiben auf den jeweiligen Fachseiten.

Die Übersicht übernimmt bestehende Sicherungsaufträge und bis zu 30 archivierte Integritätsberichte sowie die laufende Prüfung. Die neue Historie für Bereinigungen und verpasste Prüftermine speichert bis zu 100 abgeschlossene Einträge. Frühere Bereinigungen werden nicht rückwirkend rekonstruiert. Die Ansicht ist kein vollständiges Auditarchiv.
