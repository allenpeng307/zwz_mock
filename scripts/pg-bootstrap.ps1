# Prepare a local PostgreSQL instance for development.
# Binaries and data live under .tmp (gitignored). No Windows service, no port 5432 usage.
. (Join-Path $PSScriptRoot 'pg-paths.ps1')

$ZipPath = Join-Path $TmpDir 'postgresql-binaries.zip'
$ArchiveUrl = 'https://get.enterprisedb.com/postgresql/postgresql-17.6-1-windows-x64-binaries.zip'

$PgExtracted = (Test-Path (Join-Path $PgHome 'bin\initdb.exe')) -and (Test-Path (Join-Path $PgHome 'share\postgres.bki'))
if (-not $PgExtracted) {
    $ZipComplete = (Test-Path $ZipPath) -and ((Get-Item $ZipPath).Length -gt 300MB)
    if (-not $ZipComplete) {
        Write-Host 'Downloading PostgreSQL binaries (about 315 MB) ...'
        Invoke-WebRequest -Uri $ArchiveUrl -OutFile $ZipPath -UseBasicParsing
    }
    Write-Host 'Extracting ...'
    Expand-Archive -Path $ZipPath -DestinationPath $TmpDir -Force
}

if (-not (Test-Path (Join-Path $DataDir 'PG_VERSION'))) {
    Write-Host 'Initializing data directory ...'
    & (Join-Path $PgHome 'bin\initdb.exe') -D $DataDir -U postgres -A trust -E UTF8 --locale=C | Out-Null
}

& (Join-Path $PgHome 'bin\pg_isready.exe') -h 127.0.0.1 -p $Port | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Starting instance on port $Port ..."
    # A pipeline or redirection here would be inherited by the postmaster and PowerShell would
    # wait on it for as long as the server runs, so the server is started detached and probed.
    $pgCtl = Join-Path $PgHome 'bin\pg_ctl.exe'
    $pgCtlArgs = "-D `"$DataDir`" -l `"$PgLog`" -o `"-p $Port`" start"
    Start-Process -FilePath $pgCtl -ArgumentList $pgCtlArgs -WindowStyle Hidden

    $started = $false
    for ($attempt = 1; $attempt -le 30; $attempt++) {
        & (Join-Path $PgHome 'bin\pg_isready.exe') -h 127.0.0.1 -p $Port | Out-Null
        if ($LASTEXITCODE -eq 0) {
            $started = $true
            break
        }
        Start-Sleep -Seconds 1
    }
    if (-not $started) {
        throw "PostgreSQL did not start on port $Port. See $PgLog"
    }
}

$psql = Join-Path $PgHome 'bin\psql.exe'

$RoleExists = & $psql -h 127.0.0.1 -p $Port -U postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname='satmock'"
if ("$RoleExists".Trim() -ne '1') {
    Write-Host 'Creating role satmock ...'
    & $psql -h 127.0.0.1 -p $Port -U postgres -c "CREATE ROLE satmock LOGIN PASSWORD 'satmock' CREATEDB" | Out-Null
}

$DbExists = & $psql -h 127.0.0.1 -p $Port -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='satmock'"
if ("$DbExists".Trim() -ne '1') {
    Write-Host 'Creating database satmock ...'
    & $psql -h 127.0.0.1 -p $Port -U postgres -c "CREATE DATABASE satmock OWNER satmock ENCODING 'UTF8'" | Out-Null
}

# 服务端与客户端都以 UTC 读写时间，避免 timestamp without time zone 列按本地时区转换
& $psql -h 127.0.0.1 -p $Port -U postgres -c "ALTER DATABASE satmock SET timezone TO 'UTC'" | Out-Null

Write-Host "PostgreSQL ready at 127.0.0.1:$Port (database satmock, user satmock)"
