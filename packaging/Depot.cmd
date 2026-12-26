@echo off
setlocal
cd /d "%~dp0"
if not defined DEPOT_DATA set "DEPOT_DATA=%LOCALAPPDATA%\Depot\data"
if not defined DEPOT_PG_HOME set "DEPOT_PG_HOME=%~sdp0postgres"
echo Jarbor - Maven Repository Manager
echo Die lokale Adresse erscheint nach dem Start.
echo Beim ersten Start im Browser das Administratorkonto anlegen.
echo Beenden mit Strg+C
"%~dp0runtime\bin\java.exe" -jar "%~dp0depot.jar"
if errorlevel 1 (
  echo Jarbor wurde beendet. Hinweise oben und im Datenverzeichnis pruefen.
  pause
  exit /b 1
)
