@echo off
setlocal
title ShortsCraft Cloudflare Tunnel (:8001 Backend API)

echo ===================================================
echo   ShortsCraft Cloudflare Tunnel to Backend (:8001)
echo ===================================================
echo.

cd /d "%~dp0.."

set "CLOUDFLARED=%~dp0..\cloudflared.exe"
set "TARGET_URL=http://localhost:8001"

if not "%~1"=="" (
    if "%~1"=="fe" set "TARGET_URL=http://localhost:5173"
    if "%~1"=="frontend" set "TARGET_URL=http://localhost:5173"
    if "%~1"=="be" set "TARGET_URL=http://localhost:8001"
    if "%~1"=="backend" set "TARGET_URL=http://localhost:8001"
    if not "%~1"=="fe" if not "%~1"=="frontend" if not "%~1"=="be" if not "%~1"=="backend" set "TARGET_URL=%~1"
)

if not exist "%CLOUDFLARED%" (
    where cloudflared >nul 2>&1
    if not errorlevel 1 (
        set "CLOUDFLARED=cloudflared"
    ) else (
        echo [ERROR] cloudflared.exe was not found at:
        echo         %CLOUDFLARED%
        echo [INFO]  Please place cloudflared.exe in ShortsCraft directory.
        pause
        exit /b 1
    )
)

echo [INFO] Target Backend URL : %TARGET_URL%
echo [INFO] Starting Cloudflare Quick Tunnel...
echo [INFO] Public URL will appear below (https://*.trycloudflare.com):
echo.

"%CLOUDFLARED%" tunnel --url "%TARGET_URL%"

if errorlevel 1 (
    echo.
    echo [ERROR] Cloudflare tunnel stopped unexpectedly.
    pause
)
exit /b %errorlevel%
