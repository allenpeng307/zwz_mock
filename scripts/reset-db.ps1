# Rebuild the development database: schema migration, demo accounts, question bank and demo exam.
. (Join-Path $PSScriptRoot 'pg-paths.ps1')

Push-Location $ProjectRoot
try {
    & pnpm --filter '@satmock/db' db:reset
    if ($LASTEXITCODE -ne 0) { throw 'Database reset failed' }

    & pnpm --filter '@satmock/db' db:seed
    if ($LASTEXITCODE -ne 0) { throw 'Seeding failed' }

    # 两个模块属于同一份真题卷（考号 4075），分别导入以保留各自的真题 module
    & pnpm import:legacy 'data/legacy/questions-4075-11.jsonl' --label 'Digital SAT Prep Test 1 / Module 1 (Routing)' --commit
    if ($LASTEXITCODE -ne 0) { throw 'Question import failed' }

    & pnpm import:legacy 'data/legacy/questions.jsonl' --label 'Digital SAT Prep Test 1 / Module 3 (Harder)' --commit
    if ($LASTEXITCODE -ne 0) { throw 'Question import failed' }

    # Quoted identifiers cannot survive PowerShell's native argument passing, so the query goes through a file.
    $ScratchDir = Join-Path $ProjectRoot '.scratch'
    New-Item -ItemType Directory -Force -Path $ScratchDir | Out-Null
    $totalsFile = Join-Path $ScratchDir 'db-totals.sql'
    @'
select
  (select count(*) from "User") || ' users / ' ||
  (select count(*) from "Question") || ' questions / ' ||
  (select count(*) from "Exam") || ' exams / ' ||
  (select count(*) from "ExamRoster") || ' roster entries';
'@ | Set-Content -Path $totalsFile -Encoding ASCII

    $psql = Join-Path $PgHome 'bin\psql.exe'
    $counts = & $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $totalsFile
    if ($LASTEXITCODE -ne 0) { throw 'Database totals query failed' }
    Write-Host "Database totals: $counts"
}
finally {
    Pop-Location
}
