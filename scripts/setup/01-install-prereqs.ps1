# 以管理员身份运行：安装 Git、PostgreSQL 17、NSSM、Nginx，创建生产数据库，调整 Windows 服务器设置。
$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$ScratchDir = Join-Path $ProjectRoot '.scratch'
$DownloadDir = Join-Path $ProjectRoot 'tools\downloads'
$NssmDir = Join-Path $ProjectRoot 'tools\nssm'
$NginxDir = Join-Path $ProjectRoot 'tools\nginx'
$SecretsFile = Join-Path $ScratchDir 'secrets.env'
$PgPrefix = 'C:\Program Files\PostgreSQL\17'
$PgBin = Join-Path $PgPrefix 'bin'
$PgService = 'postgresql-x64-17'
$GitExe = 'C:\Program Files\Git\cmd\git.exe'
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Assert-Admin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw '请在管理员 PowerShell 窗口中运行本脚本。'
    }
}

function New-AlphaSecret {
    param([int]$Length)
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    $bytes = New-Object byte[] ($Length * 4)
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $builder = New-Object System.Text.StringBuilder
    foreach ($byte in $bytes) {
        if ($builder.Length -ge $Length) { break }
        [void]$builder.Append($alphabet[$byte % $alphabet.Length])
    }
    return $builder.ToString()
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

function Invoke-Installer {
    param([string]$Exe, [string]$ArgumentLine, [string]$What)
    Write-Host "正在安装 $What ..."
    $process = Start-Process -FilePath $Exe -ArgumentList $ArgumentLine -Wait -PassThru
    if ($process.ExitCode -ne 0) {
        throw "$What 安装失败，退出码 $($process.ExitCode)"
    }
}

function Get-RemoteFile {
    param([string]$Url, [string]$Destination)
    if ((Test-Path $Destination) -and ((Get-Item $Destination).Length -gt 1MB)) {
        return
    }
    Write-Host "正在下载 $(Split-Path -Leaf $Destination) ..."
    Invoke-WebRequest -Uri $Url -OutFile $Destination -UseBasicParsing
}

function Invoke-Psql {
    param([string]$Database, [string]$SqlFile, [switch]$TupleOnly)
    $psql = Join-Path $PgBin 'psql.exe'
    if ($TupleOnly) {
        $output = & $psql -U postgres -h 127.0.0.1 -p 5432 -d $Database -t -A -f $SqlFile
    }
    else {
        $output = & $psql -U postgres -h 127.0.0.1 -p 5432 -d $Database -f $SqlFile
    }
    if ($LASTEXITCODE -ne 0) {
        throw "psql 执行失败：$SqlFile"
    }
    return $output
}

Assert-Admin
New-Item -ItemType Directory -Force -Path $ScratchDir, $DownloadDir, $NssmDir, $NginxDir, (Join-Path $ProjectRoot 'logs'), (Join-Path $ProjectRoot 'backup') | Out-Null

if (-not (Test-Path $SecretsFile)) {
    $jwtBytes = New-Object byte[] 48
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($jwtBytes)
    $content = @(
        "POSTGRES_SUPERUSER_PASSWORD=$(New-AlphaSecret -Length 24)"
        "SATMOCK_DB_PASSWORD=$(New-AlphaSecret -Length 24)"
        "JWT_SECRET=$([Convert]::ToBase64String($jwtBytes))"
    ) -join "`r`n"
    [IO.File]::WriteAllText($SecretsFile, $content + "`r`n", $Utf8NoBom)
    Write-Host "已生成数据库与令牌密钥：$SecretsFile"
}
$secrets = Read-Secrets
foreach ($key in 'POSTGRES_SUPERUSER_PASSWORD', 'SATMOCK_DB_PASSWORD', 'JWT_SECRET') {
    if (-not $secrets.ContainsKey($key)) {
        throw "$SecretsFile 缺少 $key"
    }
}

if (-not (Test-Path $GitExe)) {
    $gitInstaller = Join-Path $DownloadDir 'Git-2.56.1.2-64-bit.exe'
    Get-RemoteFile -Url 'https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/Git-2.56.1.2-64-bit.exe' -Destination $gitInstaller
    Invoke-Installer -Exe $gitInstaller -ArgumentLine '/VERYSILENT /NORESTART /SP- /NOCANCEL /CLOSEAPPLICATIONS /RESTARTAPPLICATIONS /o:PathOption=Cmd' -What 'Git'
}
if (-not (Test-Path $GitExe)) { throw 'Git 安装后仍未找到 C:\Program Files\Git\cmd\git.exe' }
Write-Host "Git $(& $GitExe --version)"

if (-not (Test-Path (Join-Path $PgBin 'psql.exe'))) {
    $pgInstaller = Join-Path $DownloadDir 'postgresql-17.12-2-windows-x64.exe'
    Get-RemoteFile -Url 'https://get.enterprisedb.com/postgresql/postgresql-17.12-2-windows-x64.exe' -Destination $pgInstaller
    $pgArgs = '--mode unattended --unattendedmodeui none --superpassword "{0}" --servicename {1} --serviceaccount "NT AUTHORITY\NetworkService" --serverport 5432 --prefix "{2}"' -f $secrets['POSTGRES_SUPERUSER_PASSWORD'], $PgService, $PgPrefix
    Invoke-Installer -Exe $pgInstaller -ArgumentLine $pgArgs -What 'PostgreSQL 17'
}
if (-not (Test-Path (Join-Path $PgBin 'psql.exe'))) { throw "PostgreSQL 安装后仍未找到 $PgBin\psql.exe" }
$service = Get-Service -Name $PgService
if ($service.Status -ne 'Running') {
    Start-Service -Name $PgService
    $service.WaitForStatus('Running', '00:01:00')
}
$ready = $false
for ($attempt = 1; $attempt -le 30; $attempt++) {
    & (Join-Path $PgBin 'pg_isready.exe') -h 127.0.0.1 -p 5432 | Out-Null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 1
}
if (-not $ready) { throw 'PostgreSQL 服务已启动但 5432 端口未就绪' }
Write-Host "PostgreSQL $(& (Join-Path $PgBin 'psql.exe') --version)"

$checkRoleSql = Join-Path $ScratchDir 'check-role.sql'
$createRoleSql = Join-Path $ScratchDir 'create-role.sql'
$alterRoleSql = Join-Path $ScratchDir 'alter-role.sql'
$checkDbSql = Join-Path $ScratchDir 'check-db.sql'
$createDbSql = Join-Path $ScratchDir 'create-db.sql'
$utcSql = Join-Path $ScratchDir 'utc.sql'
$verifySql = Join-Path $ScratchDir 'verify.sql'
$dbPassword = $secrets['SATMOCK_DB_PASSWORD']
[IO.File]::WriteAllText($checkRoleSql, "SELECT 1 FROM pg_roles WHERE rolname = 'satmock';`r`n", $Utf8NoBom)
[IO.File]::WriteAllText($createRoleSql, "CREATE ROLE satmock LOGIN PASSWORD '$dbPassword' CREATEDB;`r`n", $Utf8NoBom)
[IO.File]::WriteAllText($alterRoleSql, "ALTER ROLE satmock LOGIN PASSWORD '$dbPassword' CREATEDB;`r`n", $Utf8NoBom)
[IO.File]::WriteAllText($checkDbSql, "SELECT 1 FROM pg_database WHERE datname = 'satmock';`r`n", $Utf8NoBom)
[IO.File]::WriteAllText($createDbSql, "CREATE DATABASE satmock OWNER satmock ENCODING 'UTF8';`r`n", $Utf8NoBom)
[IO.File]::WriteAllText($utcSql, "ALTER DATABASE satmock SET timezone TO 'UTC';`r`n", $Utf8NoBom)
[IO.File]::WriteAllText($verifySql, "SELECT current_database(), current_setting('timezone');`r`n", $Utf8NoBom)

$env:PGPASSWORD = $secrets['POSTGRES_SUPERUSER_PASSWORD']
try {
    $roleExists = Invoke-Psql -Database 'postgres' -SqlFile $checkRoleSql -TupleOnly
    if ("$roleExists".Trim() -eq '1') {
        Invoke-Psql -Database 'postgres' -SqlFile $alterRoleSql | Out-Null
    }
    else {
        Invoke-Psql -Database 'postgres' -SqlFile $createRoleSql | Out-Null
    }

    $dbExists = Invoke-Psql -Database 'postgres' -SqlFile $checkDbSql -TupleOnly
    if ("$dbExists".Trim() -ne '1') {
        Invoke-Psql -Database 'postgres' -SqlFile $createDbSql | Out-Null
    }
    Invoke-Psql -Database 'satmock' -SqlFile $utcSql | Out-Null
    $verify = Invoke-Psql -Database 'satmock' -SqlFile $verifySql -TupleOnly
    if ("$verify".Trim() -ne 'satmock|UTC') {
        throw "数据库时区检查失败，实际值：$("$verify".Trim())"
    }
    Write-Host '数据库 satmock 就绪，时区 UTC。'
}
finally {
    Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
}

$listenSql = Join-Path $ScratchDir 'listen.sql'
[IO.File]::WriteAllText($listenSql, "ALTER SYSTEM SET listen_addresses = 'localhost';`r`n", $Utf8NoBom)
$env:PGPASSWORD = $secrets['POSTGRES_SUPERUSER_PASSWORD']
try {
    Invoke-Psql -Database 'postgres' -SqlFile $listenSql | Out-Null
}
finally {
    Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
}
Restart-Service -Name $PgService
$service = Get-Service -Name $PgService
$service.WaitForStatus('Running', '00:01:00')
$ready = $false
for ($attempt = 1; $attempt -le 30; $attempt++) {
    & (Join-Path $PgBin 'pg_isready.exe') -h 127.0.0.1 -p 5432 | Out-Null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 1
}
if (-not $ready) { throw '重启后 5432 端口未就绪' }

$listeners = @(Get-NetTCPConnection -LocalPort 5432 -State Listen)
if ($listeners.Count -eq 0) { throw '没有检测到 5432 端口的监听地址' }
foreach ($listener in $listeners) {
    if ($listener.LocalAddress -notin @('127.0.0.1', '::1')) {
        throw "PostgreSQL 仍在监听 $($listener.LocalAddress)，listen_addresses 未生效。"
    }
}
Write-Host '数据库监听地址仅本机。'

$nssmExe = Join-Path $NssmDir 'win64\nssm.exe'
if (-not (Test-Path $nssmExe)) {
    $nssmZip = Join-Path $DownloadDir 'nssm-2.24.zip'
    Get-RemoteFile -Url 'https://nssm.cc/release/nssm-2.24.zip' -Destination $nssmZip
    $nssmExtract = Join-Path $DownloadDir 'nssm-extract'
    Remove-Item -Recurse -Force $nssmExtract -ErrorAction SilentlyContinue
    Expand-Archive -Path $nssmZip -DestinationPath $nssmExtract -Force
    Copy-Item -Recurse -Force (Join-Path $nssmExtract 'nssm-2.24\*') $NssmDir
}
if (-not (Test-Path $nssmExe)) { throw "NSSM 解压后仍未找到 $nssmExe" }

$nginxExe = Join-Path $NginxDir 'nginx.exe'
if (-not (Test-Path $nginxExe)) {
    $nginxZip = Join-Path $DownloadDir 'nginx-1.30.9.zip'
    Get-RemoteFile -Url 'https://nginx.org/download/nginx-1.30.9.zip' -Destination $nginxZip
    $nginxExtract = Join-Path $DownloadDir 'nginx-extract'
    Remove-Item -Recurse -Force $nginxExtract -ErrorAction SilentlyContinue
    Expand-Archive -Path $nginxZip -DestinationPath $nginxExtract -Force
    Copy-Item -Recurse -Force (Join-Path $nginxExtract 'nginx-1.30.9\*') $NginxDir
}
if (-not (Test-Path $nginxExe)) { throw "Nginx 解压后仍未找到 $nginxExe" }
Copy-Item -Force (Join-Path $PSScriptRoot 'nginx.conf') (Join-Path $NginxDir 'conf\nginx.conf')
Push-Location $NginxDir
try {
    & $nginxExe -t
    if ($LASTEXITCODE -ne 0) { throw 'Nginx 配置检查失败' }
}
finally {
    Pop-Location
}

powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
New-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Power' -Name HiberbootEnabled -Value 0 -PropertyType DWord -Force | Out-Null
New-Item -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -Force | Out-Null
New-ItemProperty -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -Name NoAutoRebootWithLoggedOnUsers -Value 1 -PropertyType DWord -Force | Out-Null

if (-not (Get-NetFirewallRule -DisplayName 'SATMock HTTP 80' -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName 'SATMock HTTP 80' -Direction Inbound -Protocol TCP -LocalPort 80 -Action Allow -Profile Private | Out-Null
}
if (-not (Get-NetFirewallRule -DisplayName 'SATMock API 3001' -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName 'SATMock API 3001' -Direction Inbound -Protocol TCP -LocalPort 3001 -Action Allow -Profile Private | Out-Null
}

& w32tm /resync
if ($LASTEXITCODE -ne 0) {
    Write-Host '时间同步失败，请确认 Windows Time 服务正在运行。' -ForegroundColor Yellow
}

$pnpmCmd = (Get-Command pnpm.cmd -ErrorAction SilentlyContinue).Source
if (-not $pnpmCmd) { throw '找不到 pnpm.cmd，请先执行 npm install -g pnpm' }
Push-Location $ProjectRoot
try {
    foreach ($relative in 'node_modules', 'apps\api\node_modules', 'apps\web\node_modules', 'packages\contracts\node_modules', 'packages\db\node_modules') {
        $target = Join-Path $ProjectRoot $relative
        if (Test-Path $target) {
            Remove-Item -Recurse -Force $target
        }
    }
    & $pnpmCmd install --frozen-lockfile
    if ($LASTEXITCODE -ne 0) { throw 'pnpm install 失败' }
    if (-not (Test-Path (Join-Path $ProjectRoot 'node_modules\@satmock\db\package.json'))) {
        throw '依赖安装后无法读取 node_modules\@satmock\db'
    }
}
finally {
    Pop-Location
}

Write-Host ''
Write-Host '前置软件安装完成。' -ForegroundColor Green
Write-Host "  Git           $(& $GitExe --version)"
Write-Host "  PostgreSQL    $(& (Join-Path $PgBin 'psql.exe') --version)"
Write-Host "  NSSM          $nssmExe"
Write-Host "  Nginx         $nginxExe"
Write-Host "  密钥文件      $SecretsFile"
