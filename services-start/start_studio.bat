@echo off
setlocal
title ShortsCraft Remotion Studio
cd /d "%~dp0.."

echo ===================================================
echo  ShortsCraft Remotion Studio (:3000)
echo ===================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js was not found in PATH.
    pause
    exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
    echo [ERROR] npm was not found in PATH.
    pause
    exit /b 1
)

if not exist "remotion\node_modules\" (
    echo [INFO] Installing Remotion composition dependencies...
    pushd "remotion"
    call npm install
    if errorlevel 1 (
        popd
        echo [ERROR] Failed to install Remotion dependencies.
        pause
        exit /b 1
    )
    popd
)

echo [INFO] Starting Remotion Studio at http://localhost:3000...
echo [INFO] Open your browser and navigate to http://localhost:3000
echo.
pushd "remotion"
call npm run studio
set "STUDIO_EXIT=%errorlevel%"
popd

if not "%STUDIO_EXIT%"=="0" (
    echo.
    echo [ERROR] Remotion Studio stopped unexpectedly.
    pause
)
exit /b %STUDIO_EXIT%

