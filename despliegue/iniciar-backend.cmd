@echo off
rem API de D' VIAJE (Express) en el puerto 3000. Lee backend\Transporte-api\.env
cd /d "%~dp0..\backend\Transporte-api"
"C:\Program Files\nodejs\node.exe" server.js >> "%~dp0logs\backend.log" 2>&1
