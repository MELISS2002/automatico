# rutina_diaria_auto.ps1 - Bot diario completo de UltimoLive (sin intervencion)
#
# 1) Levanta (si hace falta) el stack DeepSeek local y espera a que este listo.
# 2) Arma el lote del dia SOLO con noticias reales (scripts\preparar_lote_hoy.cjs).
#    Si no consigue 3+ notas validas, termina sin publicar (nunca repite temas).
# 3) publicar_diario.ps1: redacta, verifica, inyecta OG + monetizacion, commit
#    quirurgico, push y distribucion (Facebook / Telegram / IndexNow).
#
# Uso manual:  powershell -ExecutionPolicy Bypass -File scripts\rutina_diaria_auto.ps1
# Programado:  schtasks /create /tn "UltimoLive_Diario_Auto" /sc daily /st 07:00 ^
#                /tr "powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\dza\Desktop\automatico-main\scripts\rutina_diaria_auto.ps1" /f
#
# Desactivar:  schtasks /delete /tn "UltimoLive_Diario_Auto" /f
# Log: %LOCALAPPDATA%\Temp\opencode\rutina_auto.log

$ErrorActionPreference = "Continue"
$env:PYTHONIOENCODING = "utf-8"

$base = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $env:LOCALAPPDATA "Temp\opencode"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
$log = Join-Path $logDir "rutina_auto.log"
$lock = Join-Path $logDir "rutina_auto.lock"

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
            Log "DeepSeek responde pero no esta listo (intento $i/$intentos): $($h | ConvertTo-Json -Compress)"
        } catch {
            Log "DeepSeek no responde (intento $i/$intentos)."
        }
        Start-Sleep -Seconds 20
    }
    return $false
}

if (Test-Path $lock) {
    $edad = ((Get-Date) - (Get-Item $lock).LastWriteTime).TotalMinutes
    if ($edad -lt 180) { Log "ABORTA: ya hay una rutina en curso (lock hace $([int]$edad) min)."; exit 0 }
    Log "Lock viejo ($([int]$edad) min), se continua."
}
Set-Content -Path $lock -Value (Get-Date -Format o) -Encoding UTF8

try {
    Log "=== RUTINA DIARIA AUTO ==="

    # 1) Stack DeepSeek (idempotente: no hace nada si ya esta vivo)
    $stack = "C:\Users\dza\Desktop\neo\deepseek-stack.ps1"
    if (Test-Path $stack) {
        try { & powershell -NoProfile -ExecutionPolicy Bypass -File $stack 2>&1 | Out-String | ForEach-Object { Log $_.Trim() } }
        catch { Log "No se pudo lanzar deepseek-stack.ps1: $($_.Exception.Message)" }
    }
    if (-not (Test-DeepSeek)) { Log "ABORTA: DeepSeek no esta listo. No se publica nada."; return }

    # 2) Lote del dia con noticias reales
    Log "Armando lote del dia (preparar_lote_hoy.cjs)..."
    $salidaLote = & node (Join-Path $base "scripts\preparar_lote_hoy.cjs") --max 5 2>&1 | Out-String
    Log $salidaLote.Trim()
    if ($LASTEXITCODE -ne 0) { Log "ABORTA: no hubo lote valido (exit=$LASTEXITCODE)."; return }

    # 3) Publicar + monetizar + commit + push + distribuir
    Log "Publicando lote (publicar_diario.ps1)..."
    $salidaPub = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $base "public\publicar_diario.ps1") 2>&1 | Out-String
    Log $salidaPub.Trim()
    Log "=== FIN RUTINA (exit=$LASTEXITCODE) ==="
} finally {
    Remove-Item -Path $lock -Force -ErrorAction SilentlyContinue
}
exit 0
