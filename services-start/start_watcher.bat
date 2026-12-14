@echo off
setlocal
title ShortsCraft Watcher Daemon (watch_hook)
cd /d "%~dp0..\backend"
set "PYTHONPATH=%~dp0..\backend"

echo ========================================================
echo   ShortsCraft Watcher Daemon - watch_hook.py (--continuous)
echo ========================================================
echo.

set "VENV_PYTHON=%~dp0..\..\.venv\Scripts\python.exe"
if not exist "%VENV_PYTHON%" (
    set "VENV_PYTHON=python"
)

echo [INFO] Starting watch_hook.py in continuous mode...
echo [INFO] Auto-curating viral moments with multi-tier LLM copywriting...
echo [INFO] Press Ctrl+C to stop.
echo.

"%VENV_PYTHON%" hooks\watch_hook.py --continuous

if errorlevel 1 (
    echo.
    echo [ERROR] Watcher stopped with error code %errorlevel%.
    pause
)

