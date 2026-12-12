# rutina_viral_auto.ps1 - Captura noticias virales (salud/IA/tendencia/finanzas) desde
# medios grandes del mundo y LATAM, las reescribe con DeepSeek y las publica.
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts\rutina_viral_auto.ps1 -Pilar mixto
#   powershell -ExecutionPolicy Bypass -File scripts\rutina_viral_auto.ps1 -Pilar salud
#   powershell -ExecutionPolicy Bypass -File scripts\rutina_viral_auto.ps1 -Pilar ia
#   powershell -ExecutionPolicy Bypass -File scripts\rutina_viral_auto.ps1 -Pilar finanzas
#
# Log: %LOCALAPPDATA%\Temp\opencode\rutina_viral.log

param(
  [string]$Pilar = "mixto",
  [int]$Max = 5,
  [int]$Horas = 48
)

$ErrorActionPreference = "Continue"
$env:PYTHONIOENCODING = "utf-8"
$base = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $env:LOCALAPPDATA "Temp\opencode"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
$log = Join-Path $logDir "rutina_viral.log"
$lock = Join-Path $logDir "rutina_auto.lock"  # mismo lock que la diaria: no colisionar

function Log([string]$msg) {
  $linea = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
  Write-Host $linea
  Add-Content -Path $log -Value $linea -Encoding UTF8
}

function Test-DeepSeek([int]$intentos = 10) {
  for ($i = 1; $i -le $intentos; $i++) {
    try {
      $h = Invoke-RestMethod "http://127.0.0.1:8765/health" -TimeoutSec 10
      if ($h.ready) { Log "DeepSeek listo (chrome=$($h.chrome))."; return $true }
      Log "DeepSeek no listo (intento $i/$intentos)"
    } catch { Log "DeepSeek no responde (intento $i/$intentos)." }
    Start-Sleep -Seconds 20
  }
  return $false
}

if (Test-Path $lock) {
  $edad = ((Get-Date) - (Get-Item $lock).LastWriteTime).TotalMinutes
  if ($edad -lt 180) { Log "ABORTA: rutina en curso (lock hace $([int]$edad) min)."; exit 0 }
  Log "Lock viejo ($([int]$edad) min), se continua."
}
Set-Content -Path $lock -Value (Get-Date -Format o) -Encoding UTF8

try {
  Log "=== RUTINA VIRAL AUTO (pilar=$Pilar max=$Max horas=$Horas) ==="

  $stack = "C:\Users\dza\Desktop\neo\deepseek-stack.ps1"
  if (Test-Path $stack) {
    try { & powershell -NoProfile -ExecutionPolicy Bypass -File $stack 2>&1 | Out-String | ForEach-Object { if ($_.Trim()) { Log $_.Trim() } } } catch { Log "stack: $($_.Exception.Message)" }
  }
  if (-not (Test-DeepSeek)) { Log "ABORTA: DeepSeek no listo."; return }

  Log "Armando lote viral (preparar_lote_viral.cjs)..."
  $salidaLote = & node (Join-Path $base "scripts\preparar_lote_viral.cjs") --pilar $Pilar --max $Max --horas $Horas 2>&1 | Out-String
  $salidaLote.Trim().Split("`n") | ForEach-Object { if ($_.Trim()) { Log $_.TrimEnd() } }
  if ($LASTEXITCODE -ne 0) { Log "ABORTA: no hubo lote viral valido (exit=$LASTEXITCODE)."; return }

  Log "Publicando lote (publicar_diario.ps1)..."
  $salidaPub = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $base "public\publicar_diario.ps1") 2>&1 | Out-String
  $salidaPub.Trim().Split("`n") | Select-Object -Last 60 | ForEach-Object { if ($_.Trim()) { Log $_.TrimEnd() } }
  Log "=== FIN RUTINA VIRAL (exit=$LASTEXITCODE) ==="
} finally {
  Remove-Item -Path $lock -Force -ErrorAction SilentlyContinue
}
exit 0
