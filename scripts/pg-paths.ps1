# Shared paths for the local development PostgreSQL instance.
# initdb on Windows launches "postgres --single" through a command line encoded with the
# system ANSI code page, so a project path containing non-ASCII characters makes the backend
# reject its own arguments as invalid UTF8 (PostgreSQL BUG #16926). When the project path is
# not pure ASCII we expose .tmp through an ASCII junction and reach every binary that way.
$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$TmpDir = Join-Path $ProjectRoot '.tmp'
$AsciiAlias = 'C:\satmock-dev'

New-Item -ItemType Directory -Force -Path $TmpDir | Out-Null

if ($ProjectRoot -match '[^\x20-\x7E]') {
    if (-not (Test-Path $AsciiAlias)) {
        New-Item -ItemType Junction -Path $AsciiAlias -Target $TmpDir | Out-Null
    }
    $PgRoot = $AsciiAlias
} else {
    $PgRoot = $TmpDir
}

$PgHome = Join-Path $PgRoot 'pgsql'
$DataDir = Join-Path $PgRoot 'pgdata'
$PgLog = Join-Path $PgRoot 'pg.log'
$Port = 5433
