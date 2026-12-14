# bot_distribucion.ps1 - Bot de distribucion diaria de UltimoLive
#
# Que hace DESPUES de publicar y desplegar los articulos:
#   1) Espera a que cada URL nueva responda HTTP 200 (Cloudflare tarda unos segundos).
#   2) Publica en la Pagina de Facebook (Graph API) solo el lote del dia.
#   3) Manda un resumen al canal/grupo de Telegram (si hay token configurado).
#   4) Avisa a IndexNow (Bing/Yandex/Seznam) para indexar rapido las URLs nuevas.
#   5) Deja log en %LOCALAPPDATA%\Temp\opencode\bot_distribucion.log
#
# NO usa bots de trafico falso ni compra seguidores: eso viola las politicas de
# Meta/Google y termina en baneo de la pagina o del dominio. Esto es distribucion
# legitima de contenido propio.
#
# USO:
#   powershell -ExecutionPolicy Bypass -File scripts\bot_distribucion.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\bot_distribucion.ps1 -SinFacebook
#   powershell -ExecutionPolicy Bypass -File scripts\bot_distribucion.ps1 -Slugs "slug1,slug2"
#
# TELEGRAM (opcional): definir variables de entorno
#   TELEGRAM_BOT_TOKEN = 123456:ABC...
#   TELEGRAM_CHAT_ID   = -1001234567890  (canal)  o  12345678 (tu chat)
# Sin esas variables, el paso de Telegram se omite sin error.

param(
    [string]$Slugs = "",
    [switch]$SinFacebook,
    [switch]$SinTelegram,
    [switch]$SinIndexNow,
    [double]$ProgramarHoras = 3,
    [int]$EsperaSegundos = 12,
    [int]$IntentosHttp = 8
)

$ErrorActionPreference = "Continue"
$env:PYTHONIOENCODING = "utf-8"

$base   = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $base "public\lote_diario.json"))) { $base = "C:\Users\dza\Desktop\automatico-main" }
$public = Join-Path $base "public"
$sitio  = "https://automatico.pages.dev"
$logDir = Join-Path $env:LOCALAPPDATA "Temp\opencode"
$log    = Join-Path $logDir "bot_distribucion.log"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }

function Log([string]$msg) {
    $linea = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
    Write-Host $linea
    Add-Content -Path $log -Value $linea -Encoding UTF8
}

function Get-Slugs {
    if ($Slugs) { return @($Slugs -split "," | ForEach-Object { $_.Trim() } | Where-Object { $_ }) }
    $ruta = Join-Path $public "lote_diario.json"
    if (-not (Test-Path $ruta)) { return @() }
    try {
        $lote = Get-Content $ruta -Raw -Encoding UTF8 | ConvertFrom-Json
        return @($lote | Where-Object { $_.slug } | ForEach-Object { $_.slug })
    } catch {
        Log "lote_diario.json invalido: $($_.Exception.Message)"
        return @()
    }
}

function Esperar-Url([string]$url, [string]$slug) {
    for ($i = 1; $i -le $IntentosHttp; $i++) {
        try {
            $r = Invoke-WebRequest -Uri $url -Method Get -UseBasicParsing -TimeoutSec 20 `
                -Headers @{ "Cache-Control" = "no-cache" }
            # 200 != pagina real: Pages devuelve la SPA (index.html) mientras despliega.
            # Exigir el canonical del post para no distribuir la pagina generica.
            if ($r.StatusCode -eq 200 -and $r.Content -match [regex]::Escape("https://automatico.pages.dev/posts/$slug/")) { return $true }
        } catch { }
        Start-Sleep -Seconds $EsperaSegundos
    }
    return $false
}

function Enviar-Telegram([string]$texto) {
    $token = $env:TELEGRAM_BOT_TOKEN
    $chat = $env:TELEGRAM_CHAT_ID
    if (-not $token -or -not $chat) {
        Log "Telegram omitido (faltan TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID)."
        return $false
    }
    try {
        $body = @{ chat_id = $chat; text = $texto; parse_mode = "HTML"; disable_web_page_preview = $false }
        Invoke-RestMethod -Uri "https://api.telegram.org/bot$token/sendMessage" -Method Post `
            -Body $body -TimeoutSec 25 | Out-Null
        Log "Telegram: mensaje enviado a $chat."
        return $true
    } catch {
        Log "Telegram ERROR: $($_.Exception.Message)"
        return $false
    }
}

function Enviar-IndexNow([string[]]$urls) {
    $keyFile = Get-ChildItem -Path $public -Filter "*.txt" |
        Where-Object { $_.Name -match "^[0-9a-f]{32}\.txt$" } | Select-Object -First 1
    if (-not $keyFile) { Log "IndexNow omitido (no hay clave <hex32>.txt en public)."; return $false }
    $key = (Get-Content $keyFile.FullName -Raw).Trim()
    $payload = @{
        host        = "automatico.pages.dev"
        key         = $key
        keyLocation = "$sitio/$($keyFile.Name)"
        urlList     = $urls
    } | ConvertTo-Json -Depth 4
    try {
        Invoke-RestMethod -Uri "https://api.indexnow.org/indexnow" -Method Post `
            -ContentType "application/json; charset=utf-8" -Body $payload -TimeoutSec 30 | Out-Null
        Log "IndexNow: $($urls.Count) URL(s) enviadas a Bing/Yandex."
        return $true
    } catch {
        $detalle = $_.Exception.Message
        Log "IndexNow respuesta: $detalle"
        return $false
    }
}

# ---------------------------------------------------------------- MAIN
Log "=== BOT DISTRIBUCION UltimoLive ==="
$listaSlugs = Get-Slugs
if (-not $listaSlugs -or $listaSlugs.Count -eq 0) {
    Log "Sin slugs que distribuir (revisa lote_diario.json o pasa -Slugs)."
    exit 0
}
Log "Slugs: $($listaSlugs -join ', ')"

$urls = @()
$caidas = @()
foreach ($s in $listaSlugs) {
    $url = "$sitio/posts/$s/"
    if (Esperar-Url $url $s) {
        Log "Online: $url"
        $urls += $url
    } else {
        Log "NO responde 200: $url"
        $caidas += $url
    }
}
if ($urls.Count -eq 0) { Log "Ninguna URL online; no se difunde nada."; exit 1 }

# 1) Facebook - el script python publica solo el lote del dia
if (-not $SinFacebook) {
    $fbScript = Join-Path $public "fb_post_articulos.py"
    if ((Test-Path $fbScript) -and (Test-Path "C:\Users\dza\AppData\Local\Cline\fb_token.txt")) {
        $argsFb = @($fbScript)
        if ($Slugs) { $argsFb += @("--slugs", $Slugs) }
        if ($ProgramarHoras -gt 0) { $argsFb += @("--programar-horas", [string]$ProgramarHoras) }
        Log "Facebook: publicando lote (espaciado $ProgramarHoras h)..."
        $salida = & python @argsFb 2>&1 | Out-String
        Log ($salida.Trim())
    } else {
        Log "Facebook omitido (falta fb_post_articulos.py o fb_token.txt)."
    }
}

# 2) Telegram - un solo mensaje digerido para no spamear
if (-not $SinTelegram) {
    $titulos = @()
    foreach ($s in $listaSlugs) {
        $json = Join-Path $public "posts\home.json"
        if (Test-Path $json) {
            try {
                $datos = Get-Content $json -Raw -Encoding UTF8 | ConvertFrom-Json
                $hit = $datos | Where-Object { $_.slug -eq $s } | Select-Object -First 1
                if ($hit) { $titulos += "<a href='$sitio/posts/$s/'>$($hit.title)</a>" }
            } catch { }
        }
    }
    if ($titulos.Count -eq 0) { $titulos = $urls | ForEach-Object { "<a href='$_'>$_</a>" } }
    $texto = "<b>UltimoLive - lo nuevo de hoy</b>`n`n" + ($titulos -join "`n") + "`n`n#NoticiasDelPeru"
    $null = Enviar-Telegram $texto
}

# 3) IndexNow
if (-not $SinIndexNow) { $null = Enviar-IndexNow $urls }

Log "=== FIN BOT (online=$($urls.Count) caidas=$($caidas.Count)) ==="
if ($caidas.Count -gt 0) { exit 1 }
exit 0
