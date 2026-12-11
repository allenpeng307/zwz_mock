# Milestone M0 acceptance: database content, health check, login, auth guard.
. (Join-Path $PSScriptRoot 'pg-paths.ps1')

$ProgressPreference = 'SilentlyContinue'
$failures = New-Object System.Collections.Generic.List[string]

function Assert-Equal {
    param([string]$Label, $Expected, $Actual)
    if ([string]$Expected -ne [string]$Actual) {
        $failures.Add("$Label expected [$Expected] but got [$Actual]")
        Write-Host "FAIL $Label -> $Actual" -ForegroundColor Red
    }
    else {
        Write-Host "PASS $Label -> $Actual"
    }
}

$ScratchDir = Join-Path $ProjectRoot '.scratch'
New-Item -ItemType Directory -Force -Path $ScratchDir | Out-Null
$queryFile = Join-Path $ScratchDir 'accept-m0.sql'
@'
select
  (select count(*) from "User") as users,
  (select count(*) from "Question") as questions,
  (select count(*) from "Question" where status = 'FLAGGED') as flagged,
  (select count(*) from "Exam") as exams,
  (select count(*) from "Exam" where code is not null) as coded_exams,
  (select count(*) from "ExamRoster") as roster,
  (select count(*) from "ExamModuleQuestion") as module_questions;
'@ | Set-Content -Path $queryFile -Encoding ASCII

$psql = Join-Path $PgHome 'bin\psql.exe'
$row = (& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $queryFile) -split '\|'
if ($row.Count -ne 7) { throw 'Database totals query returned an unexpected shape' }

Write-Host 'Database content' -ForegroundColor Cyan
Assert-Equal 'users' 4 $row[0]
Assert-Equal 'questions' 57 $row[1]
Assert-Equal 'flagged questions' 0 $row[2]
Assert-Equal 'exams' 1 $row[3]
Assert-Equal 'exams with short code' 1 $row[4]
Assert-Equal 'roster entries' 2 $row[5]
Assert-Equal 'module questions' 57 $row[6]

Write-Host ''
Write-Host 'HTTP endpoints' -ForegroundColor Cyan
& (Join-Path $PSScriptRoot 'api-smoke.ps1')

Write-Host ''
if ($failures.Count -gt 0) {
    throw "M0 acceptance failed: $($failures.Count) database check(s) did not pass"
}

Write-Host 'M0 acceptance passed' -ForegroundColor Green
