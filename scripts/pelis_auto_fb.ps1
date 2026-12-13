# pelis_auto_fb.ps1 - publica una tanda de peliculas en Facebook (automatico-main)
#
# Lo corre la tarea programada "UltimoLivePelisFB" cada 4 horas:
#   python public\fb_post_pelis.py --limit 12
#
# El script de Python ya hace: dedupe (fb_posted.txt), delay 8 s entre posts y
# se detiene solo si Facebook responde 368 (rate limit).
#
# Uso manual:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\pelis_auto_fb.ps1
#   ... -Limit 20
#
# Log: %LOCALAPPDATA%\Temp\opencode\pelis_auto_fb.log

param(
    [int]$Limit = 12
)

$ErrorActionPreference = "Continue"
$base = "C:\Users\dza\Desktop\automatico-main"
$py = "C:\Users\dza\AppData\Local\Programs\Python\Python312\python.exe"
if (-not (Test-Path $py)) { $py = "python" }
$script = Join-Path $base "public\fb_post_pelis.py"
$logDir = Join-Path $env:LOCALAPPDATA "Temp\opencode"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
$log = Join-Path $logDir "pelis_auto_fb.log"

function Log([string]$msg) {
    Add-Content -Path $log -Value ("[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg) -Encoding UTF8
}

if (-not (Test-Path $script)) { Log "ERROR: no existe $script"; exit 1 }

Log "== Tanda pelis FB (limit=$Limit) =="
$env:PYTHONIOENCODING = "utf-8"
$out = & $py $script --limit $Limit 2>&1 | Out-String
foreach ($linea in ($out -split "`r?`n")) { if ($linea.Trim()) { Log ("  " + $linea.Trim()) } }
Log "== Fin tanda (exit $LASTEXITCODE) =="
exit $LASTEXITCODE
