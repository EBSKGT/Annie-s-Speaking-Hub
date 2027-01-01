@echo off
cd /d "%~dp0"
powershell -NoProfile -Command "try { $null = Invoke-WebRequest -Uri 'http://localhost:3000' -UseBasicParsing -TimeoutSec 2; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  echo Starting dev server...
  start "Annie's Speaking Hub Dev Server" cmd /k "npm run dev"
  timeout /t 4 /nobreak >nul
)
start "" "http://localhost:3000"
