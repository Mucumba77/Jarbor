# Jarbor als Dienst betreiben

Die Dienstinstallation legt einen eigenen Datenbestand an. Wenn du bereits Daten hast, kläre die Übernahme vorab. Beende eine laufende Konsole und prüfe das entpackte [Startpaket](Installation.md). Nutze für vorhandene Dienste den [Updateweg](Update.md).

## Windows

Voraussetzungen sind Windows x64, .NET Framework 4.8 und eine Umgebung, die das Dienstskript zulässt. Verwende eine administrative PowerShell im entpackten Paket. Bei deaktivierten Windows-Kurznamen sollte der PostgreSQL-Programmpfad nur ASCII-Zeichen enthalten.

```powershell
.\Setup.cmd install "$env:ProgramFiles\Depot"
Set-Location -LiteralPath "$env:ProgramFiles\Depot"
.\DepotService.ps1 -Action Install
Get-Service Depot
```

Prüfe den Erfolg jedes Schritts. Der Dienst läuft als LocalService. Der Datenordner ist `%ProgramData%\Depot\data`. Bei Startfehlern helfen `service.log` und `postgres.log`. Prüfe am Zielsystem den Dienststart auch nach einem Rechnerneustart.

## Linux

Für eine neue Standardinstallation mit systemd müssen Benutzer und Gruppe `depot` noch frei sein. Führe die Schritte aus dem entpackten Ordner aus und gehe nur bei Erfolg weiter.

```sh
sudo ./setup install /opt/depot
cd /opt/depot
sudo ./service install
systemctl status depot.service
sudo journalctl -u depot.service -n 50
```

Die Standard-Unit verwendet `/var/lib/depot` als Datenordner. Öffne lokal die Oberfläche und richte das erste Administratorkonto ein. Vergleiche unter **Serverbetrieb** Startart, Programmordner und Datenpfad mit deiner Planung.

## HTTPS vor der Teamfreigabe

Lege im Datenordner `tls/server.p12` mit einem privaten Schlüssel und der Zertifikatskette ab. Das Zertifikat muss zum verwendeten Namen passen. Hinterlege das gemeinsame Kennwort einzeilig in `tls/password.txt`. Beschränke den Zugriff auf Dienstkonto und notwendige Administratoren. Die Datei `server.properties` liegt direkt im Datenordner. Ein lokales Beispiel für TLS lautet wie folgt.

```properties
bind=127.0.0.1
port=8443
tls=true
```

Prüfe mit `.\Setup.cmd check "$env:ProgramData\Depot\data"` oder `sudo -u depot ./setup check /var/lib/depot`. Starte nach erfolgreicher Prüfung neu und teste mit dem zum Zertifikat passenden Namen. Eine Loopback-Bindung bleibt lokal. Plane die Netzfreigabe mit DNS, Zertifikatsvertrauen und den vorgesehenen Clientnetzen. Prüfe danach [Bereitschaft und Anmeldung](Monitoring.md).

[Zurück zum Handbuch](Home.md)
