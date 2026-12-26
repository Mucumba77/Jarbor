#Requires -RunAsAdministrator
[CmdletBinding()]
param([Parameter(Mandatory=$true)][ValidateSet('Install','Remove')][string]$Action)
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:ProgramFiles 'Depot'
$exe = Join-Path $root 'DepotService.exe'
$servicePath = '"' + $exe + '"'
if ($PSScriptRoot -ne $root -or ((Get-Item -LiteralPath $root).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Install Jarbor in Program Files\Depot first.'
}
$existing = Get-CimInstance -ClassName Win32_Service -Filter "Name='Depot'"
if ($Action -eq 'Remove') {
    if (!$existing -or $existing.PathName -ne $servicePath) { throw 'Service absent or installed at another path.' }
    Stop-Service -Name Depot -ErrorAction Stop
    $result = Invoke-CimMethod -InputObject $existing -MethodName Delete
    if ($result.ReturnValue -ne 0) { throw "Service removal failed ($($result.ReturnValue))." }
    Write-Output 'Service removed. Program and data retained.'
    return
}
if ($existing) { throw 'Service already registered. Use Setup.cmd update.' }
& (Join-Path $root 'Setup.cmd') verify
if ($LASTEXITCODE -ne 0) { throw 'Package verification failed.' }
$base = Join-Path $env:ProgramData 'Depot'
if (Test-Path -LiteralPath $base) { throw 'Existing ProgramData\Depot directory. Inspect before installation.' }
# Provision only a fresh directory. Never change ACLs on existing user data.
$directory = New-Item -Path $base -ItemType Directory -ErrorAction Stop
$acl = Get-Acl -LiteralPath $directory.FullName
$acl.SetAccessRuleProtection($true,$false)
foreach ($sid in @('S-1-5-32-544','S-1-5-18','S-1-5-19')) {
    $identity = [Security.Principal.SecurityIdentifier]::new($sid)
    $rights = if ($sid -eq 'S-1-5-19') { 'Modify' } else { 'FullControl' }
    $rule = [Security.AccessControl.FileSystemAccessRule]::new($identity,$rights,'ContainerInherit, ObjectInherit','None','Allow')
    $acl.AddAccessRule($rule)
}
Set-Acl -LiteralPath $directory.FullName -AclObject $acl
New-Item -Path (Join-Path $base 'data') -ItemType Directory -ErrorAction Stop | Out-Null
$result = Invoke-CimMethod -ClassName Win32_Service -MethodName Create -Arguments @{
    Name='Depot'; DisplayName='Jarbor Maven Repository Manager'; PathName=$servicePath
    StartMode='Automatic'; ServiceType=[byte]16; ErrorControl=[byte]1
    DesktopInteract=$false; StartName='NT AUTHORITY\LocalService'
}
if ($result.ReturnValue -ne 0) { throw "Service registration failed ($($result.ReturnValue))." }
Start-Service -Name Depot
Get-Service -Name Depot
