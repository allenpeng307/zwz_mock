# 以管理员身份运行：建立生产副本并完成构建、数据库迁移与初始数据导入。
param(
    [switch]$InitialData
)
$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$ProdRoot = Join-Path $ProjectRoot 'app-prod'
$SecretsFile = Join-Path $ProjectRoot '.scratch\secrets.env'
$GitExe = 'C:\Program Files\Git\cmd\git.exe'
$ProdEnv = Join-Path $ProdRoot '.env'
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Assert-Admin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw '请在管理员 PowerShell 窗口中运行本脚本。'
    }
}

function Read-Secrets {
    $map = @{}
    foreach ($line in Get-Content $SecretsFile) {
        if ($line -match '^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$') {
            $map[$Matches[1]] = $Matches[2].Trim()
        }
    }
    return $map
}

function Invoke-Checked {
    param([string]$Exe, [string[]]$Arguments, [string]$What)
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$What 失败，退出码 $LASTEXITCODE" }
}

Assert-Admin
foreach ($path in $GitExe, $SecretsFile) {
    if (-not (Test-Path $path)) { throw "缺少文件：$path" }
}
& $GitExe -C $ProjectRoot rev-parse --verify production | Out-Null
if ($LASTEXITCODE -ne 0) { throw '开发副本里没有 production 分支，请先完成初始提交与分支创建。' }

if (-not (Test-Path (Join-Path $ProdRoot '.git'))) {
    if (Test-Path $ProdRoot) { throw "$ProdRoot 已存在但不是 git 仓库，请确认后手动清理。" }
    Write-Host "克隆生产副本：$ProdRoot"
    Invoke-Checked -Exe $GitExe -Arguments @('clone', '-b', 'production', $ProjectRoot, $ProdRoot) -What '克隆生产副本'
}
else {
    Write-Host '更新生产副本到 production 最新提交。'
    Invoke-Checked -Exe $GitExe -Arguments @('-C', $ProdRoot, 'fetch', '--all', '--tags') -What '拉取提交'
    Invoke-Checked -Exe $GitExe -Arguments @('-C', $ProdRoot, 'checkout', 'production') -What '切换 production 分支'
    Invoke-Checked -Exe $GitExe -Arguments @('-C', $ProdRoot, 'pull', '--ff-only') -What '同步 production 分支'
}

$secrets = Read-Secrets
$dbPassword = $secrets['SATMOCK_DB_PASSWORD']
$jwtSecret = $secrets['JWT_SECRET']
$envContent = @(
    'NODE_ENV=production'
    'PORT=3001'
    "DATABASE_URL=postgresql://satmock:$dbPassword@127.0.0.1:5432/satmock?schema=public&connection_limit=10"
    "JWT_SECRET=$jwtSecret"
    'JWT_ACCESS_TTL_SECONDS=1800'
    'LOG_DIR=logs'
    'LOG_LEVEL=info'
    'QUESTION_IMAGE_DIR=data/uploads/question-images'
) -join "`r`n"
[IO.File]::WriteAllText($ProdEnv, $envContent + "`r`n", $Utf8NoBom)
New-Item -ItemType Directory -Force -Path (Join-Path $ProdRoot 'data\uploads\question-images') | Out-Null

$pnpmCmd = (Get-Command pnpm.cmd -ErrorAction SilentlyContinue).Source
if (-not $pnpmCmd) { throw '找不到 pnpm.cmd，请先执行 npm install -g pnpm' }

Push-Location $ProdRoot
try {
    Write-Host '安装生产依赖。'
    Invoke-Checked -Exe $pnpmCmd -Arguments @('install', '--frozen-lockfile') -What 'pnpm install'

    Write-Host '构建工作区。'
    Invoke-Checked -Exe $pnpmCmd -Arguments @('-r', 'build') -What 'pnpm -r build'

    Write-Host '执行数据库迁移。'
    Invoke-Checked -Exe $pnpmCmd -Arguments @('--filter', '@satmock/db', 'exec', 'dotenv', '-e', '../../.env', '--', 'prisma', 'migrate', 'deploy') -What '数据库迁移'

    if ($InitialData) {
        $countSql = Join-Path $ProjectRoot '.scratch\count-users.sql'
        [IO.File]::WriteAllText($countSql, 'SELECT count(*) FROM "User";' + "`r`n", $Utf8NoBom)
        $env:PGPASSWORD = $dbPassword
        try {
            $userCount = [string](& 'C:\Program Files\PostgreSQL\17\bin\psql.exe' -U satmock -h 127.0.0.1 -p 5432 -d satmock -t -A -f $countSql)
        }
        finally {
            Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
        }
        if ($userCount.Trim() -eq '0') {
            Write-Host '写入演示账号与演示卷。'
            Invoke-Checked -Exe $pnpmCmd -Arguments @('--filter', '@satmock/db', 'db:seed') -What '初始数据'

            Write-Host '导入题库。'
            Invoke-Checked -Exe $pnpmCmd -Arguments @('import:legacy', 'data/legacy/questions-4075-11.jsonl', '--label', 'Digital SAT Prep Test 1 / Module 1 (Routing)', '--commit') -What '导入 Module 1'
            Invoke-Checked -Exe $pnpmCmd -Arguments @('import:legacy', 'data/legacy/questions.jsonl', '--label', 'Digital SAT Prep Test 1 / Module 3 (Harder)', '--commit') -What '导入 Module 3'
        }
        else {
            Write-Host "数据库已有 $($userCount.Trim()) 个账号，跳过初始数据。"
        }
    }
}
finally {
    Pop-Location
}

$distEntry = Join-Path $ProdRoot 'apps\api\dist\main.js'
if (-not (Test-Path $distEntry)) { throw "构建后缺少 $distEntry" }

Write-Host ''
Write-Host '生产副本就绪。' -ForegroundColor Green
Write-Host "  目录        $ProdRoot"
Write-Host "  入口        $distEntry"
Write-Host "  环境变量    $ProdEnv"
Write-Host '  下一步      运行 scripts\setup\02-register-services.ps1'
