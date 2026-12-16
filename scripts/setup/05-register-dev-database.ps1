# 以管理员身份运行：把开发用便携 PostgreSQL 注册成 Windows 服务，随开机启动，不再依赖某个终端会话。
$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$PgBin = Join-Path $ProjectRoot '.tmp\pgsql\bin'
$PgData = Join-Path $ProjectRoot '.tmp\pgdata'
$NssmExe = Join-Path $ProjectRoot 'tools\nssm\win64\nssm.exe'
$LogDir = Join-Path $ProjectRoot 'logs'
$ServiceName = 'SATMockDevDB'
$Port = 5433

function Assert-Admin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw '请在管理员 PowerShell 窗口中运行本脚本。'
    }
}

Assert-Admin
foreach ($path in (Join-Path $PgBin 'postgres.exe'), (Join-Path $PgData 'PG_VERSION'), $NssmExe) {
    if (-not (Test-Path $path)) {
        throw "缺少文件：$path。请先在普通窗口执行 pnpm.cmd pg:bootstrap。"
    }
}
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

$existing = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($existing) {
    Stop-Service -Name $ServiceName -Force -ErrorAction SilentlyContinue
    & $NssmExe stop $ServiceName | Out-Null
    Start-Sleep -Seconds 2
    & $NssmExe remove $ServiceName confirm | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "移除旧服务 $ServiceName 失败" }
}

# PostgreSQL 拒绝在管理员身份的账户下运行，服务账户用 NetworkService，并给数据目录访问权限
$tmpRoot = Split-Path -Parent $PgData
& icacls.exe $tmpRoot /grant '*S-1-5-20:(OI)(CI)M' /T | Out-Null
if ($LASTEXITCODE -ne 0) { throw "授予 NETWORK SERVICE 访问 $tmpRoot 失败" }

$pgCtl = Join-Path $PgBin 'pg_ctl.exe'
if (Test-Path (Join-Path $PgData 'postmaster.pid')) {
    & $pgCtl -D $PgData stop -m fast | Out-Null
    Start-Sleep -Seconds 2
}

& $NssmExe install $ServiceName (Join-Path $PgBin 'postgres.exe') | Out-Null
if ($LASTEXITCODE -ne 0) { throw "nssm install $ServiceName 失败" }

& $NssmExe set $ServiceName AppDirectory $PgBin | Out-Null
& $NssmExe set $ServiceName AppParameters "-D `"$PgData`" -p $Port" | Out-Null
& $NssmExe set $ServiceName AppStdout (Join-Path $LogDir 'devdb-out.log') | Out-Null
& $NssmExe set $ServiceName AppStderr (Join-Path $LogDir 'devdb-err.log') | Out-Null
& $NssmExe set $ServiceName AppRotateFiles 1 | Out-Null
& $NssmExe set $ServiceName AppRotateBytes 10485760 | Out-Null
& $NssmExe set $ServiceName Start SERVICE_AUTO_START | Out-Null
& $NssmExe set $ServiceName ObjectName 'NT AUTHORITY\NetworkService' | Out-Null
if ($LASTEXITCODE -ne 0) { throw "设置服务账户失败" }
& $NssmExe set $ServiceName AppExit Default Restart | Out-Null
& $NssmExe set $ServiceName AppRestartDelay 5000 | Out-Null
& $NssmExe start $ServiceName | Out-Null
if ($LASTEXITCODE -ne 0) {
    $err = Get-Content (Join-Path $LogDir 'devdb-err.log') -Tail 5 -ErrorAction SilentlyContinue
    throw "启动服务 $ServiceName 失败：$($err -join ' ')`n请确认服务账户为 NetworkService 且 .tmp 目录可写。"
}

$ready = $false
for ($attempt = 1; $attempt -le 30; $attempt++) {
    & (Join-Path $PgBin 'pg_isready.exe') -h 127.0.0.1 -p $Port | Out-Null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 1
}
if (-not $ready) { throw "服务已注册但 $Port 端口未就绪，请查看 logs\devdb-err.log" }

Write-Host ''
Write-Host '开发数据库服务已注册。' -ForegroundColor Green
Write-Host "  服务名    $ServiceName"
Write-Host "  状态      $((Get-Service $ServiceName).Status) / 自动启动"
Write-Host "  监听      127.0.0.1:$Port"
Write-Host "  数据目录  $PgData"
