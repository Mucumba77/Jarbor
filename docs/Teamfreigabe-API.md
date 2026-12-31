# Jarbor 3.0 · Firmenanmeldung und geschützte Releases

Beide Funktionen sind unabhängig und ab Werk deaktiviert. Richte das erste lokale Administratorkonto am Server ein und behalte einen getesteten lokalen Zugang. Ab 3.1 lassen sich die meisten Werte unter **Betrieb → Einstellungen** ändern. [Vorrang und Neustart](Systemkonfiguration-API.md) beachten. Alle unten genannten Variablen gelten für den Serverprozess. Änderungen erfordern einen Neustart.

## Mit dem Firmenkonto anmelden

1. Unter **Gruppen** die lokale Gruppe anlegen und unter **Berechtigungen** die erlaubten Repositories und Pfade festlegen. Mitgliedschaften aus der Firmenanmeldung werden nicht in die lokale Mitgliederliste kopiert.
2. Beim Identitätsanbieter einen vertraulichen Webclient mit der exakten Rücksprungadresse `https://jarbor.example.org/api/v1/auth/oidc/callback` registrieren. Die Platzhalter durch die eigenen Adressen ersetzen.
3. In Jarbor das vom Anbieter ausgestellte Client-Geheimnis eintragen oder bei vollständig externer Konfiguration als `DEPOT_OIDC_SECRET` geschützt über die Dienstumgebung bereitstellen. Keine Geheimnisse in Startskripte, Screenshots oder den Quellcode aufnehmen. Die übrigen Beispielwerte sind

```text
DEPOT_OIDC_ORIGIN=https://jarbor.example.org
DEPOT_OIDC_ISSUER=https://login.example.org/realms/firma
DEPOT_OIDC_CLIENT_ID=jarbor
DEPOT_OIDC_GROUPS={"engineering":"dev-team","testers":"qa-team"}
```

4. Die Anmeldeseite unter exakt diesem Ursprung öffnen und **Mit Firmenkonto anmelden** wählen. Das funktioniert nach der Ersteinrichtung. Der lokale Login mit Benutzername und Passwort bleibt verfügbar.
5. Mit einem Testkonto Lese- und Schreibrechte an erlaubten und gesperrten Pfaden prüfen. Anschließend die lokale Berechtigung entziehen und mit derselben Sitzung erneut zugreifen.

### Anforderungen und Grenzen

- Ein Anbieter. Issuer ohne abschließenden Schrägstrich, Discovery unter `/.well-known/openid-configuration` relativ zum Issuer. Alle Endpunkte müssen HTTPS und dieselbe Host-/Port-Angabe wie der Issuer verwenden, ohne feste Query, Fragment oder Zugangsdaten. Die Serveranfragen folgen keinen Weiterleitungen. Bei internen Adressen ist zusätzlich der genaue Eintrag in `DEPOT_PRIVATE_HOSTS` nötig. Für eine interne CA kann `DEPOT_OIDC_CERTIFICATE` auf eine PEM-Datei im Ordner `certificates` des Datenverzeichnisses verweisen.
- Der Ursprung enthält Schema, Host und ggf. Port, keinen Pfad. Standard ist der konfigurierte Serverursprung. HTTPS muss am Jarbor-Server aktiv sein. Die Ausnahme für HTTP gilt nur lokal auf Loopback. Externe TLS-Terminierung vor einem HTTP-Server wird hier nicht unterstützt.
- `GET /api/v1/auth/status` meldet die Verfügbarkeit mit `oidc`. Der Browser beginnt mit `GET /api/v1/auth/oidc/start`. Authorization Code mit PKCE S256, State, Nonce, fünf Minuten gültiger Browserbindung, Scopes `openid groups`, Client-Authentisierung `client_secret_basic`. Der Callback ist ein GET. Ein Fehler führt zur Anmeldeseite zurück. Provider-Codes und Tokens gehören nicht in Zugriffsprotokolle.
- **Bei der Umstellung auf Jarbor 4.0** den Token-Endpunkt des Anbieters prüfen. Der [Spring-Security-Client](QS-Spring-Security-4.0.md) erwartet eine erfolgreiche JSON-Antwort mit den Feldern `id_token`, `access_token` und einem gültigen `token_type` wie `Bearer`. Eine Antwort mit alleinstehendem ID-Token führt zur Fehlerseite der Anmeldung. Jarbor speichert das Access-Token weder in der Datenbank noch in der Browsersitzung. [OpenID Connect Core, Abschnitt 3.1.3.3](https://openid.net/specs/openid-connect-core-1_0.html#TokenResponse)
- ID-Token mit RS256, eindeutigem `kid` und öffentlichem RSA-Schlüssel ab 2048 Bit im JWKS. Exakter Issuer, einzige Audience gleich Client-ID, ggf. gleiches `azp`, gültige Zeitangaben und Nonce. Das ID-Token muss die zu berücksichtigenden Gruppen als `groups`-Array von Zeichenketten enthalten. Maximal 1.000 Gruppen, bei Überschreitung oder nicht textuellen Einträgen gilt die Liste als leer. Keine UserInfo-Abfrage. Das Token muss kürzer als 65.536 Zeichen sein, das Subject 1 bis 255 druckbare ASCII-Zeichen lang. Zeiten sind ganzzahlige Unix-Sekunden. Die Ausgabezeit darf höchstens 300 Sekunden zurück oder 30 Sekunden voraus liegen. Technische Grundlagen sind [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html#IDTokenValidation) und [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html).
- Die Zuordnung verknüpft 1 bis 100 exakte externe Namen mit vorhandenen lokalen Gruppen. Nur passende Gruppen erteilen Rechte. Kein automatisches Administratorkonto. Die Identität basiert auf Issuer und Subject. Namens- oder E-Mail-Gleichheit verknüpft keine lokalen Konten. Maven und CI verwenden weiter ihre eigenen Zugangsdaten.
- Eine aktive Sitzung pro Firmenidentität, höchstens 15 Minuten und längstens bis zum Tokenablauf. Lokale Regeln werden bei jeder Anfrage ausgewertet. Das Löschen einer betroffenen Gruppe beendet die Sitzung auch bei späterer Neuanlage. Eine neue gültige Anmeldung ersetzt die alte Sitzung, auch wenn keine passende Gruppe mehr vorliegt. Änderungen nur beim Anbieter wirken bei erneuter Anmeldung oder Ablauf. Kein Push-Widerruf, kein Single Logout beim Anbieter. Jarbor speichert keine Anbieter-Tokens in der Datenbank oder im Backup.

## Eine Datei ohne Neubau freigeben

Beispiel für ein getrenntes lokales Ziel mit der Richtlinie **Releases** und ein separates, ungeschütztes Quell-Repository für die CI

```text
DEPOT_RELEASE_REPOS=team-releases
DEPOT_SCAN_DAYS=30
DEPOT_DENIED_LICENSES=GPL-3.0-only
```

Die Liste der geschützten Repository-Schlüssel und die Liste ausgeschlossener Lizenzen sind kommagetrennt. Die Gültigkeit beträgt 1 bis 365 Tage ab Scan, standardmäßig 30 Tage. Prüfe nach dem Start, ob der gewünschte Zielname im Build als geschützt erscheint. Ein Tippfehler im Namen schützt kein anderes Repository.

1. JAR, POM und weitere Ausgaben im Quell-Repository ablegen. Einen Build mit den Ausgaben und ihren SHA-256-Werten registrieren. Nur als Ausgabe erfasste Dateien werden freigegeben. Eingehende Abhängigkeiten werden weder kopiert noch automatisch untersucht.
2. Die exakten Dateien von einem vertrauenswürdigen externen Scanner prüfen lassen. Jarbor importiert Berichte, führt selbst keinen Scan aus und verifiziert keine Scanner-Signatur. Nur Administratoren dürfen Berichte einspielen oder manuell sperren. Wer Berichte importiert, muss Herkunft und Vollständigkeit sicherstellen.
3. Unter **Builds** die Prüfung aufklappen. Für jede Ausgabe **Scannerbericht importieren** wählen, JSON einfügen oder als UTF-8 laden und die Vorschau bestätigen. Die folgenden Werte für Prüfsumme, Zeitpunkt und Befund sind illustrative Beispieldaten.

```json
{
  "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "scanner": "Beispielscanner",
  "scannedAt": "2026-12-27T10:00:00Z",
  "licenses": ["Apache-2.0"],
  "vulnerabilities": [{"id":"DEMO-1","severity":"medium"}]
}
```

4. Das geschützte Ziel wählen und die Vorschau prüfen. Bei Bestätigung prüft der Server Zugriffsrechte, Dateistand und alle Prüfstände erneut. Ein abweichender Bericht macht die Vorschau ungültig. Die Freigabe kopiert die unveränderten Ausgaben gemeinsam. Zielkonflikte verhindern die Freigabe.
5. **Freigabe sperren** verlangt eine Begründung. Dieselbe Prüfsumme bleibt auch nach einem neuen Bericht für geschützte Ziele gesperrt. Die Sperre aufzuheben ersetzt keine bestandene Prüfung. Vorhandene Downloads und ungeschützte Ziele bleiben verfügbar. Bei einem notwendigen Rückruf bereits publizierte Dateien gesondert behandeln.

Direkter Upload, Prüfsummen-Deploy, Kopieren, Verschieben und Wiederherstellen ins geschützte Ziel sind gesperrt. Die Schreibberechtigung am Ziel ist für eine Freigabe weiterhin notwendig. Es gibt keine zusätzliche Vier-Augen-Freigabe.

### HTTP-Schnittstelle

Alle Pfade beginnen mit `/api/v1/builds/{id}`. Die ID ist die UUID des Builds. JSON-Anfragen an die Prüfendpunkte sind auf 2 MiB begrenzt. Bei Browser-Sitzungen gelten die üblichen Origin- und `X-Depot-UI: 1`-Prüfungen.

| Methode und Pfad | Bedeutung |
| --- | --- |
| GET `/checks` | Bei Leserecht auf den Build aktuelle Regeln, sichtbare Ziele und pro Ausgabe SHA-256, Revision, Bericht, Sperrgrund und Bewertung abrufen. |
| POST `/checks` | Bericht als Administrator einspielen. Der JSON-Body enthält `sha256`, `revision` und unter `report` die vier Berichtsfelder aus dem Importbeispiel ohne SHA-256. |
| POST `/decision` | Als Administrator mit `sha256`, `revision` und `blockReason` sperren oder mit leerer Zeichenkette entsperren. Maximal 240 Zeichen. Nur sachliche, für Build-Leser geeignete Gründe eintragen. |
| POST `/preview` | Mit `{"targetRepo":"team-releases"}` die Vorschau erstellen. |
| POST `/promote` | Den gleichen Zielnamen und die `revision` aus der Vorschau senden. Diese Revision unterscheidet sich von der Berichtsrevision. |

Die anfängliche Prüfstandrevision lautet `missing`, danach wird sie vom Server vergeben. Änderungen antworten mit dem aktuellen Prüfergebnis. HTTP 409 bedeutet unter anderem, dass die Revision überholt ist, ein älterer Scan eingereicht wurde oder die Freigaberegel nicht erfüllt ist. Den Stand neu laden und prüfen. HTTP 400 weist auf ungültige Daten hin, 403 auf fehlende Rechte oder einen gesperrten Schreibweg.

- `missing` bezeichnet einen fehlenden Bericht. Ab der Gültigkeitsgrenze gilt `expired`. Zeitangaben im ISO-Format mit Zeitzone, maximal 60 Sekunden in der Zukunft.
- `blocked` gilt bei manueller Sperre, Befunden mit `high`, `critical` oder `unknown`, leerer Lizenzliste, `NONE`, `UNKNOWN`, `NOASSERTION` oder ausgeschlossener Lizenz. Lizenzvergleiche ignorieren Groß- und Kleinschreibung. Bis zu 100 eindeutige Einzelkennungen, keine SPDX-Ausdrücke oder Katalogvalidierung. Bis zu 1.000 eindeutige Befund-IDs. `low` und `medium` sind zulässig.
- Bei `passed` sind die Prüfregeln erfüllt. Der aktuelle Stand gilt für dieselben Bytes über alle Builds und Repository-Grenzen hinweg. Die Prüfung ersetzt weder den Abgleich mit der tatsächlichen Datei noch die Berechtigungsprüfung.
- Jarbor speichert Prüfstände fortlaufend und ordnet jeder geschützten Freigabe den Build, die Zielinstanz, die Dateiprüfsumme, die konkrete Prüfrevision, den Akteur, Zeitpunkt und Regelstand zu. Die API zeigt den aktuellen Stand. Die Historie liegt in der Datenbank und in Sicherungen ab Format 6.

**Nach einer Rücksicherung** vor dem ersten Zugriff die geschützten Zielnamen, Sperrliste, Gültigkeit und OIDC-Umgebung separat wieder einrichten. Alte Sicherungsformate enthalten keine Prüfhistorie. Für diese Dateien ist vor einer geschützten Freigabe ein Bericht erforderlich.
