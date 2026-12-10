@echo off
rem Panel web compilado (carpeta dist) servido en el puerto 5173 para toda la red.
rem Despues de cambiar el codigo del frontend: npm run build y reiniciar esta tarea.
cd /d "%~dp0..\frontend_web\frontend-transporte"
"C:\Program Files\nodejs\node.exe" node_modules\vite\bin\vite.js preview --host 0.0.0.0 --port 5173 --strictPort >> "%~dp0logs\frontend.log" 2>&1
