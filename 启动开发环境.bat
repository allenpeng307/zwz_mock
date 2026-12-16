@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 知悟翥 模考系统 开发环境

echo ==========================================
echo   知悟翥 模考系统 开发环境
echo ==========================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\dev.ps1"
if errorlevel 1 (
    echo.
    echo 启动失败，请查看上方错误信息。
    echo 按任意键关闭窗口。
    pause
    exit /b 1
)

echo.
echo ==========================================
echo   服务已启动，浏览器已打开。
echo   按任意键停止服务并退出。
echo ==========================================
pause >nul

echo.
echo 正在停止服务...
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\dev-stop.ps1"
echo.
echo 已停止。按任意键关闭窗口。
pause >nul
