@echo off
title ShortsCraft Frontend
cd /d "%~dp0frontend"

echo ===================================================
echo  ShortsCraft Frontend Development Server
echo ===================================================
echo.

if not exist "node_modules\" (
    echo [INFO] node_modules not found. Installing dependencies...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERROR] Failed to install dependencies.
        pause
        exit /b %errorlevel%
    )
)

echo [INFO] Starting Vite dev server...
call npm run dev

if %errorlevel% neq 0 (
    echo.
    echo [ERROR] Frontend dev server stopped unexpectedly.
    pause
)
