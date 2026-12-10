# Registra el backend y el frontend como tareas de Windows que arrancan
# solas al encender el servidor y se reinician si se caen.
# Ejecutar en PowerShell como administrador: .\despliegue\instalar-tareas.ps1
$carpeta = $PSScriptRoot
$usuario = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew
$alArrancar = New-ScheduledTaskTrigger -AtStartup

foreach ($parte in 'backend', 'frontend') {
  $nombre = "DViaje-$parte"
  $accion = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"$carpeta\iniciar-$parte.cmd`"" -WorkingDirectory $carpeta
  Register-ScheduledTask -TaskName $nombre -Action $accion -Trigger $alArrancar -Principal $usuario -Settings $ajustes -Force | Out-Null
  Start-ScheduledTask -TaskName $nombre
  Write-Host "Tarea $nombre registrada e iniciada."
}
