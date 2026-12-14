@echo off
setlocal
title ShortsCraft Renderer
cd /d "%~dp0.."

echo ===================================================
echo  ShortsCraft Remotion Renderer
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

if not exist "render-service\node_modules\" (
    echo [INFO] Installing renderer dependencies...
    pushd "render-service"
    call npm install
    if errorlevel 1 (
        popd
        echo [ERROR] Failed to install renderer dependencies.
        pause
        exit /b 1
    )
    popd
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

set "PORT=3100"
set "REMOTION_BUNDLE_PATH=%~dp0..\remotion"
set "OUTPUT_DIR=%~dp0..\backend\output"

echo [INFO] Starting renderer at http://127.0.0.1:3100...
pushd "render-service"
call npm run dev
set "RENDERER_EXIT=%errorlevel%"
popd

if not "%RENDERER_EXIT%"=="0" (
    echo.
    echo [ERROR] Renderer stopped unexpectedly. Check whether port 3100 is already in use.
    pause
)
exit /b %RENDERER_EXIT%
