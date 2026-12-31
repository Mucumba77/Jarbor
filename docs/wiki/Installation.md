# Jarbor lokal einrichten

Die x64-Pakete enthalten die deutsche Weboberfläche, Java 21 und PostgreSQL 17.12. Maven oder Gradle brauchst du erst für einen eigenen Projektbuild. Lade dein Archiv und `SHA256SUMS.txt` aus dem [Release](https://github.com/Mucumba77/Jarbor/releases/tag/v4.0.1). Die Archive sind unsigniert. Prüfe die Herkunft vor der Ausführung und vergleiche die vollständige Prüfsumme über einen vertrauenswürdigen Bezug. Bei einer Abweichung brich ab.

## Windows x64

Öffne PowerShell im Downloadordner. Bei fehlenden PostgreSQL-Laufzeitbibliotheken überprüfe die Microsoft Visual C++ x64-Laufzeit.

```powershell
Get-FileHash .\Jarbor-4.0.1-windows-x64.zip -Algorithm SHA256
```

Nach erfolgreichem Vergleich in einen neuen, nur für dich beschreibbaren Ordner entpacken.

```powershell
Expand-Archive .\Jarbor-4.0.1-windows-x64.zip -DestinationPath .\Test
Set-Location .\Test\Jarbor
.\Setup.cmd verify
```

Wenn die Prüfung erfolgreich ist, starte `.\Jarbor.cmd`. Lass das Fenster geöffnet. Standarddatenpfad ist `%LOCALAPPDATA%\Depot\data`.

## Linux x86-64 mit glibc

Arbeite als normaler Benutzer in einem leeren Arbeitsordner. Vergleiche zuerst die Ausgabe von `sha256sum Jarbor-4.0.1-linux-x64.tar.gz` mit der Linux-Zeile. Entpacke anschließend das Archiv.

```sh
tar -xzf Jarbor-4.0.1-linux-x64.tar.gz
cd jarbor
./setup verify && ./jarbor
```

Die Daten liegen unter `$XDG_DATA_HOME/depot/data` oder standardmäßig `~/.local/share/depot/data`.

## Erstes Konto und Funktionsprobe

1. Stelle sicher, dass während der Ersteinrichtung nur du lokalen Zugriff hast. Öffne [Jarbor](http://127.0.0.1:8181/) auf dem Server. Bei einem entfernten Linux-System kannst du `ssh -L 18181:127.0.0.1:8181 user@server` verwenden und im lokalen Browser Port 18181 öffnen.
2. Vergib Benutzername und Passwort, wiederhole das Passwort und wähle **Administratorkonto anlegen**.
3. Öffne **Repositories**. Bei einer leeren Installation siehst du die vier [Standard-Repositories](Repositories.md).
4. Beende Jarbor mit Strg+C. Warte auf den vollständigen Stopp, starte erneut und melde dich mit deinem Konto an. Erscheint wieder die Ersteinrichtung, kontrolliere zuerst Benutzer und Datenpfad.

Für einen dauerhaften Dienst folge dem [Serverbetrieb](Serverbetrieb.md).

[Zurück zum Handbuch](Home.md)
