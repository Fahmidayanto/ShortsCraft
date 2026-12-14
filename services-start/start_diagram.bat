@echo off
title ShortsCraft System Architecture Canvas
cd /d "%~dp0..\design"

echo ========================================================
echo   ShortsCraft - Interactive System Architecture Canvas
echo ========================================================
echo.

if not exist node_modules (
    echo [Setup] Node modules belum terpasang. Menjalankan npm install...
    call npm install
)

echo [Launch] Menjalankan canvas pada http://localhost:5176...
call npm run dev

pause

