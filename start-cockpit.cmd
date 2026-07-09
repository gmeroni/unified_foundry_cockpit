@echo off
REM ============================================================================
REM  Unified Foundry - Resource & Contract Cockpit : one-click launcher
REM
REM  Double-click this file to:
REM    1. start the Vite dev server (in its own window, on port 5173), and
REM    2. open Microsoft Edge at the app once the server is ready.
REM
REM  Close the "dev server" window to stop the server.
REM  First run may take longer while npm installs dependencies.
REM ============================================================================
setlocal
title Unified Foundry Cockpit launcher

REM Work from this script's own folder (handles spaces / OneDrive paths).
cd /d "%~dp0"

set "PORT=5173"
set "URL=http://localhost:%PORT%/"

REM Install dependencies on first run (no node_modules yet).
if not exist "node_modules" (
  echo Installing dependencies, first run - this can take a minute...
  call npm install
)

echo Starting the cockpit dev server on port %PORT% ...
start "Unified Foundry - dev server" cmd /k "npm run dev -- --port %PORT%"

echo Waiting for %URL% to come up ...
powershell -NoProfile -Command "$p=%PORT%; for($i=0;$i -lt 60;$i++){ try{ $c=New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',$p); $c.Close(); break } catch { Start-Sleep -Milliseconds 500 } }"

echo Opening Microsoft Edge ...
start "" msedge --new-window "%URL%" || start "" "microsoft-edge:%URL%"

endlocal
