@echo off
cd /d "%~dp0"
echo Starting MIS Roster (standalone)...
start "MIS Roster Server" /min node server.js
timeout /t 2 /nobreak >nul
echo.
echo Shareable links (open from another device on the same network):
powershell -NoProfile -Command "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notlike 'vEthernet*' } | ForEach-Object { '  http://' + $_.IPAddress + ':8090/' }"
echo.
start "" "http://127.0.0.1:8090/"
