@echo off
setlocal
title ShortsCraft Cloudflare Tunnel (:5173)

echo ===================================================
echo   ShortsCraft Cloudflare Tunnel to Frontend
echo ===================================================
echo.

cd /d "%~dp0"

set "CLOUDFLARED=%~dp0cloudflared.exe"
set "FRONTEND_URL=http://localhost:5173"

if not "%~1"=="" set "FRONTEND_URL=%~1"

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

echo [INFO] Target URL : %FRONTEND_URL%
echo [INFO] Starting Cloudflare Quick Tunnel...
echo [INFO] Public URL will appear below (https://*.trycloudflare.com):
echo.

"%CLOUDFLARED%" tunnel --url "%FRONTEND_URL%"

if errorlevel 1 (
    echo.
    echo [ERROR] Cloudflare tunnel stopped unexpectedly.
    pause
)
exit /b %errorlevel%

