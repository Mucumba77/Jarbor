# Jarbor CLI

Die Startpakete enthalten den Client und die Java-Laufzeit. Du kannst den entpackten Ordner auf einem Client benutzen, ohne dort den Server zu starten. `DEPOT_URL` ist die Serverbasis ohne `/artifactory`. Über das Netzwerk setzt die CLI HTTPS voraus.

## Eine Datei prüfen und laden

Unter **Entwicklerportal → Jarbor CLI** kannst du eine JAR und die Zielplattform wählen. Der erzeugte Downloadbefehl enthält die Prüfsumme der Auswahl. Die folgenden Beispiele setzen ein vorhandenes Konto und das [Beispielprojekt](Maven.md) voraus.

```powershell
$env:DEPOT_URL = 'https://jarbor.example.org'
$env:DEPOT_USERNAME = 'anna'
$env:DEPOT_PASSWORD = (Get-Credential -UserName 'anna' -Message 'Jarbor').GetNetworkCredential().Password
try {
    .\Jarbor-CLI.cmd ping
    .\Jarbor-CLI.cmd repos
    .\Jarbor-CLI.cmd search --group com.example --artifact demo
} finally {
    Remove-Item Env:DEPOT_PASSWORD -ErrorAction SilentlyContinue
}
```

```bash
export DEPOT_URL=http://127.0.0.1:8181
export DEPOT_USERNAME=anna
read -rs -p 'Jarbor-Passwort: ' DEPOT_PASSWORD
echo
export DEPOT_PASSWORD
file=libs-release-local/com/example/demo/1.0.0/demo-1.0.0.jar
./jarbor-cli info "$file"
./jarbor-cli download "$file" "$HOME/demo-1.0.0.jar"
unset DEPOT_PASSWORD
```

Der Zielordner muss existieren. Bereits vorhandene Dateien bleiben erhalten. Mit `--sha256` kannst du zusätzlich einen unabhängig ermittelten Hash angeben. `search` nutzt exakte Filter. Für Fragmente verwende die [Websuche](Suche-und-Herkunft.md).

## Automatisierung

Für technische Zugänge kommt das Geheimnis aus `DEPOT_TOKEN`. Wähle bei gleichzeitig konfiguriertem Benutzernamen ausdrücklich `--token`. Der Befehl `upload DATEI REPO/PFAD` schreibt eine einzelne Datei. Für komplette Module nutze das Maven- oder Gradle-Deployment.

[Zurück zum Handbuch](Home.md)
