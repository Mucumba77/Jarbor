$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    npm.cmd --prefix web ci --no-fund --no-audit
    if ($LASTEXITCODE -ne 0) { throw 'npm ci fehlgeschlagen' }
    mvn.cmd -ntp clean verify
    if ($LASTEXITCODE -ne 0) { throw 'Maven-Build fehlgeschlagen' }
} finally {
    Pop-Location
}
