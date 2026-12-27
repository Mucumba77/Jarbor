# Jarbor 3.5 · Serverbetrieb

[Betriebsabnahme](Betriebsabnahme.md) · [OpenAPI](OpenAPI-3.5.json) · [Systemkonfiguration](Systemkonfiguration-API.md) · [Firmenanmeldung und geschützte Ziele](Teamfreigabe-API.md) · [Serveransicht](2.6/1440-operations.png) · [HTTPS](HTTPS.png) · [Update](Update.png) · [Betriebsanleitung](../README.md#installation-und-serverbetrieb)

## Serverstand abfragen

`GET /api/v1/operations` erfordert ein Administratorkonto. Eine fehlende oder abgelaufene Anmeldung führt zu HTTP 401, fehlende Administrationsrechte zu HTTP 403. Die Antwort enthält interne Dateipfade. Halte sie aus öffentlichen Protokollen und Tickets heraus. Für die automatisierte Prüfung der Betriebsbereitschaft genügt [der Gesundheitsendpunkt](Monitoring-API.md#betriebsbereitschaft).

Beispiel für einen lokalen Konsolenstart mit Anmeldung im Terminal. curl fragt das Passwort interaktiv ab. Bei einem Netzwerkzugriff die zertifizierte HTTPS-Adresse verwenden.

```sh
curl -fsS --user depot-admin http://127.0.0.1:8181/api/v1/operations
```

| JSON-Felder | Bedeutung |
| --- | --- |
| `time`, `version`, `javaVersion` | Zeitpunkt der Abfrage in UTC und Versionen der laufenden Anwendung und JVM |
| `product`, `serviceName` | Seit 2.6 lautet der Produktname Jarbor. Die feste Dienstkennung ist `Depot` unter Windows und `depot.service` unter Linux. Auf anderen Systemen bleibt sie leer. Sie belegt keine Registrierung. |
| `platform` | `windows`, `linux` oder `other` |
| `mode` | `console`, `windows-service` oder `systemd` gemäß Startumgebung. Die Eigenschaft beschreibt den Startweg. Eine Abfrage beim Betriebssystem findet nicht statt. |
| `bind`, `port`, `https` | IP-Adresse, Port als Zahl und HTTPS-Status des Jarbor-Listeners. Eine Bindung an alle Interfaces ist keine Client-URL. |
| `certificateExpires` | Ablauf des Serverzertifikats in UTC, bei HTTP leer. Der Wert bestätigt weder den aufgerufenen Hostnamen noch die Vertrauenskette im Client. |
| `programPath`, `dataPath` | Absolute Pfade auf dem Server |
| `externalDatabase` | Bei externer PostgreSQL-Datenbank ist der automatische Update-Assistent nicht verfügbar. |
| `ready` | Aktuelle Datenbank- und Speicherprüfung. Aus dem Wert lässt sich die Verfügbarkeit einer externen Maven-Quelle nicht ableiten. |
| `backupAt`, `backupVerified` | Zeitpunkt und gespeicherter Prüfstatus der letzten noch verfügbaren Sicherung. Ohne Sicherung sind die Werte `null` und `false`. Der Abruf startet keine erneute Integritätsprüfung. |

Das Aktualisieren der Ansicht liest den Zustand neu ein. Die API hat keine Schreiboperation für Zertifikate, Einstellungen, Installation oder Neustart. Für ein Update auch bei positivem Sicherungsstatus die [Schritte zur Sicherung und Wiederherstellung](../README.md#update-und-rückkehr-zum-vorherigen-stand) beachten.

## Vom bisherigen Dienst zu Jarbor

Der bestehende Windows-Dienst behält die Kennung `Depot`. Bei der Neuregistrierung lautet der Anzeigename **Jarbor Maven Repository Manager**. Vorhandene Registrierungen und die früher installierte Linux-Unit behalten beim normalen Update ihren Anzeigenamen. Beide starten am selben Programmpfad wie zuvor. Kein neues Dienstkonto anlegen. Die [Updateanleitung](../README.md#update-und-rückkehr-zum-vorherigen-stand) beschreibt Sicherung und Rückfall.

### Windows-Dienst vor und nach einem Neustart prüfen

Das [PowerShell-Skript](../qa/windows-service.ps1) aus dem Quellprojekt liest Dienststatus, Starttyp, Kontonamen, Java-Prozess und lauschenden Port. Für die Standardsituation unter Windows die folgende Prüfung mit ausreichenden Leserechten aus dem Projektordner ausführen.

```powershell
.\qa\windows-service.ps1
```

Den ausgegebenen Wert `BootUTC` separat notieren. Nach dem geplanten Rechnerneustart den Wert als Argument übergeben. Bei abweichendem Port `-Port` verwenden. Für HTTPS zusätzlich `-Https` angeben. Das Zertifikat muss für 127.0.0.1 gelten und auf dem Prüfhost vertrauenswürdig sein. Bei ausschließlicher Bindung an eine andere Adresse den Status am konfigurierten Listener separat prüfen.

```powershell
.\qa\windows-service.ps1 -PreviousBoot "<BootUTC aus der ersten Prüfung>"
```

Die Prüfung ändert weder den Dienst noch seine Startart und löst keinen Neustart aus. Den Versionsstand und einen echten Artefaktabruf anschließend wie unten beschrieben prüfen.

## Abnahme auf einem Zielserver

1. Bei freigegebenen Paketen Signatur und Prüfsumme mit dem vertrauenswürdigen Setup prüfen. Ein getrenntes Testsystem mit freien Ports 8181 und 55438 verwenden. Den Dienst gemäß der Betriebsanleitung als Windows-Dienst oder über systemd installieren.
2. Startart und Dienstkonto im Betriebssystem kontrollieren. Die Weboberfläche zunächst lokal aufrufen. Administrator anlegen, Datenpfad und Version abgleichen und eine kleine Testversion veröffentlichen.
3. Über die Dienststeuerung stoppen. Das PostgreSQL-Protokoll muss einen abgeschlossenen Stopp zeigen. Dienst starten, erneut anmelden und die Prüfsumme des Downloads mit dem Original vergleichen.
4. Eine Sicherung erstellen, verifizieren und als zuständiger Administrator auf Lesbarkeit von Index und ZIP prüfen. Insbesondere unter Windows den Kontowechsel zwischen LocalService und Administration testen. Das Update zunächst in einer separaten Testinstallation mit zugehöriger Datensicherung erproben.
5. Mit dem vorgesehenen Serverzertifikat die HTTPS-Konfiguration prüfen und neu starten. Einen Maven-Build von einem zweiten Rechner im Zielnetz mit leerem Client-Cache ausführen. Zertifikatsprüfung aktiviert lassen.
6. Einen geplanten Neustart des Testsystems mit anschließendem automatischem Dienststart prüfen. Danach den erwarteten Spitzenbetrieb und einen mehrstündigen Lauf mit repräsentativem Datenbestand erproben. Latenzen, Fehlerraten, Plattenplatz und Wiederanlaufzeit dokumentieren.
