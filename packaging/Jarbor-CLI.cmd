@echo off
setlocal DisableDelayedExpansion
"%~dp0runtime\bin\java.exe" -jar "%~dp0depot.jar" cli %*
exit /b %errorlevel%
