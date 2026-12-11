# Start the local development PostgreSQL instance.
. (Join-Path $PSScriptRoot 'pg-paths.ps1')

if (-not (Test-Path (Join-Path $PgHome 'bin\pg_ctl.exe'))) {
    throw 'PostgreSQL is not prepared yet. Run scripts/pg-bootstrap.ps1 first.'
}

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

Write-Host "PostgreSQL listening on 127.0.0.1:$Port"
