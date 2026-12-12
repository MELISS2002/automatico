# auto_noticias_toolbaz.ps1
# Bucle continuo: detecta articulos nuevos (CNN en Español, Infobae, BBC, etc.),
# los reescribe con Toolbaz, publica en el blog (automatico) y distribuye en Facebook.
#
# Uso:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\auto_noticias_toolbaz.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\auto_noticias_toolbaz.ps1 -SoloCNN
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\auto_noticias_toolbaz.ps1 -IntervaloMin 10
#
# Dejar la computadora encendida. Log: %LOCALAPPDATA%\Temp\opencode\auto_noticias_toolbaz.log

param(
  [int]$IntervaloMin = 15,
  [int]$MaxPorCiclo = 1,
  [switch]$SoloCNN
)

$ErrorActionPreference = "Continue"
$env:PYTHONIOENCODING = "utf-8"
$env:PYTHONUTF8 = "1"
# Forzar Toolbaz para la redaccion
$env:DEEPSEEK_BACKEND = "api"
$env:DEEPSEEK_URL = "http://127.0.0.1:8801/v1/chat/completions"
$env:MODEL_OVERRIDE = "toolbaz-v5"

$base = Split-Path -Parent $PSScriptRoot
$public = Join-Path $base "public"
$toolsNeo = "C:\Users\dza\Desktop\neo\tools"
$toolbazDir = "C:\Users\dza\Desktop\neo\apis-ia\toolbaz"
$python = "python"
$logDir = Join-Path $env:LOCALAPPDATA "Temp\opencode"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
$log = Join-Path $logDir "auto_noticias_toolbaz.log"
$lock = Join-Path $logDir "auto_noticias_toolbaz.lock"

function Log([string]$msg) {
  $linea = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
  Write-Host $linea
  Add-Content -Path $log -Value $linea -Encoding UTF8
}

function Ensure-Toolbaz {
  try {
    $h = Invoke-RestMethod "http://127.0.0.1:8801/health" -TimeoutSec 5
    if ($h.status -eq "ok") { return $true }
  } catch {}
  Log "Toolbaz no responde, iniciando..."
  try {
    Start-Process node -ArgumentList "server.js" -WorkingDirectory $toolbazDir -WindowStyle Hidden -RedirectStandardOutput (Join-Path $toolbazDir "toolbaz.out.log") -RedirectStandardError (Join-Path $toolbazDir "toolbaz.err.log")
    Start-Sleep -Seconds 4
    $h = Invoke-RestMethod "http://127.0.0.1:8801/health" -TimeoutSec 5
    if ($h.status -eq "ok") { Log "Toolbaz OK."; return $true }
  } catch { Log "No se pudo iniciar Toolbaz: $($_.Exception.Message)" }
  return $false
}

function Run-Cmd([string]$label, [scriptblock]$cmd) {
  Log $label
  & $cmd 2>&1 | ForEach-Object { $s = $_.ToString().TrimEnd(); if ($s) { Log $s } }
  return $LASTEXITCODE
}

function Publish-Lote {
  # generar
  Log "Generando articulos con Toolbaz..."
  $out = & $python (Join-Path $public "crear_lote_v2.py") 2>&1 | Out-String
  $out.Trim().Split("`n") | ForEach-Object { if ($_.Trim()) { Log $_.TrimEnd() } }
  if ($out -notmatch "FIN_BATCH") { Log "WARN: crear_lote_v2 no termino normal." }

  # verificar que existan los posts
  $lote = @()
  try { $lote = Get-Content (Join-Path $public "lote_diario.json") -Raw | ConvertFrom-Json } catch { Log "No pude leer lote_diario.json"; return $false }
  $okSlugs = @()
  foreach ($a in $lote) {
    $idx = Join-Path $public "posts\$($a.slug)\index.html"
    if (Test-Path $idx) { $okSlugs += $a.slug } else { Log "FALTA post: $($a.slug)" }
  }
  if ($okSlugs.Count -eq 0) { Log "Ningun articulo generado. Se omite publicacion."; return $false }

  # si hubo fallos, dejar en lote solo los ok
  if ($okSlugs.Count -lt $lote.Count) {
    $keep = @($lote | Where-Object { $okSlugs -contains $_.slug })
    [System.IO.File]::WriteAllText((Join-Path $public "lote_diario.json"), ($keep | ConvertTo-Json -Depth 10), (New-Object System.Text.UTF8Encoding($false)))
    $lote = $keep
  }

  # meta + monetizacion + sitemap
  Log "Inyectando metadata OG/compartir..."
  & $python (Join-Path $toolsNeo "inject-share-meta.py") 2>&1 | Out-String | ForEach-Object { $_.Trim().Split("`n") | Select-Object -Last 2 | ForEach-Object { if ($_.Trim()) { Log $_.Trim() } } }
  Log "Inyectando monetizacion..."
  $slugsArg = ($okSlugs -join ",")
  & $python (Join-Path $public "monetizacion.py") --slugs $slugsArg 2>&1 | Out-String | ForEach-Object { $_.Trim().Split("`n") | Select-Object -Last 3 | ForEach-Object { if ($_.Trim()) { Log $_.Trim() } } }
  Log "Actualizando sitemap..."
  & $python (Join-Path $base "scripts\generate_sitemap.py") 2>&1 | Out-String | ForEach-Object { $_.Trim().Split("`n") | Select-Object -Last 2 | ForEach-Object { if ($_.Trim()) { Log $_.Trim() } } }

  # commit quirurgico
  $paths = @()
  foreach ($a in $lote) { $paths += "public/posts/$($a.slug)" }
  $paths += "public/posts/home.json","public/posts/salud.json","public/posts/gana.json","public/lote_diario.json","public/sitemap.xml","public/robots.txt"
  foreach ($p in $paths) { & git -C $base add -- $p 2>$null | Out-Null }
  $staged = @(& git -C $base diff --cached --name-only)
  if ($staged.Count -eq 0) { Log "Nada nuevo para commitear."; return $true }
  $msg = "Auto viral $(Get-Date -Format yyyy-MM-dd_HHmm) ($($staged.Count) archivos)"
  & git -C $base commit -m $msg -q 2>$null
  if ($LASTEXITCODE -ne 0) { Log "commit fallo"; return $false }

  # push con reintento/rebase
  $pushed = $false
  for ($i = 1; $i -le 4; $i++) {
    Log "Push intento $i/4..."
    & git -C $base push 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { Log "Push OK"; $pushed = $true; break }
    & git -C $base fetch origin 2>$null | Out-Null
    & git -C $base rebase --autostash origin/main 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
      & git -C $base checkout --theirs -- public/sitemap.xml 2>$null | Out-Null
      & $python (Join-Path $base "scripts\generate_sitemap.py") 2>$null | Out-Null
      & git -C $base add -- public/sitemap.xml public/robots.txt 2>$null | Out-Null
      $env:GIT_EDITOR = "true"
      & git -C $base rebase --continue 2>$null | Out-Null
      if ($LASTEXITCODE -ne 0) { & git -C $base rebase --abort 2>$null | Out-Null; break }
    }
    Start-Sleep -Seconds 5
  }
  if (-not $pushed) { Log "Push fallo tras 4 intentos (queda commit local)."; return $false }

  # distribuir (facebook + indexnow)
  Log "Distribuyendo (Facebook/IndexNow)..."
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $base "scripts\bot_distribucion.ps1") 2>&1 | Out-String | ForEach-Object { $_.Trim().Split("`n") | Select-Object -Last 20 | ForEach-Object { if ($_.Trim()) { Log $_.Trim() } } }
  return $true
}

# --- main loop ---
Log "=== AUTO NOTICIAS TOOLBAZ INICIADO (intervalo=${IntervaloMin}m max=$MaxPorCiclo soloCNN=$SoloCNN) ==="
while ($true) {
  try {
    # lock simple
    if (Test-Path $lock) {
      $edad = ((Get-Date) - (Get-Item $lock).LastWriteTime).TotalMinutes
      if ($edad -lt 30) { Log "Lock activo ($([int]$edad) min), espero..."; Start-Sleep -Seconds 60; continue }
      Log "Lock viejo, continuo."
    }
    Set-Content -Path $lock -Value (Get-Date -Format o) -Encoding UTF8

    if (-not (Ensure-Toolbaz)) { Log "Sin Toolbaz. Reintento en $IntervaloMin min."; Remove-Item $lock -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds ($IntervaloMin * 60); continue }

    $monitorArgs = @((Join-Path $base "scripts\monitor_noticias_toolbaz.cjs"), "--max", "$MaxPorCiclo")
    if ($SoloCNN) { $monitorArgs += "--solo-cnn" }
    Log "Buscando noticias nuevas..."
    $out = & node @monitorArgs 2>&1 | Out-String
    $out.Trim().Split("`n") | ForEach-Object { if ($_.Trim()) { Log $_.TrimEnd() } }
    $code = $LASTEXITCODE

    if ($code -eq 2 -or $out -match "SIN_NUEVAS") {
      Log "Sin noticias nuevas. Duermo $IntervaloMin min."
    } elseif ($code -eq 0) {
      Log "Lote nuevo detectado. Publicando..."
      $ok = Publish-Lote
      if ($ok) { Log "Ciclo OK." } else { Log "Ciclo con errores (se reintentara en siguiente vuelta)." }
    } else {
      Log "Monitor salio con codigo $code. Duermo $IntervaloMin min."
    }
  } catch {
    Log "ERROR en ciclo: $($_.Exception.Message)"
  } finally {
    Remove-Item -Path $lock -Force -ErrorAction SilentlyContinue
  }
  Log "Durmiendo $IntervaloMin min..."
  Start-Sleep -Seconds ($IntervaloMin * 60)
}
