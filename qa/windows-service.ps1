# Run on the Windows target before and after a planned reboot. Read-only.
[CmdletBinding()]
param(
    [ValidateRange(1,65535)][int]$Port=8181,
    [switch]$Https,
    [string]$PreviousBoot
)
$ErrorActionPreference='Stop'
$service = Get-CimInstance -ClassName Win32_Service -Filter "Name='Depot'"
if (!$service) { throw 'Der Windows-Dienst Depot ist nicht registriert.' }
if ($service.State -ne 'Running' -or $service.StartMode -ne 'Auto' -or !$service.ProcessId) {
    throw 'Dienst muss mit Starttyp Automatisch laufen.'
}
if ($service.StartName -notin @('NT AUTHORITY\LocalService','NT AUTHORITY\LOCAL SERVICE')) {
    throw 'Das erwartete Dienstkonto LocalService ist nicht konfiguriert.'
}
$root = Join-Path $env:ProgramFiles 'Depot'
$exe = Join-Path $root 'DepotService.exe'
if ($service.PathName -ne ('"' + $exe + '"')) { throw 'Unerwarteter Dienstpfad.' }
$boot = (Get-CimInstance -ClassName Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().ToString('o')
if ($PreviousBoot) {
    $previous = [DateTimeOffset]::ParseExact($PreviousBoot,'o',[Globalization.CultureInfo]::InvariantCulture)
    if ([DateTimeOffset]::Parse($boot) -le $previous) { throw 'Kein neuer Systemstart festgestellt.' }
}
$java = Join-Path $root 'runtime\bin\java.exe'
$child = @(Get-CimInstance -ClassName Win32_Process -Filter "ParentProcessId=$($service.ProcessId)" |
    Where-Object { $_.ExecutablePath -eq $java })
if ($child.Count -ne 1) { throw 'Java-Prozess des Dienstes nicht eindeutig lesbar. Zugriffsrechte der Pruefung kontrollieren.' }
$listener = @(Get-NetTCPConnection -LocalPort $Port -State Listen |
    Where-Object { $_.OwningProcess -eq $child[0].ProcessId -and $_.LocalAddress -in @('0.0.0.0','::','127.0.0.1') })
if (!$listener.Count) { throw 'Dienst lauscht nicht auf dem erwarteten lokalen Port.' }
$scheme = if ($Https) { 'https' } else { 'http' }
$uri = "$scheme"+'://127.0.0.1:'+$Port+'/api/v1/health/ready'
$ready = Invoke-RestMethod -Uri $uri -Method Get -MaximumRedirection 0 -TimeoutSec 20
if ($ready.status -ne 'up') { throw 'Dienst ist nicht bereit.' }
[pscustomobject]@{
    BootUTC=$boot
    CheckedUTC=[DateTime]::UtcNow.ToString('o')
    Service=$service.Name
    StartMode=$service.StartMode
    Account=$service.StartName
    Port=$Port
    Status=$ready.status
}
