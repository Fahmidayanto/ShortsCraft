@echo off
title ShortsCraft Frontend
cd /d "%~dp0..\frontend"

echo ===================================================
echo  ShortsCraft Frontend Development Server (Local)
echo ===================================================
echo.

if exist "%~dp0..\.cache\colab_session.json" (
    del /f /q "%~dp0..\.cache\colab_session.json" >nul 2>&1
    echo [INFO] Cleared Colab session - auto-switched back to Local Mode.
)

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
set "VITE_DISABLE_HMR=1"
call npm run dev

if %errorlevel% neq 0 (
    echo.
    echo [ERROR] Frontend dev server stopped unexpectedly.
    pause
)
