@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 知悟翥 模考系统 一键启动

net session >nul 2>&1
if errorlevel 1 (
    echo 正在请求管理员权限...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

echo ==========================================
echo   知悟翥 模考系统 一键启动
echo ==========================================
echo.

echo [1/4] 启动 PostgreSQL 服务
sc query postgresql-x64-17 | findstr /i "RUNNING" >nul
if errorlevel 1 (
    net start postgresql-x64-17
    if errorlevel 1 goto failed
)

echo [2/4] 启动生产服务
for %%S in (SATMockAPI SATMockWeb cloudflared) do (
    sc query %%S | findstr /i "RUNNING" >nul
    if errorlevel 1 (
        net start %%S
        if errorlevel 1 goto failed
    )
)

echo [3/4] 等待生产 API 就绪
powershell -NoProfile -Command "for($i=0;$i -lt 40;$i++){ try { if((Invoke-WebRequest 'http://127.0.0.1:3001/api/health' -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200){ Write-Host '生产 API 就绪'; exit 0 } } catch { Start-Sleep -Seconds 1 } }; Write-Host '生产 API 未就绪，请查看 C:\SATMock\logs\api-err.log'; exit 1"
if errorlevel 1 goto failed

echo [4/4] 启动开发环境
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\dev.ps1"
if errorlevel 1 (
    echo 开发环境启动失败，生产环境仍在运行。错误见上方输出。
)

echo.
echo ==========================================
echo   生产后台    http://127.0.0.1/
echo   开发后台    http://127.0.0.1:5174/admin
echo   健康检查    http://127.0.0.1:3001/api/health
echo.
echo   开发环境停止   pnpm.cmd dev:stop
echo   生产服务状态   Get-Service SATMockAPI,SATMockWeb,cloudflared
echo ==========================================
echo.
start "" http://127.0.0.1/
echo 按任意键关闭窗口，服务与开发环境继续运行。
pause >nul
exit /b 0

:failed
echo.
echo 启动失败，请查看上方输出。
pause
exit /b 1
