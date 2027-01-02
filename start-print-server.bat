@echo off
echo ========================================
echo   Starting Print Server...
echo ========================================
echo.

REM Change to the directory where this bat file is located
cd /d "%~dp0"

if not exist "node_modules\express" (
    echo ERROR: Dependencies are missing. Run npm install in this folder first.
    pause
    exit /b 1
)

REM Printer addresses come from the billing website (Manage Printers).
REM If the print server ever stops, it is started again after 3 seconds.
:run
node print-server.js
if "%errorlevel%"=="2" (
    echo The print server is already running. You can close this window.
    timeout /t 5 >nul
    exit /b 0
)
if "%errorlevel%"=="9009" (
    echo ERROR: Node.js is not installed. Download it from https://nodejs.org
    pause
    exit /b 1
)
echo.
echo Print server stopped. Starting it again...
timeout /t 3 >nul
goto run
