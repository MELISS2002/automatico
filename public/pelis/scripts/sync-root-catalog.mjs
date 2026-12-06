// UltimoLive - sincronizacion del catalogo con la RAIZ.
//
// La raiz es el sitio que manda (por defecto https://pelislatinohd.pages.dev):
// su data/catalog.json es el catalogo canonico. Este script lo descarga, lo
// normaliza al formato que consume este sitio (embeddedId/externalId + URLs de
// reproductor vidsrc en los episodios), lo deja en public/pelis/data/catalog.json
// y anota una huella del contenido en data/source-state.json.
//
// Solo escribe cuando el CONTENIDO cambia de verdad (no por un generatedAt
// nuevo), de modo que se puede ejecutar cada pocas horas sin generar commits
// vacios. Uso:
//
//   node public/pelis/scripts/sync-root-catalog.mjs            # sincroniza
//   PELIS_SOURCE=https://otra-raiz/data/catalog.json node ...  # otra raiz
//   PELIS_FORCE=1 node ...                                     # reescribe igual
//
// En GitHub Actions exporta `changed=true|false` a $GITHUB_OUTPUT para que el
// workflow decida si regenera las paginas de detalle y hace commit.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url)); // .../public/pelis
const DATA = path.join(ROOT, "data");
const CATALOG_PATH = path.join(DATA, "catalog.json");
const STATE_PATH = path.join(DATA, "source-state.json");
const SOURCE = process.env.PELIS_SOURCE || "https://pelislatinohd.pages.dev/data/catalog.json";
const FORCE = process.env.PELIS_FORCE === "1" || process.argv.includes("--force");

const IDIOMA = "es";
const log = (...a) => console.log("[sync-root]", ...a);

function setOutput(changed) {
  const out = process.env.GITHUB_OUTPUT;
  if (!out) return;
  try {
    writeFileSync(out, `changed=${changed ? "true" : "false"}\n`, { flag: "a" });
  } catch (e) {
    log("no se pudo escribir GITHUB_OUTPUT:", e.message);
  }
}

// ---- descarga con reintentos -------------------------------------------------
async function descargar(url, intentos = 3) {
  let ultimo;
  for (let i = 1; i <= intentos; i++) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; UltimoLiveBot/1.0)",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      ultimo = e;
      log(`intento ${i}/${intentos} fallo: ${e.message}`);
      if (i < intentos) await new Promise((r) => setTimeout(r, 3000 * i));
    }
  }
  throw new Error(`no se pudo descargar la raiz (${url}): ${ultimo && ultimo.message}`);
}

// ---- normalizacion ----------------------------------------------------------
const esImdb = (v) => /^tt\d+$/i.test(String(v || "").trim());
const esTmdb = (v) => /^\d+$/.test(String(v || "").trim());

function urlPelicula(imdb) {
  return `https://vidsrc.sh/embed/movie?imdb=${encodeURIComponent(imdb)}&ds_lang=${IDIOMA}`;
}

function urlEpisodio(tmdb, temporada, episodio) {
  return (
    `https://vidsrc.sh/embed/tv?tmdb=${encodeURIComponent(tmdb)}` +
    `&season=${encodeURIComponent(temporada)}` +
    `&episode=${encodeURIComponent(episodio)}&ds_lang=${IDIOMA}`
  );
}

// Deja cada titulo con externalId y embeddedId coherentes (la app y el scraper
// viejo leen campos distintos) y los episodios con su `embedded` de vidsrc.
function normalizarPelicula(item) {
  const imdb = esImdb(item.externalId) ? item.externalId : esImdb(item.embeddedId) ? item.embeddedId : "";
  const out = { ...item, type: "movie" };
  if (imdb) {
    out.externalId = imdb;
    out.embeddedId = imdb;
  } else {
    if (item.embeddedId && !out.externalId) out.externalId = item.embeddedId;
    if (item.externalId && !out.embeddedId) out.embeddedId = item.externalId;
  }
  return out;
}

function normalizarSerie(item) {
  const candidato = [item.externalId, item.embeddedId, item.tmdb].find(esTmdb) || "";
  const out = { ...item, type: "series" };
  if (candidato) {
    out.externalId = candidato;
    out.embeddedId = candidato;
    if (!out.tmdb) out.tmdb = candidato;
  }
  if (Array.isArray(item.episodes)) {
    out.episodes = item.episodes.map((ep) => {
      const temporada = ep.season ?? ep.temporada ?? 1;
      const episodio = ep.episode ?? ep.episodio ?? 1;
      const embedded = candidato ? urlEpisodio(candidato, temporada, episodio) : ep.embedded;
      return embedded && embedded !== ep.embedded ? { ...ep, embedded } : { ...ep };
    });
    out.episodesCount = out.episodes.length;
  }
  return out;
}

function normalizarCatalogo(bruto) {
  const movies = (bruto.movies || []).map(normalizarPelicula);
  const series = (bruto.series || []).map(normalizarSerie);

  if (movies.length < 100 || series.length < 10) {
    throw new Error(
      `catalogo de la raiz sospechoso: ${movies.length} peliculas / ${series.length} series (se aborta para no romper el sitio)`
    );
  }
  const conImdb = movies.filter((m) => esImdb(m.externalId)).length;
  if (conImdb / movies.length < 0.5) {
    throw new Error(
      `solo ${conImdb}/${movies.length} peliculas traen id IMDb; el formato de la raiz cambio y los reproductores dejarian de funcionar`
    );
  }

  const metaRaiz = bruto.meta || {};
  const episodios = series.reduce((n, s) => n + (s.episodes ? s.episodes.length : 0), 0);

  return {
    meta: {
      title: "UltimoLive",
      base: metaRaiz.base || "",
      generatedAt: new Date().toISOString(),
      source: SOURCE,
      sourceGeneratedAt: metaRaiz.generatedAt || "",
      total: { movies: movies.length, series: series.length, episodes: episodios },
      playerSources: "data/servers.json",
    },
    movies,
    series,
    genres: bruto.genres || {},
    genresList: bruto.genresList || [],
    countries: bruto.countries || {},
    countriesList: bruto.countriesList || [],
    tags: bruto.tags || {},
    recentEpisodes: bruto.recentEpisodes || [],
  };
}

// Huella del CONTENIDO (sin meta, que cambia de forma inevitable).
function huella(cat) {
  return createHash("sha256")
    .update(JSON.stringify({ m: cat.movies, s: cat.series, r: cat.recentEpisodes }))
    .digest("hex");
}

function leerJson(p) {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}

function contarPaginasDetalle(cat) {
  let n = 0;
  for (const it of [...cat.movies, ...cat.series]) {
    if (existsSync(path.join(ROOT, "detalle", it.type, it.slug, "index.html"))) n++;
  }
  return n;
}

// ---- main -------------------------------------------------------------------
async function main() {
  log(`raiz: ${SOURCE}`);
  const texto = await descargar(SOURCE);

  let bruto;
  try {
    bruto = JSON.parse(texto);
  } catch (e) {
    throw new Error(`la raiz no devolvio JSON valido: ${e.message}`);
  }

  const cat = normalizarCatalogo(bruto);
  const nuevaHuella = huella(cat);
  const estado = leerJson(STATE_PATH);
  const actual = leerJson(CATALOG_PATH);

  log(
    `raiz: ${cat.movies.length} peliculas, ${cat.series.length} series, ` +
      `${cat.meta.total.episodes} episodios (generado ${cat.meta.sourceGeneratedAt || "?"})`
  );

  if (!FORCE && estado && estado.contentHash === nuevaHuella && actual) {
    log(`sin cambios de contenido (huella ${nuevaHuella.slice(0, 12)}); no se toca nada`);
    setOutput(false);
    return;
  }

  // Resumen util del diff contra lo que ya habia.
  if (actual) {
    const slugsAntes = new Set([...actual.movies, ...actual.series].map((i) => `${i.type}/${i.slug}`));
    const slugsAhora = new Set([...cat.movies, ...cat.series].map((i) => `${i.type}/${i.slug}`));
    const nuevos = [...slugsAhora].filter((s) => !slugsAntes.has(s));
    const fuera = [...slugsAntes].filter((s) => !slugsAhora.has(s));
    log(
      `antes: ${actual.movies.length} peliculas / ${actual.series.length} series | ` +
        `nuevos: ${nuevos.length}, fuera: ${fuera.length}`
    );
    if (nuevos.length) log(`  + ${nuevos.slice(0, 5).join(", ")}${nuevos.length > 5 ? " ..." : ""}`);
    if (fuera.length) log(`  - ${fuera.slice(0, 5).join(", ")}${fuera.length > 5 ? " ..." : ""}`);
  }

  mkdirSync(DATA, { recursive: true });
  writeFileSync(CATALOG_PATH, JSON.stringify(cat));

  mkdirSync(path.join(DATA, "meta"), { recursive: true });
  writeFileSync(path.join(DATA, "meta", "genres.json"), JSON.stringify(cat.genres));
  writeFileSync(path.join(DATA, "meta", "countries.json"), JSON.stringify(cat.countries));

  writeFileSync(
    STATE_PATH,
    JSON.stringify(
      {
        source: SOURCE,
        sourceGeneratedAt: cat.meta.sourceGeneratedAt,
        contentHash: nuevaHuella,
        syncedAt: cat.meta.generatedAt,
        total: cat.meta.total,
      },
      null,
      2
    ) + "\n"
  );

  const paginas = contarPaginasDetalle(cat);
  log(
    `catalogo escrito (${(JSON.stringify(cat).length / 1048576).toFixed(1)} MB); ` +
      `paginas de detalle existentes: ${paginas}/${cat.movies.length + cat.series.length}`
  );
  log(`huella ${nuevaHuella.slice(0, 12)} guardada en data/source-state.json`);
  setOutput(true);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("[sync-root] ERROR:", e.message);
    setOutput(false);
    process.exit(1);
  });
