# actualizar_catalogo_pelis.ps1 - sincroniza el catalogo de Pelis con la RAIZ
# (https://pelislatinohd.pages.dev/data/catalog.json) y publica solo si cambio.
#
# Lo hace todo con los scripts del repo:
#   1) public/pelis/scripts/sync-root-catalog.mjs   -> descarga + normaliza + huella
#   2) public/pelis/scripts/generate-detail-pages.mjs -> crea las paginas de detalle
#      que falten (metas OG, JSON-LD, canonical, noscript)
#   3) commit QUIRURGICO (solo rutas de pelis) + push
#
# Uso:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\actualizar_catalogo_pelis.ps1
#   ... -Force        # reescribe el catalogo aunque el contenido no cambie
#
# El log va a %USERPROFILE%\AppData\Local\Temp\opencode\catalogo_pelis.log

param(
    [switch]$Force,
    [switch]$NoPush
)

$ErrorActionPreference = "Continue"
$base = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $env:USERPROFILE "AppData\Local\Temp\opencode"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Force $logDir | Out-Null }
$log = Join-Path $logDir "catalogo_pelis.log"

function Write-Log([string]$msg, [string]$color = "Gray") {
    $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
    Add-Content -Path $log -Value $line -Encoding UTF8
    Write-Host $msg -ForegroundColor $color
}

$rutasPelis = @(
    "public/pelis/data/catalog.json",
    "public/pelis/data/source-state.json",
    "public/pelis/data/meta",
    "public/pelis/detalle"
)

Set-Location $base
Write-Log "== Catalogo Pelis: inicio ==" "Cyan"

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Log "ERROR: node no esta en PATH" "Red"
    exit 1
}

# 1) Sincronizar (si falla, no se toca nada).
if ($Force) { $env:PELIS_FORCE = "1" } else { Remove-Item Env:PELIS_FORCE -ErrorAction SilentlyContinue }
$out = & node "public/pelis/scripts/sync-root-catalog.mjs" 2>&1 | ForEach-Object { "$_" }
$out | ForEach-Object { Write-Log "  $_" }
if ($LASTEXITCODE -ne 0) {
    Write-Log "ERROR: la sincronizacion fallo (exit $LASTEXITCODE); se deja el catalogo anterior" "Red"
    exit 1
}

# 2) Paginas de detalle que falten.
$out = & node "public/pelis/scripts/generate-detail-pages.mjs" 2>&1 | ForEach-Object { "$_" }
$out | ForEach-Object { Write-Log "  $_" }

# 3) Commit quirurgico solo si hay cambios en las rutas de pelis.
$cambiado = @(git status --porcelain -- $rutasPelis)
if (-not $cambiado.Count) {
    Write-Log "Sin cambios que publicar (catalogo al dia)." "Green"
    exit 0
}
Write-Log ("Cambios detectados: {0} ruta(s) de pelis" -f $cambiado.Count) "Yellow"
foreach ($p in $rutasPelis) { & git add -- $p 2>&1 | Out-Null }
& git add -u -- $rutasPelis 2>&1 | Out-Null   # borrados/renombrados dentro de lo seleccionado

$staged = @(git diff --cached --name-only)
if (-not $staged.Count) {
    Write-Log "Nada quedo en stage; fin." "Yellow"
    exit 0
}
& git commit -q -m "Auto: catalogo Pelis actualizado desde la raiz" -m ("Peliculas: " + (Get-Date -Format "yyyy-MM-dd HH:mm"))
if ($LASTEXITCODE -ne 0) {
    Write-Log "ERROR: el commit fallo" "Red"
    exit 1
}

if ($NoPush) { Write-Log "Commit hecho (-NoPush)." "Green"; exit 0 }

for ($i = 1; $i -le 4; $i++) {
    & git push 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) {
        Write-Log "Push OK (commit + despliegue en Cloudflare Pages)." "Green"
        exit 0
    }
    Write-Log "Push intento $i/4 fallo; reintento en 8s" "Yellow"
    Start-Sleep -Seconds 8
}
Write-Log "ERROR: push fallo tras 4 intentos (el commit queda local)" "Red"
exit 1
