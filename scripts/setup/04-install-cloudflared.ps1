# 以管理员身份运行：把 cloudflared 注册成 Windows 服务，接上已创建的隧道。
$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$CloudflaredExe = Join-Path $ProjectRoot 'tools\cloudflared\cloudflared.exe'
$TokenFile = Join-Path $ProjectRoot '.scratch\cloudflared-token.txt'

function Assert-Admin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw '请在管理员 PowerShell 窗口中运行本脚本。'
    }
}

Assert-Admin
if (-not (Test-Path $CloudflaredExe)) {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $CloudflaredExe) | Out-Null
    Write-Host '正在下载 cloudflared ...'
    # 官方 release 从 GitHub 的下载 CDN 取包，本机直连经常被中断，改用 GitHub 代理镜像，下载后校验数字签名。
    Invoke-WebRequest -Uri 'https://gh-proxy.com/https://github.com/cloudflare/cloudflared/releases/download/2026.12.0/cloudflared-windows-amd64.exe' -OutFile $CloudflaredExe -UseBasicParsing
}
if (-not (Test-Path $CloudflaredExe)) { throw "缺少 cloudflared：$CloudflaredExe" }
$signature = Get-AuthenticodeSignature $CloudflaredExe
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Cloudflare') {
    throw "cloudflared 数字签名校验失败：$($signature.Status)"
}
if (-not (Test-Path $TokenFile)) { throw "缺少隧道令牌：$TokenFile" }

$token = (Get-Content $TokenFile -Raw).Trim()
if ($token.Length -lt 100) { throw "$TokenFile 内容不像隧道令牌" }

if (Get-Service -Name 'cloudflared' -ErrorAction SilentlyContinue) {
    & $CloudflaredExe service uninstall | Out-Null
    if ($LASTEXITCODE -ne 0) { throw '卸载旧的 cloudflared 服务失败' }
}

& $CloudflaredExe service install $token
if ($LASTEXITCODE -ne 0) { throw '安装 cloudflared 服务失败' }

$service = Get-Service -Name 'cloudflared'
if ($service.Status -ne 'Running') {
    Start-Service -Name 'cloudflared'
    $service.WaitForStatus('Running', '00:01:00')
}

Write-Host ''
Write-Host 'cloudflared 服务已注册。' -ForegroundColor Green
Write-Host "  服务状态    $((Get-Service cloudflared).Status)"
Write-Host "  版本        $(& $CloudflaredExe --version)"
Write-Host '  还需在 Dashboard 的该隧道下添加公开主机名：子域 exam，类型 HTTP，地址 127.0.0.1:80'
