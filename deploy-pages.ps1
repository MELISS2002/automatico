# deploy-pages.ps1 -- Compila UltimoLive y lo publica en Cloudflare Pages (proyecto: ultimolive)
# Uso:  powershell -ExecutionPolicy Bypass -File deploy-pages.ps1
# Requisitos: Node.js, npm install, wrangler autenticado (npx wrangler whoami)
#
# Que hace:
#   1. Compila el SPA con Vite -> dist/
#   2. Deja en dist solo lo publicable (sin scripts .py/.ps1, sin configs IPTV)
#   3. Conserva el catalogo de pelis/series en dist/pelis
#   4. Despliega a https://ultimolive.pages.dev

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
Set-Location $root

$proyecto = 'ultimolive'
$dist = Join-Path $root 'dist'
$utf8 = New-Object System.Text.UTF8Encoding($false)

Write-Host "== 1/4 Build ==" -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Fallo el build de Vite' }

Write-Host "== 2/4 Limpieza de dist ==" -ForegroundColor Cyan
$keep = @(
  'ads.txt', 'agenda.html', 'ai-catalog.json', 'app-banner.js', 'dd.webp', 'index.html', 'llms.txt',
  'robots.txt', 'sitemap.xml', 'vite.svg', 'viral.json', '_redirects',
  '640c4de2706a5923bebb6cf7547ebff6.txt'
)
$keepDirs = @('.well-known', 'assets', 'posts', 'viral', 'pelis')

Get-ChildItem $dist -File | Where-Object { $keep -notcontains $_.Name } | Remove-Item -Force
Get-ChildItem $dist -Directory | Where-Object { $keepDirs -notcontains $_.Name } | Remove-Item -Recurse -Force
Remove-Item (Join-Path $dist 'posts\index.html') -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path $dist 'posts\home.json.bak-20260916-fiximg') -Force -ErrorAction SilentlyContinue

Write-Host "== 3/4 Limpieza de articulos ==" -ForegroundColor Cyan
Get-ChildItem (Join-Path $dist 'posts') -Directory |
  Where-Object { $_.Name -like 'mejores-peliculas-*' -or $_.Name -like 'mejores-series-*' } |
  Remove-Item -Recurse -Force

$limpiados = 0
foreach ($f in (Get-ChildItem (Join-Path $dist 'posts') -Recurse -File -Filter index.html)) {
  $t = [System.IO.File]::ReadAllText($f.FullName, [System.Text.Encoding]::UTF8)
  if ($t -notmatch 'ul-promo|href="/"') { continue }
  $nuevo = [regex]::Replace($t, '<aside class="ul-promo"[\s\S]*?</aside>', '')
  if ($nuevo -ne $t) { [System.IO.File]::WriteAllText($f.FullName, $nuevo, $utf8); $limpiados++ }
}

# Rutas de articulos sin "/index.html" (evita un redirect 308 por cada lectura)
foreach ($name in @('home.json', 'gana.json', 'salud.json')) {
  $p = Join-Path $dist "posts\$name"
  if (Test-Path $p) {
    $t = [System.IO.File]::ReadAllText($p, [System.Text.Encoding]::UTF8)
    if ($t -match '/index\.html"') {
      [System.IO.File]::WriteAllText($p, ($t -replace '/index\.html"', '/"'), $utf8)
    }
  }
}

$restos = (Get-ChildItem $dist -Recurse -File | Where-Object { $_.FullName -notlike '*\pelis\*' } | Select-String -Pattern 'repro\.html|automatico\.pages\.dev' -List).Count
$peso = (Get-ChildItem $dist -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
$archivos = (Get-ChildItem $dist -Recurse -File).Count
Write-Host ("   articulos limpiados: {0} | referencias al dominio viejo: {1} | {2:N1} MB en {3} archivos" -f $limpiados, $restos, $peso, $archivos)

if ($restos -gt 0) {
  Write-Host '   AVISO: quedan referencias al dominio viejo, revisa antes de publicar.' -ForegroundColor Yellow
}

$pelisHtml = (Get-ChildItem (Join-Path $dist 'pelis') -Recurse -File -Filter *.html -ErrorAction SilentlyContinue).Count
Write-Host ("   catalogo pelis: {0} paginas html en dist/pelis" -f $pelisHtml)

Write-Host "== 4/4 Deploy a Cloudflare Pages ==" -ForegroundColor Cyan
npx --yes wrangler pages deploy dist --project-name $proyecto --branch main --commit-dirty=true
if ($LASTEXITCODE -ne 0) { throw 'Fallo el deploy a Cloudflare Pages' }

Write-Host ''
Write-Host "Listo: https://$proyecto.pages.dev" -ForegroundColor Green
