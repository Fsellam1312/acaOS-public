@echo off
rem acaOS cockpit: the packaged app when it was built, else the sources.
setlocal
cd /d "%~dp0"
set "ELECTRON_RUN_AS_NODE="
for %%I in ("%~dp0..") do set "ACAOS_ROOT=%%~fI"
if exist "out\acaOS-win32-x64\acaOS.exe" (
  start "" "out\acaOS-win32-x64\acaOS.exe"
  exit /b 0
)
if not exist "node_modules\electron" call npm install || goto failed
call npm start || goto failed
exit /b 0
:failed
echo.
echo acaOS could not start. Install Node 22 or newer, then try again.
pause
exit /b 1
