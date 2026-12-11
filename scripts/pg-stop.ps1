# Stop the local development PostgreSQL instance.
. (Join-Path $PSScriptRoot 'pg-paths.ps1')

if (-not (Test-Path (Join-Path $PgHome 'bin\pg_ctl.exe'))) {
    throw 'PostgreSQL is not prepared yet.'
}

& (Join-Path $PgHome 'bin\pg_ctl.exe') -D $DataDir stop -m fast
Write-Host 'PostgreSQL stopped'
