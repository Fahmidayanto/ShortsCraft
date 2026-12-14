@echo off
setlocal
title ShortsCraft Backend
set "VENV_DIR=%~dp0..\..\.venv"
set "VENV_PYTHON=%~dp0..\..\.venv\Scripts\python.exe"
cd /d "%~dp0..\backend"

echo ===================================================
echo  ShortsCraft Backend Development Server
echo ===================================================
echo.

where ffmpeg >nul 2>&1
if errorlevel 1 (
    echo [ERROR] FFmpeg was not found in PATH.
    echo Install FFmpeg and reopen this terminal.
    pause
    exit /b 1
)

if not exist "%VENV_PYTHON%" (
    echo [ERROR] Shared virtual environment was not found:
    echo %VENV_PYTHON%
    pause
    exit /b 1
)

if not exist "%VENV_DIR%\.shortscraft-dependencies-ready" (
    echo [INFO] Installing backend dependencies. First run may take several minutes...
    "%VENV_PYTHON%" -m pip install --upgrade pip
    if errorlevel 1 goto :dependency_error

    "%VENV_PYTHON%" -m pip install -r requirements.txt -r requirements-billing.txt
    if errorlevel 1 goto :dependency_error

    type nul > "%VENV_DIR%\.shortscraft-dependencies-ready"
)

set "PYTHONUNBUFFERED=1"
set "RENDER_SERVICE_URL=http://127.0.0.1:3100"

where docker >nul 2>&1
if not errorlevel 1 (
    docker ps | findstr /i "shortscraft-minio" >nul 2>&1
    if errorlevel 1 (
        echo [INFO] MinIO container not running. Starting shortscraft-minio...
        docker compose -f "%~dp0..\docker\docker-compose.yml" up -d shortscraft-minio >nul 2>&1
    )
)

echo [INFO] Starting backend with auto-reload at http://127.0.0.1:8001...
echo [INFO] Renderer target: %RENDER_SERVICE_URL%
"%VENV_PYTHON%" -m uvicorn app:app --host 0.0.0.0 --port 8001 --reload --loop asyncio:SelectorEventLoop --proxy-headers --timeout-graceful-shutdown 15


if errorlevel 1 (
    echo.
    echo [ERROR] Backend stopped unexpectedly. Check whether port 8001 is already in use.
    pause
)
exit /b %errorlevel%

:dependency_error
echo.
echo [ERROR] Failed to install backend dependencies.
echo Delete "%VENV_DIR%\.shortscraft-dependencies-ready" if dependencies need to be reinstalled.
pause
exit /b 1
