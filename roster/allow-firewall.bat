@echo off
cd /d "%~dp0"
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Requesting administrator permission to allow port 8090 through Windows Firewall...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
netsh advfirewall firewall delete rule name="MIS Roster (TCP 8090)" >nul 2>&1
netsh advfirewall firewall add rule name="MIS Roster (TCP 8090)" dir=in action=allow protocol=TCP localport=8090
echo.
echo Done. Share the http://...:8090/ link shown by start.bat with your manager.
pause
