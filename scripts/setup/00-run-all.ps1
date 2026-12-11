# 以管理员身份运行：按顺序完成首次搭建（前置软件、生产副本、服务、隧道）。
$ErrorActionPreference = 'Stop'

& (Join-Path $PSScriptRoot '01-install-prereqs.ps1')
& (Join-Path $PSScriptRoot '03-bootstrap-production.ps1') -InitialData
& (Join-Path $PSScriptRoot '02-register-services.ps1')
& (Join-Path $PSScriptRoot '04-install-cloudflared.ps1')

Write-Host ''
Write-Host '首次搭建全部完成。' -ForegroundColor Green
