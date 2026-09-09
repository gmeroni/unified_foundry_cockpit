@echo off
REM ============================================================================
REM  Unified Foundry - Resource & Contract Cockpit : one-click launcher
REM
REM  Double-click this file to:
REM    1. start the Vite dev server (in its own window), and
REM    2. open Microsoft Edge at the app once the server is ready.
REM
REM  The dev server also serves the DATABASE at /api/state, so your data lives in
REM  data\cockpit.db and is shared by every browser pointed at this server. See
REM  data\README.md. Close the "dev server" window to stop it.
REM
REM  Requires Node 22.5 or newer - the store runs on node:sqlite, which does not
REM  exist before it. First run also installs dependencies, which takes a minute.
REM ============================================================================
setlocal
title Unified Foundry Cockpit launcher

REM Work from this script's own folder (handles spaces / OneDrive paths).
cd /d "%~dp0"

REM --- Node version gate ------------------------------------------------------
where node >nul 2>&1
if errorlevel 1 (
  echo.
  echo   Node.js was not found on PATH.
  echo   Install Node 22.5 or newer from https://nodejs.org and run this again.
  echo.
  pause
  exit /b 1
)

REM Fail early and clearly rather than deep inside a stack trace from node:sqlite.
for /f "delims=" %%v in ('node -p "const [a,b]=process.versions.node.split('.').map(Number); (a>22||(a===22&&b>=5))?'ok':process.versions.node"') do set "NODECHECK=%%v"
if not "%NODECHECK%"=="ok" (
  echo.
  echo   Node %NODECHECK% is too old. The cockpit stores its data in SQLite via
  echo   the built-in node:sqlite module, which needs Node 22.5 or newer.
  echo   Install a current Node from https://nodejs.org and run this again.
  echo.
  pause
  exit /b 1
)

REM --- Port: read the single source, package.json config.devPort --------------
for /f "delims=" %%p in ('node -p "require('./package.json').config.devPort"') do set "PORT=%%p"
if "%PORT%"=="" set "PORT=5173"
set "URL=http://localhost:%PORT%/"

REM Install dependencies on first run (no node_modules yet).
if not exist "node_modules" (
  echo Installing dependencies, first run - this can take a minute...
  call npm install
  if errorlevel 1 (
    echo.
    echo   npm install failed. Fix the error above, then run this again.
    echo.
    pause
    exit /b 1
  )
)

echo Starting the cockpit dev server on port %PORT% ...
REM vite.config.ts reads the same package.json field, so no --port is needed.
start "Unified Foundry - dev server" cmd /k "npm run dev"

echo Waiting for %URL% to come up ...
powershell -NoProfile -Command "$p=%PORT%; for($i=0;$i -lt 60;$i++){ try{ $c=New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',$p); $c.Close(); break } catch { Start-Sleep -Milliseconds 500 } }"

REM One `start` per branch: `||` does not chain here the way it does in a shell,
REM so the fallback is an explicit errorlevel check.
echo Opening Microsoft Edge ...
start "" msedge --new-window "%URL%"
if errorlevel 1 start "" "microsoft-edge:%URL%"

endlocal
