// UltimoLive - generador de paginas de detalle con SEO enriquecido.
//
// Crea un index.html estatico por cada titulo del catalogo bajo
// public/pelis/detalle/<tipo>/<slug>/ con:
//   - metas Open Graph / Twitter (para compartir en redes)
//   - JSON-LD Movie / TVSeries, BreadcrumbList y FAQPage
//   - canonical
//   - bloque <noscript> con el contenido para crawlers
//
// Por defecto SOLO escribe las paginas que faltan: las que ya existen se
// respetan tal cual (asi una sincronizacion de catalogo no reescribe 7500
// archivos ni pisa sus metas). Con --all (o PELIS_PAGES_ALL=1) las reescribe
// todas desde la plantilla actual.
//
//   node public/pelis/scripts/generate-detail-pages.mjs            # solo faltantes
//   node public/pelis/scripts/generate-detail-pages.mjs --all       # todas
//   SITE_ORIGIN=https://automatico.pages.dev node ...               # dominio de las URLs

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const origin = (process.env.SITE_ORIGIN || "https://automatico.pages.dev").replace(/\/+$/, "");
const TODAS = process.argv.includes("--all") || process.env.PELIS_PAGES_ALL === "1";

const catalog = JSON.parse(readFileSync(join(ROOT, "data/catalog.json"), "utf8"));
const template = readFileSync(join(ROOT, "index.html"), "utf8");

const generoNombre = (id) => {
  const g = (catalog.genresList || []).find((x) => String(x.id) === String(id));
  return g ? g.name : String(id);
};

// Escapado de texto visible (apostrofe como &#x27;, igual que las paginas ya
// publicadas).
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");

const truncate = (v, max = 240) => {
  const t = String(v || "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trim()}…` : t;
};

// JSON con separadores estilo json.dumps de Python (", " y ": "), que es el
// formato que ya usan las paginas publicadas.
const ld = (v) => {
  if (v === null || v === undefined) return "null";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `[${v.map(ld).join(", ")}]`;
  return `{${Object.entries(v)
    .filter(([, val]) => val !== undefined)
    .map(([k, val]) => `${JSON.stringify(k)}: ${ld(val)}`)
    .join(", ")}}`;
};

// 6 titulos "relacionados" estables por slug (los originales eran aleatorios).
function relacionados(slug) {
  const movies = catalog.movies || [];
  if (!movies.length) return [];
  const base = parseInt(createHash("md5").update(String(slug)).digest("hex").slice(0, 8), 16);
  const out = [];
  const vistos = new Set([slug]);
  for (let i = 0; out.length < 6 && i < 40; i++) {
    const it = movies[(base + i * 977) % movies.length];
    if (!it || vistos.has(it.slug)) continue;
    vistos.add(it.slug);
    out.push(it);
  }
  return out;
}

function rating(item) {
  const valor = item.tmdbRating || item.rating || 0;
  const votos = item.tmdbVotes || item.imdbVotes || 0;
  return valor ? { valor, votos } : null;
}

const porTipo = {
  movie: {
    tipoLd: "Movie",
    seccion: "Películas",
    seccionUrl: `${origin}/peliculas`,
    verMas: "Ver más Películas",
    verMasUrl: "/peliculas",
  },
  series: {
    tipoLd: "TVSeries",
    seccion: "Series",
    seccionUrl: `${origin}/series`,
    verMas: "Ver más Series",
    verMasUrl: "/series",
  },
};

function construir(item) {
  const t = porTipo[item.type] || porTipo.movie;
  const titulo = item.title || "UltimoLive";
  const descripcion = truncate(item.synopsis || `Ver ${titulo} online en UltimoLive.`);
  const descLarga = String(item.synopsis || descripcion).trim();
  const imagen = item.backdrop || item.poster || `${origin}/social-default.jpg`;
  const url = `${origin}/detalle/${item.type}/${item.slug}/`;
  const generos = (item.genres || []).map(generoNombre);
  const directores = (item.director || []).map((d) => d.name).filter(Boolean);
  const reparto = (item.cast || []).map((c) => c.name).filter(Boolean);
  const calif = rating(item);

  const socialHead = `
<meta property="og:type" content="${item.type === "movie" ? "video.movie" : "video.tv_show"}">
<meta property="og:site_name" content="UltimoLive">
<meta property="og:title" content="${esc(titulo)}">
<meta property="og:description" content="${esc(descripcion)}">
<meta property="og:image" content="${esc(imagen)}">
<meta property="og:url" content="${esc(url)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(titulo)}">
<meta name="twitter:description" content="${esc(descripcion)}">
<meta name="twitter:image" content="${esc(imagen)}">`;

  const ficha = {
    "@context": "https://schema.org",
    "@type": t.tipoLd,
    name: titulo,
    description: descLarga,
    image: imagen,
    url,
    datePublished: String(item.year || ""),
  };
  if (item.type === "movie" && directores.length) {
    ficha.director = directores.map((n) => ({ "@type": "Person", name: n }));
  }
  if (reparto.length) {
    ficha.actor = reparto.slice(0, 8).map((n) => ({ "@type": "Person", name: n }));
  }
  if (generos.length) ficha.genre = generos;
  if (calif) {
    ficha.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: calif.valor,
      ratingCount: calif.votos,
      bestRating: 10,
      worstRating: 0,
    };
  }

  const migas = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Inicio", item: `${origin}/` },
      { "@type": "ListItem", position: 2, name: t.seccion, item: t.seccionUrl },
      { "@type": "ListItem", position: 3, name: titulo, item: url },
    ],
  };

  const preguntas = [
    {
      pregunta: `¿De qué trata ${titulo}?`,
      respuesta: descLarga,
    },
  ];
  if (item.type === "movie" && directores.length) {
    preguntas.push({
      pregunta: `¿Quién dirige ${titulo}?`,
      respuesta: `${titulo} es dirigida por ${directores.join(", ")}.`,
    });
  }
  preguntas.push({
    pregunta: `¿En qué año se estrenó ${titulo}?`,
    respuesta: `${titulo} se estrenó en ${item.year}.`,
  });
  if (generos.length) {
    preguntas.push({
      pregunta: `¿Qué género es ${titulo}?`,
      respuesta: `${titulo} pertenece a los géneros: ${generos.join(", ")}.`,
    });
  }
  if (calif) {
    preguntas.push({
      pregunta: `¿Qué calificación tiene ${titulo}?`,
      respuesta: `${titulo} tiene una calificación de ${calif.valor} sobre 10.`,
    });
  }
  preguntas.push({
    pregunta: `¿Dónde ver ${titulo} online?`,
    respuesta: `Puedes ver ${titulo} en UltimoLive: ${url}`,
  });

  const faq = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: preguntas.map((p) => ({
      "@type": "Question",
      name: p.pregunta,
      acceptedAnswer: { "@type": "Answer", text: p.respuesta },
    })),
  };

  const headExtra =
    `<script type="application/ld+json">${ld(ficha)}</script>` +
    `<script type="application/ld+json">${ld(migas)}</script>` +
    `<link rel="canonical" href="${esc(url)}" />` +
    `<script type="application/ld+json">${ld(faq)}</script></head>`;

  const fichaTexto = `${esc(titulo)}`;
  const parrafoDirector =
    `<p><strong>Director:</strong> ${esc(directores.join(", ") || "N/D")} · ` +
    `<strong>Año:</strong> ${esc(item.year || "N/D")} · ` +
    `<strong>Géneros:</strong> ${esc(generos.join(", ") || "N/D")}</p>`;
  const parrafoReparto = reparto.length
    ? `<p><strong>Reparto:</strong> ${esc(reparto.slice(0, 6).join(", "))}</p>`
    : "";
  const enlaces = relacionados(item.slug)
    .map((r) => `<a href="/detalle/${r.type}/${r.slug}/">${esc(r.title)}</a>`)
    .join(" · ");

  const noscript =
    `<noscript class="seo-static-noscript">\n<article>\n` +
    `<h1>${fichaTexto}</h1>\n` +
    `<p>${esc(descripcion)}</p>\n` +
    `${parrafoDirector}\n` +
    (parrafoReparto ? `${parrafoReparto}\n` : "") +
    `<p><a href="${t.verMasUrl}">${t.verMas}</a></p>\n` +
    (enlaces ? `<p><strong>También te puede interesar:</strong> ${enlaces}</p>\n` : "") +
    `</article>\n</noscript></body>`;

  return template
    .replace("<head>", `<head>\n${socialHead}`)
    .replace(
      /<meta name="description" content="[^"]*"\s*\/?>/,
      `<meta name="description" content="${esc(descripcion)}" />`
    )
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(titulo)} - UltimoLive</title>`)
    .replace("</head>", headExtra)
    .replace("</body>", noscript);
}

const items = [...(catalog.movies || []), ...(catalog.series || [])];
let creadas = 0;
let saltadas = 0;

for (const item of items) {
  if (!item.slug || !item.type) continue;
  const carpeta = join(ROOT, "detalle", item.type, item.slug);
  const destino = join(carpeta, "index.html");
  if (!TODAS && existsSync(destino)) {
    saltadas++;
    continue;
  }
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(destino, construir(item));
  creadas++;
}

console.log(
  `[detail-pages] ${TODAS ? "regeneradas" : "nuevas"}: ${creadas}, respetadas: ${saltadas} ` +
    `(catalogo: ${items.length}, origen: ${origin})`
);
