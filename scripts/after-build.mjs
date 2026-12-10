// scripts/after-build.mjs
// Deja dist/ listo para publicar: sitio de noticias + catalogo de pelis bajo /pelis.
// Se ejecuta solo con "npm run build", asi que aplica tanto al deploy local
// (deploy-pages.ps1) como al build automatico de Cloudflare Pages desde GitHub.
//
// Que hace:
//   1. Borra de dist/ scripts de trabajo, configs IPTV, JSONs temporales y html sueltos
//   2. Quita los articulos del catalogo de peliculas/series
//   3. Conserva dist/pelis/ (catalogo integrado) y sus enlaces
//   4. Normaliza htmlPath en los JSON (sin /index.html, para evitar el 308 por lectura)
import { readdir, readFile, writeFile, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const dist = path.join(root, 'dist');

if (!existsSync(dist)) {
  console.error('[after-build] no existe dist/, abortando');
  process.exit(1);
}

// Archivos permitidos en la raiz de dist/
const KEEP_FILES = new Set([
  'ads.txt',
  'agenda.html',
  'ai-catalog.json',
  'app-banner.js',
  'dd.webp',
  'index.html',
  'llms.txt',
  'robots.txt',
  'sitemap.xml',
  'vite.svg',
  'viral.json',
  '_redirects',
  '_headers',
  '640c4de2706a5923bebb6cf7547ebff6.txt',
]);
const KEEP_DIRS = new Set(['.well-known', 'assets', 'posts', 'viral', 'pelis', 'imgs_lote']);

const listicles = /^mejores-(peliculas|series)-/;

let removidos = 0;

for (const entry of await readdir(dist, { withFileTypes: true })) {
  const full = path.join(dist, entry.name);
  if (entry.isDirectory()) {
    if (!KEEP_DIRS.has(entry.name)) {
      await rm(full, { recursive: true, force: true });
      removidos++;
    }
  } else if (!KEEP_FILES.has(entry.name)) {
    await rm(full, { force: true });
    removidos++;
  }
}

const postsDir = path.join(dist, 'posts');

// Restos sueltos dentro de posts/
for (const nombre of ['index.html', 'home.json.bak-20260916-fiximg']) {
  const p = path.join(postsDir, nombre);
  if (existsSync(p)) {
    await rm(p, { force: true });
    removidos++;
  }
}

// Articulos del catalogo
let listiclesFuera = 0;
if (existsSync(postsDir)) {
  for (const entry of await readdir(postsDir, { withFileTypes: true })) {
    if (entry.isDirectory() && listicles.test(entry.name)) {
      await rm(path.join(postsDir, entry.name), { recursive: true, force: true });
      listiclesFuera++;
    }
  }
}

// Promo /pelis/ dentro de los articulos
let articulosLimpiados = 0;
async function limpiarArticulos(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await limpiarArticulos(full);
      continue;
    }
    if (entry.name !== 'index.html') continue;
    const original = await readFile(full, 'utf8');
    if (!/ul-promo|\/pelis\/|repro\.html|href="\/"/.test(original)) continue;
    const limpio = original
      .replace(/<aside class="ul-promo"[\s\S]*?<\/aside>/g, '')
      // La raiz "/" responde 451 en automatico.pages.dev: mandar a /inicio
      .replace(/href="\/"/g, 'href="/inicio"');
    if (limpio !== original) {
      await writeFile(full, limpio, 'utf8');
      articulosLimpiados++;
    }
  }
}
if (existsSync(postsDir)) await limpiarArticulos(postsDir);

// htmlPath sin /index.html
let rutasNormalizadas = 0;
for (const nombre of ['home.json', 'gana.json', 'salud.json']) {
  const p = path.join(postsDir, nombre);
  if (!existsSync(p)) continue;
  const original = await readFile(p, 'utf8');
  if (!/\/index\.html"/.test(original)) continue;
  await writeFile(p, original.replace(/\/index\.html"/g, '/"'), 'utf8');
  rutasNormalizadas++;
}

// Banner de la app en TODAS las paginas estaticas (articulos, catalogo de pelis,
// agenda...). El SPA de noticias ya lo pinta desde React, asi que se salta
// dist/index.html. Idempotente: si la pagina ya tiene el <script>, no se toca.
const BANNER_TAG = '<script defer src="/app-banner.js"></script>';
let paginasConBanner = 0;
async function inyectarBanner(dir, esRaiz) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await inyectarBanner(full, false);
      continue;
    }
    if (!entry.name.endsWith('.html')) continue;
    if (esRaiz && entry.name === 'index.html') continue; // SPA: banner via React
    const original = await readFile(full, 'utf8');
    if (original.includes('app-banner.js')) continue;
    const i = original.lastIndexOf('</body>');
    // Algunas paginas (legal/*.html) son fragmentos sin <body>: el script va al inicio,
    // asi el banner se pinta igualmente arriba del contenido.
    const nuevo = i !== -1
      ? original.slice(0, i) + BANNER_TAG + '\n' + original.slice(i)
      : BANNER_TAG + '\n' + original;
    await writeFile(full, nuevo, 'utf8');
    paginasConBanner++;
  }
}
await inyectarBanner(dist, true);

// Resumen
let peso = 0;
let archivos = 0;
async function medir(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await medir(full);
    else {
      peso += (await stat(full)).size;
      archivos++;
    }
  }
}
await medir(dist);

console.log(
  `[after-build] ${removidos} restos fuera | ${listiclesFuera} articulos de catalogo | ` +
  `${articulosLimpiados} articulos sin promo de pelis | ${rutasNormalizadas} JSON normalizados | ` +
  `${paginasConBanner} paginas con banner de la app | ` +
  `${(peso / 1024 / 1024).toFixed(1)} MB en ${archivos} archivos`
);
