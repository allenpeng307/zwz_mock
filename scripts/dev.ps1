# One-shot launcher for local development: database, build, API, web, readiness check.
. (Join-Path $PSScriptRoot 'pg-paths.ps1')

$envFile = Join-Path $ProjectRoot '.env'
if (-not (Test-Path $envFile)) {
    throw "Missing .env. Copy .env.example to .env and adjust the values."
}

$apiPort = 3000
foreach ($line in Get-Content $envFile) {
    if ($line -match '^\s*PORT\s*=\s*(\d+)') { $apiPort = [int]$Matches[1] }
}

$webPort = 5174
$ProgressPreference = 'SilentlyContinue'
$apiDir = Join-Path $ProjectRoot 'apps\api'
$webDir = Join-Path $ProjectRoot 'apps\web'
$apiLog = Join-Path $TmpDir 'api.stdout.log'
$apiErrLog = Join-Path $TmpDir 'api.stderr.log'
$webLog = Join-Path $TmpDir 'web.stdout.log'

function Show-Step {
    param([string]$Text)
    Write-Host "== $Text" -ForegroundColor Cyan
}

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

function Stop-ApiProcess {
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
        Where-Object { $_.CommandLine -match 'dist[\\/]main\.js' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Wait-ForHttp {
    param([string]$Url, [int]$Attempts = 90)
    for ($attempt = 1; $attempt -le $Attempts; $attempt++) {
        try {
            $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 1
            if ($response.StatusCode -eq 200) { return $true }
        }
        catch {
            Start-Sleep -Seconds 1
        }
    }
    return $false
}

Push-Location $ProjectRoot
try {
    if (-not (Test-Path (Join-Path $ProjectRoot 'node_modules'))) {
        Show-Step 'Installing dependencies'
        & pnpm install
        if ($LASTEXITCODE -ne 0) { throw 'pnpm install failed' }
    }

    Show-Step 'Preparing local PostgreSQL'
    & (Join-Path $PSScriptRoot 'pg-bootstrap.ps1')

    # The running API locks Prisma's native engine, so prisma generate needs a clean slate.
    Show-Step 'Stopping previous API and web processes'
    Stop-ApiProcess
    Stop-ProcessOnPort -Port $webPort
    Start-Sleep -Seconds 1

    Show-Step 'Building workspace'
    & pnpm -r build
    if ($LASTEXITCODE -ne 0) { throw 'Build failed' }

    Show-Step 'Starting API'
    Start-Process -FilePath node `
        -ArgumentList 'dist/main.js' `
        -WorkingDirectory $apiDir `
        -RedirectStandardOutput $apiLog `
        -RedirectStandardError $apiErrLog `
        -WindowStyle Hidden

    $healthUrl = "http://127.0.0.1:$apiPort/api/health"
    if (-not (Wait-ForHttp -Url $healthUrl)) {
        Write-Host 'API did not become ready. Last output:' -ForegroundColor Red
        if (Test-Path $apiLog) { Get-Content $apiLog -Tail 30 }
        if (Test-Path $apiErrLog) { Get-Content $apiErrLog -Tail 30 }
        throw "API failed to start on port $apiPort"
    }

    Show-Step 'Starting web'
    Start-Process -FilePath 'cmd.exe' `
        -ArgumentList '/c', "pnpm exec vite --port $webPort --strictPort > `"$webLog`" 2>&1" `
        -WorkingDirectory $webDir `
        -WindowStyle Hidden

    $webUrl = "http://127.0.0.1:$webPort/admin"
    if (-not (Wait-ForHttp -Url $webUrl)) {
        Write-Host 'Web did not become ready. Last output:' -ForegroundColor Red
        if (Test-Path $webLog) { Get-Content $webLog -Tail 30 }
        throw "Web failed to start on port $webPort"
    }

    Write-Host ''
    Write-Host 'Ready.' -ForegroundColor Green
    Write-Host "  Admin    $webUrl"
    Write-Host "  Health   $healthUrl"
    Write-Host '  Accounts admin / teacher / stu01 / stu02, password demo1234'
    Write-Host "  API log  $(Join-Path $apiDir 'logs')"
    Write-Host "  Logs     $TmpDir"
    Write-Host ''
    Write-Host 'Stop with: pnpm dev:stop'
    Start-Process $webUrl
}
finally {
    Pop-Location
}
