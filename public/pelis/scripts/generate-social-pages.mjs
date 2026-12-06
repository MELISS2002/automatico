import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const catalog = JSON.parse(readFileSync(join(ROOT, "data/catalog.json"), "utf8"));
const template = readFileSync(join(ROOT, "index.html"), "utf8");
const origin = process.env.SITE_ORIGIN || "https://automatico.pages.dev";

// Este generador solo produce metas Open Graph/Twitter. Las paginas de detalle
// publicadas llevan ademas JSON-LD, canonical y bloque <noscript> (ver
// generate-detail-pages.mjs), asi que por defecto NO se pisan las existentes:
// solo se crean las que faltan. Con --all se reescriben todas con este formato
// simple (perderias el SEO enriquecido).

const esc = (value) => String(value ?? "")
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#39;");

const truncate = (value, max = 240) => {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trim()}…` : text;
};

const items = [...(catalog.movies || []), ...(catalog.series || [])];
const TODAS = process.argv.includes("--all") || process.env.PELIS_PAGES_ALL === "1";
let saltadas = 0;

for (const item of items) {
  const title = item.title || "UltimoLive";
  const description = truncate(
    item.synopsis || `Ver ${title} online en UltimoLive.`
  );
  const image = item.backdrop || item.poster || `${origin}/social-default.jpg`;
  const type = item.type === "movie" ? "video.movie" : "video.tv_show";
  const url = `${origin}/detalle/${item.type}/${item.slug}/`;
  const folder = join(ROOT, "detalle", item.type, item.slug);

  if (!TODAS && existsSync(join(folder, "index.html"))) {
    saltadas++;
    continue;
  }

  mkdirSync(folder, { recursive: true });

  const socialHead = `
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="UltimoLive">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:url" content="${esc(url)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(image)}">`;

  const page = template
    .replace("<head>", `<head>\n${socialHead}`)
    .replace(
      /<meta name="description" content="[^"]*"\s*\/?>/,
      `<meta name="description" content="${esc(description)}" />`
    )
    .replace(
      /<title>[^<]*<\/title>/,
      `<title>${esc(title)} - UltimoLive</title>`
    );

  writeFileSync(join(folder, "index.html"), page);
}

// Section landing pages (/peliculas/, /series/, ...) so clean-route URLs are
// real files too, not just SPA+pushState.
const SECTIONS = [
  { path: "tendencias", title: "Tendencias", desc: "Películas y series en tendencia en UltimoLive." },
  { path: "peliculas", title: "Películas", desc: "Ver películas online gratis en HD en UltimoLive." },
  { path: "series", title: "Series", desc: "Todas las series con temporadas y episodios en UltimoLive." },
  { path: "episodios", title: "Episodios", desc: "Últimos episodios de tus series en UltimoLive." },
  { path: "animes", title: "Animes", desc: "Animes online gratis en Latino en UltimoLive." },
  { path: "imdb", title: "Ranking IMDb", desc: "Las mejores películas y series según IMDb en UltimoLive." }
];

for (const sec of SECTIONS) {
  const url = `${origin}/${sec.path}/`;
  const folder = join(ROOT, sec.path);
  mkdirSync(folder, { recursive: true });
  const socialHead = `
<meta property="og:type" content="website">
<meta property="og:site_name" content="UltimoLive">
<meta property="og:title" content="${esc(sec.title)} - UltimoLive">
<meta property="og:description" content="${esc(sec.desc)}">
<meta property="og:image" content="${esc(sec.image || `${origin}/social-default.jpg`)}">
<meta property="og:url" content="${esc(url)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(sec.title)} - UltimoLive">
<meta name="twitter:description" content="${esc(sec.desc)}">
<meta name="twitter:image" content="${esc(sec.image || `${origin}/social-default.jpg`)}">`;
  const page = template
    .replace("<head>", `<head>\n${socialHead}`)
    .replace(
      /<meta name="description" content="[^"]*"\s*\/?>/,
      `<meta name="description" content="${esc(sec.desc)}" />`
    )
    .replace(
      /<title>[^<]*<\/title>/,
      `<title>${esc(sec.title)} - UltimoLive</title>`
    );
  writeFileSync(join(folder, "index.html"), page);
}

console.log(`[social-pages] Generated ${items.length - saltadas} detail pages (${saltadas} respetadas) + ${SECTIONS.length} section pages.`);