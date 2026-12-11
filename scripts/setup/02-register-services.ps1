# 以管理员身份运行：把 API 与 Nginx 注册成 Windows 服务，登记每日备份任务。
$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$ProdRoot = Join-Path $ProjectRoot 'app-prod'
$LogDir = Join-Path $ProjectRoot 'logs'
$NssmExe = Join-Path $ProjectRoot 'tools\nssm\win64\nssm.exe'
$NginxDir = Join-Path $ProjectRoot 'tools\nginx'
$NginxExe = Join-Path $NginxDir 'nginx.exe'
$ApiEntry = Join-Path $ProdRoot 'apps\api\dist\main.js'
$NodeExe = 'C:\Program Files\nodejs\node.exe'
$BackupScript = Join-Path $ProjectRoot 'scripts\backup.ps1'

function Assert-Admin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw '请在管理员 PowerShell 窗口中运行本脚本。'
    }
}

function Wait-Http200 {
    param([string]$Url, [int]$Attempts)
    for ($attempt = 1; $attempt -le $Attempts; $attempt++) {
        try {
            $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
            if ($response.StatusCode -eq 200) { return $response }
        }
        catch {
            Start-Sleep -Seconds 1
        }
    }
    return $null
}

function Set-ServiceSetting {
    param([string]$Name, [string]$Key, [string]$Value)
    & $NssmExe set $Name $Key $Value | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "nssm set $Name $Key 失败" }
}

function Install-ServiceIfMissing {
    param([string]$Name, [string[]]$InstallArguments)
    if (Get-Service -Name $Name -ErrorAction SilentlyContinue) {
        & $NssmExe stop $Name | Out-Null
        Start-Sleep -Seconds 2
        Write-Host "服务 $Name 已存在，更新配置。"
        return
    }
    & $NssmExe install $Name @InstallArguments | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "nssm install $Name 失败" }
}

Assert-Admin
foreach ($path in $NssmExe, $NginxExe, $NodeExe, $ApiEntry) {
    if (-not (Test-Path $path)) { throw "缺少文件：$path" }
}
$envFile = Join-Path $ProdRoot '.env'
if (-not (Test-Path $envFile)) { throw "缺少生产环境变量文件：$envFile" }
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

Install-ServiceIfMissing -Name 'SATMockAPI' -InstallArguments @($NodeExe, $ApiEntry)
Set-ServiceSetting -Name 'SATMockAPI' -Key 'AppDirectory' -Value (Join-Path $ProdRoot 'apps\api')
Set-ServiceSetting -Name 'SATMockAPI' -Key 'AppStdout' -Value (Join-Path $LogDir 'api-out.log')
Set-ServiceSetting -Name 'SATMockAPI' -Key 'AppStderr' -Value (Join-Path $LogDir 'api-err.log')
Set-ServiceSetting -Name 'SATMockAPI' -Key 'AppRotateFiles' -Value '1'
Set-ServiceSetting -Name 'SATMockAPI' -Key 'AppRotateBytes' -Value '10485760'
Set-ServiceSetting -Name 'SATMockAPI' -Key 'AppRestartDelay' -Value '5000'
Set-ServiceSetting -Name 'SATMockAPI' -Key 'Start' -Value 'SERVICE_AUTO_START'
& $NssmExe set SATMockAPI AppExit Default Restart | Out-Null

Install-ServiceIfMissing -Name 'SATMockWeb' -InstallArguments @($NginxExe)
Set-ServiceSetting -Name 'SATMockWeb' -Key 'AppDirectory' -Value $NginxDir
Set-ServiceSetting -Name 'SATMockWeb' -Key 'AppStdout' -Value (Join-Path $LogDir 'nginx-out.log')
Set-ServiceSetting -Name 'SATMockWeb' -Key 'AppStderr' -Value (Join-Path $LogDir 'nginx-err.log')
Set-ServiceSetting -Name 'SATMockWeb' -Key 'AppRotateFiles' -Value '1'
Set-ServiceSetting -Name 'SATMockWeb' -Key 'AppRotateBytes' -Value '10485760'
Set-ServiceSetting -Name 'SATMockWeb' -Key 'AppRestartDelay' -Value '5000'
Set-ServiceSetting -Name 'SATMockWeb' -Key 'Start' -Value 'SERVICE_AUTO_START'
& $NssmExe set SATMockWeb AppExit Default Restart | Out-Null

Start-Service -Name 'SATMockAPI'
Start-Service -Name 'SATMockWeb'

$health = Wait-Http200 -Url 'http://127.0.0.1:3001/api/health' -Attempts 30
if (-not $health) { throw 'API 未在 30 秒内就绪，请查看 C:\SATMock\logs\api-err.log' }
$healthJson = $health.Content | ConvertFrom-Json
if (-not $healthJson.ok -or $healthJson.db -ne 'up') {
    throw "健康检查未通过：$($health.Content)"
}

$page = Wait-Http200 -Url 'http://127.0.0.1/' -Attempts 10
if (-not $page) { throw 'Nginx 未返回页面，请查看 C:\SATMock\logs\nginx-err.log' }

if (-not (Test-Path $BackupScript)) { throw "缺少备份脚本：$BackupScript" }
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$BackupScript`""
$trigger = New-ScheduledTaskTrigger -Daily -At '03:30'
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName 'SATMock Backup' -Action $action -Trigger $trigger -Principal $principal -Force | Out-Null
$backupTask = Get-ScheduledTask -TaskName 'SATMock Backup' -ErrorAction SilentlyContinue
if (-not $backupTask) { throw '备份计划任务注册后查询不到，请检查任务计划程序' }
if ($backupTask.State -eq 'Disabled') { throw '备份计划任务已注册但处于禁用状态' }

Write-Host ''
Write-Host '服务注册完成。' -ForegroundColor Green
Write-Host "  SATMockAPI    $((Get-Service SATMockAPI).Status)  http://127.0.0.1:3001/api/health"
Write-Host "  SATMockWeb    $((Get-Service SATMockWeb).Status)  http://127.0.0.1/"
Write-Host "  备份任务      $($backupTask.TaskName) / $($backupTask.State)，每日 03:30，输出到 $ProjectRoot\backup"
Write-Host "  健康响应      $($health.Content)"
