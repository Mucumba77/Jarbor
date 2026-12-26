@echo off
setlocal
"%~dp0runtime\bin\java.exe" -jar "%~dp0depot.jar" setup %*
set "RESULT=%ERRORLEVEL%"
if "%~1"=="" pause
exit /b %RESULT%
