# Individuelle Rechte in Depot 0.6.0

Alle hier beschriebenen Verwaltungsaufrufe liegen unter `/api/v1` und erfordern einen Administrator. Der Browser verwendet die Anmeldung mit Benutzername und Passwort, eine Sitzung und für Änderungen den Header `X-Depot-UI: 1`. Für direkte API-Aufrufe ist HTTP Basic mit einem Administratorkonto möglich. Die Beispiele enthalten keine Zugangsdaten.

## Beispiel für eine Teamfreigabe

Ausgangspunkt ist das Konto `anna.kern` mit der Rolle `scoped`. Die Gruppe `entwicklung` soll neue Dateien unter `com/firma/portal` veröffentlichen dürfen.

1. Mit `POST /groups` eine Gruppe erstellen. Der Name ist unveränderlich. Er hat 3 bis 40 Zeichen und beginnt mit einem Buchstaben oder einer Ziffer. Danach sind auch Punkte, Bindestriche und Unterstriche zulässig. Mitglieder sind die exakten Benutzernamen bestehender Konten.

```json
{
  "name": "entwicklung",
  "description": "Portal und Schnittstellen",
  "members": ["anna.kern"]
}
```

2. Mit `POST /permissions` den Zugriff auf das lokale Snapshot-Repository vergeben. Die Antwort enthält die ID für den späteren Widerruf.

```json
{
  "subjectType": "group",
  "subject": "entwicklung",
  "repo": "libs-snapshot-local",
  "prefix": "com/firma/portal",
  "level": "deploy"
}
```

3. Mit `POST /permissions/check` die Wirkung prüfen.

```json
{
  "username": "anna.kern",
  "repo": "libs-snapshot-local",
  "path": "com/firma/portal/api/1.2-SNAPSHOT/api-1.2-SNAPSHOT.jar"
}
```

Bei aktivem Standard-Repository und ohne weitere Freigaben sind `read` und `deploy` wahr. `overwrite`, `remove` und `manage` sind falsch. `reasons` nennt die Gruppenregel und den Grund für die fehlende Ersetzungsberechtigung. `sources` enthält die zugelassenen physischen Ziele. Die Auskunft prüft Berechtigungen und die Versionsregel, ohne die externe Quelle zu kontaktieren. Sie ist keine Zusage, dass eine bestimmte Datei verfügbar ist.

4. Für den Abruf über `maven-public` eine zweite Regel mit `repo` gleich `maven-public` und `level` gleich `read` erstellen. Die Freigabe auf der tatsächlichen Quelle ist weiterhin erforderlich. Für Builds mit externen Plugins und Abhängigkeiten siehe die [Beispielkonfiguration in der README](../README.md).

## Endpunkte

| Methode und Pfad | Verhalten |
| --- | --- |
| GET /users | Liste von username und role |
| POST /users | username, password und role. Für ein individuelles Konto ausdrücklich scoped senden. Antwort 201. |
| PUT /users/{username} | role und previousRole. Antwort 204. Veraltete oder eigene Rollenänderung führt zu 409. |
| DELETE /users/{username} | Entfernt Konto, Mitgliedschaften, direkte Regeln und gebundene Tokens. Antwort 204. |
| GET /groups | Gruppen mit name, description, members und revision |
| POST /groups | Erstellt eine Gruppe und liefert das Objekt mit Revision, Status 201. Bis 240 Zeichen Beschreibung und 500 Mitglieder. |
| PUT /groups/{name} | Gesamtes Gruppenobjekt einschließlich unveränderter name und aktueller revision. Die Mitgliederliste ersetzt den alten Stand. Antwort 200 mit neuer Revision. |
| DELETE /groups/{name}?revision=N | Löscht die Gruppe einschließlich ihrer Freigaben. Antwort 204. Bei konkurrierenden Änderungen 409. |
| GET /permissions | Direkte und gruppenbezogene Regeln mit UUID |
| POST /permissions | Erstellt eine Regel. Antwort 201 mit ID. Pro Empfängertyp, Empfänger, Repository und Präfix sind eine Lese- oder Schreibregel und eine separate remove-Regel zulässig. Duplikate ergeben 409. |
| DELETE /permissions/{id} | Widerruft die einzelne Regel. Antwort 204. |
| POST /permissions/check | Prüft username, repo und path. Antwort mit read, deploy, overwrite, remove, manage, reasons und sources. |
| POST /tokens | Zusätzlich zu name, role, days, repo und prefix kann owner ein individuelles Konto benennen. Antwort 201 mit id und einmaligem token. |
| GET /tokens | owner ist der zugehörige Benutzername oder bei unabhängigen Zugängen der leere String. |
| DELETE /tokens/{id} | Widerruft einen technischen Zugang. Antwort 204. |

## Regeln für Clients

- Eine Regel adressiert `subjectType` gleich `user` oder `group`. Für Benutzer sind direkte Freigaben nur bei `role` gleich `scoped` möglich. Gruppenmitgliedschaften globaler Konten werden erst bei Wechsel zu dieser Rolle wirksam. Mehrere Freigaben ergänzen sich.
- `prefix` muss angegeben sein. Der leere String gilt für das ganze Repository. Ein relatives Verzeichnis mit maximal 1500 Zeichen gilt nur für die darunterliegenden Pfade. Kein führender oder abschließender Schrägstrich, keine Wildcards und keine relativen Segmente wie `..`.
- `read` erlaubt Lesen. `deploy` erlaubt zusätzlich neue Veröffentlichungen und Maven-Metadaten. `overwrite` umfasst außerdem das Ersetzen von Snapshot-Dateien. Die beiden höheren Stufen sind auf lokale Ziele begrenzt. Releases bleiben unveränderlich.
- `remove` erlaubt Lesen, Löschen und Wiederherstellen im lokalen Repository. Es gewährt keine Veröffentlichung. Es ergänzt die anderen Stufen unabhängig und wird durch keine davon automatisch erteilt. Für das Verschieben braucht das Konto zusätzlich Schreibrecht am Ziel. Administratoren haben alle diese Rechte. Technische Tokens dürfen auch bei Kontobindung keine Löschrechte ausüben.
- Der Zugriff auf die [Speicherverwaltung](Speicher-API.md) einschließlich endgültiger Löschung ist Administratoren vorbehalten. Die Freigabe `remove` erteilt keine dieser Befugnisse.
- Ein Rollenwechsel beendet bestehende Sitzungen und entfernt direkte Regeln und gebundene Tokens. Mitgliederzuordnungen bleiben bestehen. Neu angelegte Identitäten übernehmen keine Rechte gelöschter Identitäten gleichen Namens.
- Bei gebundenen Tokens begrenzt das Konto alle Zugriffe. Ein Token mit `role` gleich `read` darf nie veröffentlichen. Bei `deploy` schränken `repo` und `prefix` die Schreibrechte weiter ein. Für unabhängige Tokens mit leerem oder fehlendem `owner` bleibt globales Lesen möglich.
- Die Übersicht liefert unter `writable` die grundsätzlich beschreibbaren lokalen Ziele und unter `removable` die grundsätzlich zum Löschen freigegebenen lokalen Ziele. Für den konkreten Upload gelten zusätzlich Pfad, Versionsregel und Repository-Filter. Nicht freigegebene Abrufe ergeben 404, nicht erlaubte Uploads 403. Die Prüfung umfasst auch HEAD, Prüfsummen, Suchergebnisse, Dateiinformationen und virtuelle Metadaten.
- Die administrative Ereignisliste protokolliert Rollen-, Gruppen- und Regeländerungen. Bei automatisch entfernten Berechtigungen ist der auslösende Vorgang sichtbar. Es gibt keine vollständige historische Rekonstruktion jeder Gruppenmitgliedschaft.

[Artefakt-API](Artefakt-API.md) · [Gruppen](Gruppen.png) · [Berechtigungen](Berechtigungen.png) · [Zugriff prüfen](Zugriff.png)
