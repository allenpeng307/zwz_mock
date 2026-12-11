# Stop the API process, the web dev server and the local development PostgreSQL instance.
. (Join-Path $PSScriptRoot 'pg-paths.ps1')

function Stop-ProcessOnPort {
    param([int]$Port)
    $connections = netstat -ano | Select-String ":$Port\s+.*LISTENING"
    foreach ($connection in $connections) {
        $parts = ($connection.ToString().Trim() -split '\s+')
        $ownerId = $parts[-1]
        if ($ownerId -match '^\d+$') {
            Stop-Process -Id ([int]$ownerId) -Force -ErrorAction SilentlyContinue
        }
    }
}

$apiStopped = $false
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.CommandLine -match 'dist[\\/]main\.js' } |
    ForEach-Object {
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        $apiStopped = $true
    }

if ($apiStopped) {
    Write-Host 'API stopped'
}
else {
    Write-Host 'API was not running'
}

$webRunning = netstat -ano | Select-String ':5174\s+.*LISTENING'
if ($webRunning) {
    Stop-ProcessOnPort -Port 5174
    Write-Host 'Web stopped'
}
else {
    Write-Host 'Web was not running'
}

if (Test-Path (Join-Path $PgHome 'bin\pg_ctl.exe')) {
    & (Join-Path $PgHome 'bin\pg_ctl.exe') -D $DataDir status | Out-Null
    if ($LASTEXITCODE -eq 0) {
        & (Join-Path $PgHome 'bin\pg_ctl.exe') -D $DataDir stop -m fast | Out-Null
        Write-Host 'PostgreSQL stopped'
    }
    else {
        Write-Host 'PostgreSQL was not running'
    }
}
