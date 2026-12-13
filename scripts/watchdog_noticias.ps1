# watchdog_noticias.ps1
# Mantiene vivo el watcher auto_noticias_toolbaz.ps1.
# Se ejecuta cada 5 min (Programador de tareas). Si el watcher no esta corriendo, lo relanza.
# Log: %LOCALAPPDATA%\Temp\opencode\watchdog_noticias.log

$ErrorActionPreference = "Continue"
$base = "C:\Users\dza\Desktop\automatico-main"
$watcher = Join-Path $base "scripts\auto_noticias_toolbaz.ps1"
$logDir = Join-Path $env:LOCALAPPDATA "Temp\opencode"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
$log = Join-Path $logDir "watchdog_noticias.log"
$intervalo = 12
$max = 1

function Log([string]$msg) {
  Add-Content -Path $log -Value ("[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg) -Encoding UTF8
}

if (-not (Test-Path $watcher)) { Log "No existe $watcher"; exit 1 }

$corriendo = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and ($_.CommandLine -match 'auto_noticias_toolbaz\.ps1') }

if ($corriendo) { exit 0 }

Log "Watcher caido. Relanzando con intervalo=${intervalo}m max=${max}..."
Start-Process powershell -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $watcher, '-IntervaloMin', "$intervalo", '-MaxPorCiclo', "$max") -WindowStyle Hidden
Start-Sleep -Seconds 3
$nuevo = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and ($_.CommandLine -match 'auto_noticias_toolbaz\.ps1') }
if ($nuevo) { Log "Relanzado OK (PID $($nuevo[0].ProcessId))." } else { Log "ERROR: no arranco."; exit 1 }
