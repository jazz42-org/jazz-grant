@echo off
rem Apre JazzGrant: avvia il server se non gira, poi apre Chrome.
cd /d "%~dp0"
if not exist dati mkdir dati
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://localhost:5190/api/stato | Out-Null; exit 0 } catch { exit 1 }"
if %errorlevel%==0 goto apri
start "JazzGrant server" /min cmd /c "node server\index.mjs >> dati\server.log 2>&1"
powershell -NoProfile -Command "for ($i=0; $i -lt 30; $i++) { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://localhost:5190/api/stato | Out-Null; exit 0 } catch { Start-Sleep -Milliseconds 500 } }"
:apri
start "" chrome http://localhost:5190
