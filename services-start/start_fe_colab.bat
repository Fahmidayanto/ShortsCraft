@echo off
setlocal enabledelayedexpansion
title ShortsCraft Frontend (Colab Mode 2)

set "ROOT_DIR=%~dp0.."
set "FRONTEND_DIR=%ROOT_DIR%\frontend"
set "CACHE_DIR=%ROOT_DIR%\.cache"
set "SESSION_FILE=%CACHE_DIR%\colab_session.json"

echo ============================================================
echo   ShortsCraft Frontend - Google Colab Remote Bridge (Mode 2)
echo ============================================================
echo.

:ask_url
set "COLAB_URL="
set /p "COLAB_URL=Paste Colab Tunnel URL (e.g. https://xxx.trycloudflare.com): "
set "COLAB_URL=%COLAB_URL: =%"
if "%COLAB_URL%"=="" (
    echo [ERROR] Tunnel URL cannot be empty.
    goto ask_url
)

rem Strip trailing slash if present
if "%COLAB_URL:~-1%"=="/" set "COLAB_URL=%COLAB_URL:~0,-1%"

echo %COLAB_URL% | findstr /i /r "^https:// ^http://" >nul
if errorlevel 1 (
    echo [ERROR] URL must start with https:// or http://
    goto ask_url
)

echo.
set "HOOK_TOKEN="
set /p "HOOK_TOKEN=Paste AGENT_HOOK_TOKEN from Colab Cell 7 (Enter if Mode 1): "
set "HOOK_TOKEN=%HOOK_TOKEN: =%"

echo.
echo [INFO] Checking Colab backend health at %COLAB_URL%/health ...
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 -Headers @{ 'ngrok-skip-browser-warning' = '1'; 'bypass-tunnel-reminder' = 'true'; 'X-Pinggy-No-Screen' = '1' } -Uri '%COLAB_URL%/health'; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { Write-Host $_.Exception.Message; exit 1 }"
if errorlevel 1 (
    echo [ERROR] Cannot reach %COLAB_URL%/health.
    echo         Verify Colab Cell 7 is still running and URL has no typo.
    echo.
    set /p "RETRY=Retry with another URL? (Y/N): "
    if /i "!RETRY!"=="Y" goto ask_url
    pause
    exit /b 1
)
echo [OK] Colab backend is healthy.

if not "%HOOK_TOKEN%"=="" (
    echo [INFO] Verifying AGENT_HOOK_TOKEN against /api/agent-hook/status ...
    powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 -Headers @{ 'X-Agent-Hook-Token' = '%HOOK_TOKEN%'; 'ngrok-skip-browser-warning' = '1'; 'bypass-tunnel-reminder' = 'true'; 'X-Pinggy-No-Screen' = '1' } -Uri '%COLAB_URL%/api/agent-hook/status'; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { Write-Host $_.Exception.Message; exit 1 }"
    if errorlevel 1 (
        echo [WARN] Token verification failed ^(401/403 or endpoint not deployed on Colab yet^).
        echo        Frontend will still start, but remote Antigravity hook requires matching token + latest code on Colab.
    ) else (
        echo [OK] Remote Antigravity hook bridge verified ^(Mode 2 ready^).
    )
)

if not exist "%CACHE_DIR%" mkdir "%CACHE_DIR%"
powershell -NoProfile -Command "$obj = [ordered]@{ url = '%COLAB_URL%'; token = '%HOOK_TOKEN%'; updated_at = [double]([DateTimeOffset]::UtcNow.ToUnixTimeSeconds()) }; [System.IO.File]::WriteAllText('%SESSION_FILE%', ($obj | ConvertTo-Json), [System.Text.UTF8Encoding]::new($false))"
if errorlevel 1 (
    echo [WARN] Failed to write %SESSION_FILE%. Auto-switch watcher may stay in local mode.
) else (
    echo [OK] Saved active Colab session to .cache\colab_session.json ^(auto-switch enabled^).
)

cd /d "%FRONTEND_DIR%"
if not exist "node_modules\" (
    echo [INFO] node_modules not found. Installing dependencies...
    call npm install
    if errorlevel 1 (
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
)

echo.
echo [INFO] Starting Vite dev server proxied to %COLAB_URL% ...
echo [INFO] Open http://localhost:5173 in your browser.
echo [INFO] Tip: Run services-start\start_fe.bat later to auto-switch back to Local Mode.
echo.

set "VITE_PROXY_TARGET=%COLAB_URL%"
set "VITE_DISABLE_HMR=1"
call npm run dev

if errorlevel 1 (
    echo.
    echo [ERROR] Frontend dev server stopped unexpectedly.
    pause
)
