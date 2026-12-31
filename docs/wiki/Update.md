# Update von 3.9.0 oder 4.0.0 auf 4.0.1

## Gilt dieser Weg für meine Installation?

Der integrierte Updatepfad setzt den veröffentlichten Stand 3.9.0 oder 4.0.0 mit integriertem PostgreSQL 17 voraus. Ältere Installationen zuerst mit dem damaligen Setup auf 3.9.0 bringen, starten, prüfen und erneut sichern. Bei externer Datenbank muss die Datenübernahme separat geplant werden. Frühere Entwicklungsbuilds mit abweichender Startklasse sind keine unterstützte Quelle.

## Ablauf

1. Notiere die realen Pfade aus **Serverbetrieb**. Schließe offene Einstellungsänderungen ab. Prüfe freien Speicher und plane Zeit für die Datenbankprüfung und die erste Migration ein.
2. Erstelle und verifiziere die [Sicherung](Sicherung-und-Wartung.md). Plane den Rückweg vor dem Update. Stoppe Jarbor und die Datenbank vollständig und sichere Programm sowie Datenordner einschließlich versteckter Dateien.
3. Entpacke das neue, geprüfte 4.0.1-Paket separat. Verwende das neue Setup. Die GitHub-Archive enthalten SHA-256-Prüfsummen und keine externe Freigabesignatur. Wenn dein Betrieb signierte Pakete voraussetzt, kläre die Freigabe zuerst.
4. Führe nur den für dein System passenden Befehl aus. Diese Beispiele beziehen sich auf die Standard-Dienstpfade.

```powershell
.\Setup.cmd update "$env:ProgramFiles\Depot" "$env:ProgramData\Depot\data"
```

```sh
sudo ./setup update /opt/depot /var/lib/depot
```

5. Bei einer Ablehnung prüfe die Meldung, den Altstand und die jüngste Sicherung. Überschreibe keine Bestandsdateien von Hand. Nach Erfolg kann `sudo /opt/depot/service refresh` die unveränderte Standard-Unit aktualisieren.
6. Starte den Dienst und lade die Oberfläche neu. Prüfe [Ready](Monitoring.md), angezeigte Version, Anmeldung, einen bekannten Download mit SHA-256 und eine eingeschränkte Benutzerrolle.

## Rückkehr

Stoppe Dienst und Datenbank. Bewahre den problematischen Stand getrennt auf. Stelle die vorherige Programmversion **gemeinsam mit ihrem passenden gesicherten Datenstand** wieder her. Starte die bisherige Version erst mit dem dazugehörigen Schema. Vergleiche Testdownload und Zugriffsrechte mit deiner Dokumentation vor dem Update.

[Zurück zum Handbuch](Home.md)
