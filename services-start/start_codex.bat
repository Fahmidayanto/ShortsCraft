@echo off
cd /d "%~dp0.."
"%~dp0..\..\.venv\Scripts\headroom.exe" wrap codex --code-memory none %*

