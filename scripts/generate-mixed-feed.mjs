// scripts/generate-mixed-feed.mjs
// Genera un feed ligero de películas/series para mezclar con los artículos
// del inicio (estilo Salud Clara), sin cargar el catálogo completo (21 MB).
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const catalogPath = path.join(root, 'public/pelis/data/catalog.json');
const outDir = path.join(root, 'public/feed');
const outPath = path.join(outDir, 'pelis-destacadas.json');

const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
const genreName = (id) => {
  const g = (catalog.genresList || []).find((x) => x.id === id || String(x.id) === String(id));
  return g ? g.name : null;
};

const all = [...(catalog.movies || []), ...(catalog.series || [])]
  .filter((x) => x.slug && (x.backdrop || x.poster))
  .map((x) => ({
    slug: x.slug,
    type: x.type,
    title: x.title,
    synopsis: x.synopsis || '',
    image: x.backdrop || x.poster,
    poster: x.poster || x.backdrop,
    year: x.year || null,
    rating: x.rating || 0,
    genres: (x.genres || []).map(genreName).filter(Boolean).slice(0, 3),
    date: x.date || '',
    url: `/pelis/detalle/${x.type}/${x.slug}/`,
  }));

// Descarta títulos sin página de detalle generada (slugs con caracteres especiales).
const exists = async (rel) => {
  try { await access(path.join(root, 'public', rel)); return true; } catch { return false; }
};
const verified = [];
for (const item of all) {
  if (await exists('' + item.url + 'index.html')) verified.push(item);
}
const usable = verified;

// Prioriza estrenos recientes y mejor valorados, con un cupo por tipo.
const score = (x) => (Number(x.year) >= 2025 ? 30 : 0) + (Number(x.rating) || 0) * 2 + (x.backdrop ? 2 : 0);
const movies = usable.filter((x) => x.type === 'movie').sort((a, b) => score(b) - score(a)).slice(0, 180);
const series = usable.filter((x) => x.type === 'series').sort((a, b) => score(b) - score(a)).slice(0, 90);

// Intercala películas y series para que ambas aparezcan en el feed mezclado.
const mixed = [];
const max = Math.max(movies.length, series.length);
for (let i = 0; i < max; i++) {
  if (movies[2 * i]) mixed.push(movies[2 * i]);
  if (series[i]) mixed.push(series[i]);
  if (movies[2 * i + 1]) mixed.push(movies[2 * i + 1]);
}

const topGenres = (catalog.genresList || [])
  .slice()
  .sort((a, b) => (b.count || 0) - (a.count || 0))
  .slice(0, 12)
  .map((g) => g.name);

await mkdir(outDir, { recursive: true });
await writeFile(
  outPath,
  JSON.stringify({ generatedAt: catalog.meta?.generatedAt || new Date().toISOString(), genres: topGenres, items: mixed }),
  'utf8'
);
console.log(`[mixed-feed] ${mixed.length} títulos (${movies.length} películas, ${series.length} series) -> public/feed/pelis-destacadas.json`);
