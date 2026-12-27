# Jarbor 3.1 · Systemkonfiguration

## Einrichten

Nach der ersten lokalen Kontoanlage startet **Jarbor einrichten**. Über **Betrieb → Einstellungen → Einrichtung starten** kannst du den Assistenten erneut aufrufen. Vorhandene Installationen behalten ihre bisherigen Einstellungen. Nur Administratoren dürfen die Konfiguration sehen. Änderungen erfordern eine lokale Administratorsitzung im Browser.

1. **Netzwerk** legt Bindeadresse, Port, erlaubte Maven-Quellen, interne Maven-Gruppen, Webhook-Ziele, interne Zieladressen und HTTP-Proxys fest. Trage Listen zeilenweise ein. Für HTTPS-Ziele nur Host und gegebenenfalls Port verwenden. Proxys benötigen `http://host:port` ohne Zugangsdaten. Die Zuordnung zu einer Quelle bleibt am Repository. Ein internes Ziel braucht zusätzlich die Freigabe als interne Adresse. Das Entfernen interner Maven-Gruppen kann Anfragen an externe Quellen ermöglichen.
2. **Zertifikate** zeigt öffentliche Vertrauensprofile für ausgehende Verbindungen mit Ablauf und SHA-256. Importiere jeweils ein gültiges öffentliches X.509-Zertifikat in einer PEM-Datei bis 32 KiB. Vergleiche den Fingerabdruck mit einer vertrauenswürdigen Quelle. Maximal 16 verwaltete Profile. Externe PEM-Dateien unter `certificates` bleiben schreibgeschützt. Bei einem Bündel betreffen Fingerabdruck und Datum das zuerst ablaufende Zertifikat. Für einen Austausch ein neues Profil mit anderem Namen anlegen, neu starten, Verbindungen umstellen und dann das alte Profil entfernen.
3. **Firmenanmeldung** verbindet Jarbor mit einem OIDC-Anbieter. Zuerst lokale Gruppen und Rechte einrichten. Trage Issuer, öffentliche Jarbor-Adresse, Client-ID und Geheimnis ein. Die öffentliche Adresse darf leer bleiben, wenn die automatisch verwendete Serveradresse stimmt. Ordne die externen Gruppen zu. Die Rücksprungadresse muss beim Anbieter eingetragen sein. Details stehen in der [Anleitung zur Firmenanmeldung](Teamfreigabe-API.md).
4. **Freigaben** schützt ausgewählte lokale Release-Ziele. Lege die Gültigkeit der Prüfberichte in Tagen und ausgeschlossene Lizenzkennungen fest. Die Veröffentlichung in ein geschütztes Ziel erfolgt über Builds. Beim Entfernen des Schutzes gelten ab dem Neustart wieder die üblichen Schreibrechte.

## Prüfen, speichern und zurücknehmen

**Prüfen** validiert die Eingaben lokal und zeigt die Unterschiede. Es werden keine Anmeldedaten an Testziele gesendet. Die Prüfung umfasst Syntax, vorhandene Gruppen, lokale Ziele, verwendete Profile und weitere Abhängigkeiten. Sie belegt keine Erreichbarkeit, freien Ports oder erfolgreiche Firmenanmeldung.

Nach dem Speichern ist der neue Stand vorgemerkt. Der laufende Dienst verwendet die bisherige Konfiguration weiter. Vor dem Neustart Zugangsweg, Firewall, Portbelegung, Zertifikate und lokalen Administrationszugang prüfen. Zwischen Speichern und Neustart keine neuen Verbindungen mit zu entfernenden Profilen anlegen. Den Dienst über den Betriebsweg des Servers neu starten. Anschließend den aktiven Stand im Browser kontrollieren und betroffene Verbindungen testen.

Im **Verlauf** stehen bis zu 25 Stände einschließlich des Ausgangsstands, solange er noch enthalten ist. Eine Rücknahme erzeugt nach der Vorschau einen neuen Eintrag. Der Ausgangsstand verwendet die jeweils aktuellen externen Vorgaben und Standardwerte. Gesperrte Werte werden nicht überschrieben. Eine vor dem Neustart vollständig zurückgenommene Änderung erfordert keinen Neustart.

## Vorrang und Schutz

- Variablen der Dienstumgebung haben Vorrang. Danach folgen die im Browser gesetzten Werte in `settings.json`, dann für Bindeadresse und Port die Datei `server.properties` und schließlich die Standardwerte. Ein per Umgebung gesetzter Wert ist im Browser gesperrt. Wird eine Variable später entfernt, kann ein darunter gespeicherter Wert wieder gelten.
- `DEPOT_OIDC_SECRET` aus der Dienstumgebung bindet auch Issuer, Client-ID, Zertifikatsprofil und Ursprung an externe Vorgaben bzw. Standardwerte. Beim Umstellen auf diese Betriebsart alle benötigten Anbieterparameter gemeinsam setzen. Beim Wechsel von Anbieter, Client-ID oder Profil muss ein passendes Geheimnis neu hinterlegt werden. Eine deaktivierte, im Browser verwaltete Firmenanmeldung löscht das Geheimnis im neuen Stand. Ältere Revisionen können es weiterhin verschlüsselt enthalten.
- Für HTTPS am Jarbor-Server bleiben `tls/server.p12`, `tls/password.txt` und `tls=true` bzw. `DEPOT_TLS=true` in der Serverumgebung. HTTP ist nur auf Loopback zulässig. Keine privaten Schlüssel in die Oberfläche laden. Datenverzeichnis, Datenbank, Dienstkonto und Sicherungspfad werden weiterhin auf dem Server eingerichtet.
- Die Datei `settings.json` im Datenverzeichnis enthält nur die lokalen Änderungen mit Verlauf und verwalteten Zertifikaten. OIDC-Geheimnisse sind mit dem Instanzschlüssel in `connections.key` verschlüsselt. Beides vor unbefugtem Zugriff schützen. Das Datenarchiv enthält den Verbindungsschlüssel und die aktiven Zertifikatsprofile. **Den Verlauf in settings.json separat sichern.** Bei einer Wiederherstellung vor dem Start den passenden Schlüssel, die Konfiguration, Server-TLS und die Dienstumgebung wieder bereitstellen. Die im Archiv enthaltenen PEM-Dateien sind im wiederhergestellten Verzeichnis externe Profile. Gleichnamige Dateien müssen mit den verwalteten Profilen übereinstimmen.
- Falls eine fehlerhafte Konfiguration den Start verhindert, den Dienst gestoppt lassen. Die betroffene Datei sichern und den letzten bekannten gültigen Stand samt passendem Schlüssel wiederherstellen. Mit `Setup.cmd check <Datenordner>` bzw. `./setup check <Datenordner>` unter den gleichen Umgebungswerten wie beim Dienst prüfen. Die Offlineprüfung kann keine Datenbankreferenzen oder tatsächliche Verbindungen testen. Das ersatzlose Entfernen der Datei könnte den Freigabeschutz deaktivieren.

## HTTP-Schnittstelle

| Aufruf | Ergebnis |
| --- | --- |
| GET `/api/v1/settings` | `active` und `saved`, `pending`, aktuelle `revision`, gesperrte Schlüssel, Profilmetadaten, Gruppen, mögliche Freigabeziele und Historie. Kein Geheimnis und kein PEM-Inhalt. |
| POST `/api/v1/settings/preview` | Überprüft den Entwurf und liefert `changes`, `warnings`, `pending` und ein höchstens zehn Minuten gültiges, sitzungsgebundenes Einmalticket. Ohne Änderung ist das Ticket leer. |
| POST `/api/v1/settings/apply` | Übernimmt mit `{"ticket":"…"}` die geprüften Werte nach erneuter Validierung und gibt die aktualisierte Ansicht zurück. |

POST erfordert das Jarbor-Sitzungscookie, den eigenen Ursprung, `X-Depot-UI: 1` und JSON ohne Authorization-Header. Der Client übermittelt nur geänderte Felder als Zeichenketten. Listen sind in der API kommagetrennt. Ein Beispiel für eine erste Vorschau ist

```json
{
  "revision":"initial",
  "changes":{"DEPOT_SCAN_DAYS":"14","DEPOT_DENIED_LICENSES":"GPL-3.0-only"}
}
```

Optional sind `secret`, `addCertificates` als Objekt mit Profilname und PEM sowie `removeCertificates` als Liste erlaubt. Das Geheimnis niemals in `changes` eintragen. Zur Rücknahme statt der Änderungen `{"revision":"<aktuelle Revision>","restore":"<frühere Revision>"}` senden. Bei HTTP 409 den aktuellen Stand laden und eine neue Vorschau erstellen. HTTP 400 weist auf ungültige Daten oder externe Vorgaben hin. HTTP 403 bedeutet fehlende Berechtigung oder fehlende lokale Browsersitzung.
