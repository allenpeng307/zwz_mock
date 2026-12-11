# 每日备份：数据库自定义格式转储、题目图片目录、过期文件清理。由计划任务以 SYSTEM 身份调用。
$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$SecretsFile = Join-Path $ProjectRoot '.scratch\secrets.env'
$BackupDir = Join-Path $ProjectRoot 'backup'
$PgDump = 'C:\Program Files\PostgreSQL\17\bin\pg_dump.exe'
$ProdUploads = Join-Path $ProjectRoot 'app-prod\data\uploads'
$RetentionDays = 14
$Stamp = Get-Date -Format 'yyyyMMdd'

if (-not (Test-Path $SecretsFile)) { throw "缺少密钥文件：$SecretsFile" }
if (-not (Test-Path $PgDump)) { throw "缺少 pg_dump：$PgDump" }

$dbPassword = $null
foreach ($line in Get-Content $SecretsFile) {
    if ($line -match '^\s*SATMOCK_DB_PASSWORD\s*=\s*(.+)$') {
        $dbPassword = $Matches[1].Trim()
    }
}
if (-not $dbPassword) { throw "$SecretsFile 缺少 SATMOCK_DB_PASSWORD" }

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$env:PGPASSWORD = $dbPassword
try {
    $dumpPath = Join-Path $BackupDir "satmock-$Stamp.dump"
    & $PgDump -h 127.0.0.1 -p 5432 -U satmock -Fc -f $dumpPath satmock
    if ($LASTEXITCODE -ne 0) { throw 'pg_dump 失败' }
}
finally {
    Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
}

if (Test-Path $ProdUploads) {
    $uploadsTarget = Join-Path $BackupDir "uploads-$Stamp"
    if (Test-Path $uploadsTarget) { Remove-Item -Recurse -Force $uploadsTarget }
    Copy-Item -Recurse -Force $ProdUploads $uploadsTarget
}

$cutoff = (Get-Date).AddDays(-$RetentionDays)
Get-ChildItem $BackupDir -Filter 'satmock-*.dump' | Where-Object { $_.LastWriteTime -lt $cutoff } | Remove-Item -Force
Get-ChildItem $BackupDir -Directory | Where-Object { $_.Name -like 'uploads-*' -and $_.LastWriteTime -lt $cutoff } | Remove-Item -Recurse -Force

Write-Host "备份完成：$dumpPath"
