// UltimoLive clone - static SPA (hash router)
// Replicates the real site: home slider + modules, paginated listings,
// genre/country/tag pages, series episodes, inline players, responsive menus.

const PER_PAGE = 28;              // items per listing page (grid)
const HOME_ITEMS = 14;            // per home module
const SLIDER_ITEMS = 10;          // recommendation slides

// ------------- Selector de servidores de ev.pelislatinohd.com -------------
// Todo se resuelve con los ids que el catÃ¡logo YA trae, asÃ­ que no se hace
// ninguna peticiÃ³n de red para montar el selector.

// Contexto de un tÃ­tulo del catÃ¡logo.
// TambiÃ©n se guardan imdb y tmdb: los usan los reproductores directos de
// ev.pelislatinohd.com, que se resuelven con ellos.
function cvCtx(item) {
  if (!item || !item.slug) return null;
  // En el catÃ¡logo las pelÃ­culas llevan IMDb (ttâ€¦) y las series TMDB, pero las
  // dos usan el campo externalId. Se normaliza aquÃ­ para no acabar con un
  // nÃºmero donde deberÃ­a ir un ttâ€¦ (el respaldo lo exige para funcionar).
  const ext = String(item.externalId || "").trim();
  const ids = {
    imdb: /^tt\d+$/i.test(ext) ? ext : "",
    tmdb: item.tmdb || (/^\d+$/.test(ext) ? ext : ""),
  };
  if (item.type === "series") {
    return {
      slug: item.slug,
      tipo: "series",
      temporada: item.temporada || 1,
      episodio: item.episodio || 1,
      ...ids,
      ...playerCtx(item),
    };
  }
  return { slug: item.slug, tipo: "movie", ...ids, ...playerCtx(item) };
}

// Reproductor propio de la fuente (PeliCineHD): el id y el embed pÃºblico que
// devuelve su envoltorio (voe, filemoon, streamwish...), nunca la URL del vÃ­deo.
function playerCtx(item) {
  const p = item && item.player;
  if (!p || !p.trid) return {};
  return {
    trid: p.trid,
    trtype: p.trtype || 1,
    trembed: p.trembed || 0,
    embed: p.embed || "",
    server: p.server || "",
  };
}

// Atributos data-* del botÃ³n que abre el selector de servidores.
function cvAttrs(ctx, nombre) {
  if (!ctx) return "";
  return [
    `data-cv-slug="${esc(ctx.slug)}"`,
    `data-cv-tipo="${esc(ctx.tipo || "movie")}"`,
    ctx.temporada != null ? `data-cv-temporada="${esc(ctx.temporada)}"` : "",
    ctx.episodio != null ? `data-cv-episodio="${esc(ctx.episodio)}"` : "",
    // Los ids viajan en el botÃ³n para que el respaldo de ev.pelislatinohd.com
    // funcione tambiÃ©n desde las tarjetas de episodios y de portada.
    ctx.imdb ? `data-cv-imdb="${esc(ctx.imdb)}"` : "",
    ctx.tmdb ? `data-cv-tmdb="${esc(ctx.tmdb)}"` : "",
    ctx.trid ? `data-cv-trid="${esc(ctx.trid)}"` : "",
    ctx.trid ? `data-cv-trtype="${esc(ctx.trtype || 1)}"` : "",
    ctx.trid ? `data-cv-trembed="${esc(ctx.trembed || 0)}"` : "",
    ctx.embed ? `data-cv-embed="${esc(ctx.embed)}"` : "",
    ctx.server ? `data-cv-server="${esc(ctx.server)}"` : "",
    nombre ? `data-cv-nombre="${esc(nombre)}"` : "",
  ].filter(Boolean).join(" ");
}

// Selector de servidores abierto. Se guarda para poder cambiar de pestaÃ±a de
// idioma sin volver a bajarse la pÃ¡gina.
let cvEstado = null;

// Pinta las pestaÃ±as de idioma y los servidores del idioma activo.
function cvPintar(wrap, grupos, nombre) {
  const activo = cvEstado.idioma || (grupos[0] && grupos[0].idioma);
  cvEstado.idioma = activo;
  const grupo = grupos.find((g) => g.idioma === activo) || grupos[0];

  const tabs = grupos
    .map((g) => `<button type="button" class="cv-tab${g.idioma === activo ? " activo" : ""}" data-cv-idioma="${esc(g.idioma)}">${esc(g.idioma)}</button>`)
    .join("");

  const servidores = grupo.servidores
    .map((s) =>
      s.externo
        ? `<a class="cv-srv" href="${esc(s.url)}" target="_blank" rel="noopener" data-cv-nombre="${esc(nombre + " Â· " + s.nombre)}"><span class="cv-play">&#9654;</span>${esc(s.nombre)}</a>`
        : `<button type="button" class="cv-srv" data-cv-url="${esc(s.url)}" data-cv-nombre="${esc(nombre + " Â· " + s.nombre)}"><span class="cv-play">&#9654;</span>${esc(s.nombre)}</button>`
    )
    .join("");

  wrap.innerHTML = `
    <div class="cv-caja">
      <div class="cv-idiomas">${tabs}</div>
      <div class="cv-servidores">${servidores}</div>
    </div>`;
}

// Reproductores directos de ev.pelislatinohd.com. VAN PRIMERO.
//
// El reproductor pÃºblico de ese sitio acaba publicando estos dos embeds, y los
// dos se construyen con el id que el catÃ¡logo YA trae: no se hace NINGUNA
// peticiÃ³n de red, asÃ­ que no pueden fallar por culpa de un servidor caÃ­do ni
// por rate-limiting. Son siempre la primera opciÃ³n.
//
// Comprobado en vivo (2026-11-03) contra tÃ­tulos reales:
//   - vidsrc.sh  â†’ 200 con pÃ¡gina propia, en pelÃ­cula Y en episodio.
//                  PelÃ­culas por IMDb, episodios por TMDB: en el catÃ¡logo las
//                  pelÃ­culas llevan IMDb (externalId = ttâ€¦) y las series TMDB.
//   - embed69    â†’ 200 con el tÃ­tulo correcto, PERO SOLO en pelÃ­cula. Con
//                  series devuelve {"error":"No folders found"}.
//
// Devuelve una lista de {nombre, url}, o vacÃ­a si no hay con quÃ©.
function cvDirectos(ctx) {
  if (!ctx) return [];
  const imdb = String(ctx.imdb || "").trim();
  const tmdb = String(ctx.tmdb || "").trim();
  const esEpisodio = ctx.tipo === "series" && ctx.temporada != null && ctx.episodio != null;
  const salida = [];

  // Reproductor real de PeliCineHD (embed directo: voe, filemoon, streamwish...).
  // Va primero porque vidsrc/embed69 no tienen muchos tÃ­tulos nuevos y este
  // sÃ­ se puede incrustar. El envoltorio de pelicinehd.com NO se puede
  // incrustar (Cloudflare 403 a iframes de otro dominio), asÃ­ que queda como
  // enlace de respaldo en pestaÃ±a nueva.
  if (ctx.embed) {
    salida.push({
      nombre: ctx.server ? `PeliCineHD Â· ${ctx.server}` : "PeliCineHD",
      url: ctx.embed,
    });
  }
  if (ctx.trid) {
    salida.push({
      nombre: "PeliCineHD (pestaÃ±a nueva)",
      externo: true,
      url:
        `https://pelicinehd.com/?trembed=${encodeURIComponent(ctx.trembed || 0)}` +
        `&trid=${encodeURIComponent(ctx.trid)}` +
        `&trtype=${encodeURIComponent(ctx.trtype || 1)}`,
    });
  }

  if (esEpisodio) {
    if (/^\d+$/.test(tmdb)) {
      salida.push({
        nombre: "VidSrc (EspaÃ±ol)",
        url: `https://vidsrc.sh/embed/tv?tmdb=${encodeURIComponent(tmdb)}` +
             `&season=${encodeURIComponent(ctx.temporada)}` +
             `&episode=${encodeURIComponent(ctx.episodio)}&ds_lang=es`,
      });
    }
    return numerarServidores(salida);
  }

  if (/^tt\d+$/.test(imdb)) {
    // Embed69 cubre casi todo el catÃ¡logo (96% en muestra) y no falla en
    // tÃ­tulos recientes donde vidsrc devuelve 404, asÃ­ que va antes.
    salida.push({
      nombre: "Embed69",
      url: `https://embed69.org/f/${encodeURIComponent(imdb)}/`,
    });
    salida.push({
      nombre: "VidSrc (EspaÃ±ol)",
      url: `https://vidsrc.sh/embed/movie?imdb=${encodeURIComponent(imdb)}&ds_lang=es`,
    });
  }
  return numerarServidores(salida);
}

// Nombres neutros y numerados: "Servidor 1", "Servidor 2 (pestaÃ±a nueva)"...
function numerarServidores(lista) {
  return lista.map((s, i) => ({
    ...s,
    nombre: `Servidor ${i + 1}${s.externo ? " (pestaÃ±a nueva)" : ""}`,
  }));
}

// Abre el selector de servidores de ev.pelislatinohd.com.
//
// Los embeds se pintan al instante porque se construyen con los ids del
// catÃ¡logo: cero peticiones de red, asÃ­ que no dependen de que ningÃºn servidor
// estÃ© en lÃ­nea ni del rate-limiting.
function cvAbrir(wrap, ctx, nombre) {
  if (!wrap || !ctx || !ctx.slug) return;
  wrap.classList.add("active");

  const directos = cvDirectos(ctx);
  if (!directos.length) {
    wrap.innerHTML = `<div class="cv-caja"><p class="cv-nota cv-error">Este tÃ­tulo no tiene identificadores para los reproductores.</p></div>`;
    return;
  }
  const grupos = [{ idioma: "EspaÃ±ol", servidores: directos }];
  cvEstado = { wrap, ctx, nombre: nombre || "", grupos, idioma: "EspaÃ±ol", directos };
  cvPintar(wrap, grupos, nombre || "");
}

// Pone un servidor concreto en el iframe.
function cvReproducir(wrap, url, nombre) {
  if (!wrap || !url) return;
  wrap.classList.add("active");
  wrap.innerHTML = `<iframe src="${esc(url)}" allowfullscreen scrolling="no" frameborder="0" allow="autoplay; encrypted-media; picture-in-picture" title="${esc(nombre || "")}"></iframe>`;
  if (nombre) wrap.setAttribute("data-name", nombre);
  wrap.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// [player-sources:start]
// Funciones puras (sin DOM); tambiÃ©n las usa scripts/check-player-sources.mjs.
function playerValues(ctx) {
  const c = ctx || {};
  const text = (v) => String(v == null ? "" : v).trim();
  const enc = (v) => encodeURIComponent(text(v));
  const type = text(c.type) === "series" ? "series" : "movie";
  const query = enc([text(c.title), text(c.year)].filter(Boolean).join(" ")).replace(/%20/g, "+");
  return {
    type: enc(type),
    media: enc(type === "series" ? "tv" : "movie"),
    title: enc(c.title),
    query,
    year: enc(c.year),
    tmdb: enc(c.tmdb),
    imdb: enc(c.imdb),
    slug: enc(c.slug),
    season: enc(c.season),
    episode: enc(c.episode),
    trailerKey: enc(c.trailerKey),
    episodeLabel: enc(c.season && c.episode ? `T${text(c.season)}E${text(c.episode)}` : ""),
  };
}

function playerFill(template, values) {
  if (!template) return null;
  let missing = false;
  const out = String(template).replace(/\{([a-zA-Z]+)\}/g, (m, key) => {
    const val = values[key];
    if (!val) { missing = true; return ""; }
    return val;
  });
  return missing ? null : out;
}

// Resuelve data/servers.json para un tÃ­tulo. Una fuente puede ser:
//   kind "embed"   â†’ URL que se incrusta tal cual en un iframe
//   kind "link"    â†’ enlace externo (trÃ¡iler, fichasâ€¦)
function resolvePlayerSources(config, ctx) {
  const cfg = config || {};
  const type = ctx && ctx.type === "series" ? "series" : "movie";
  const values = playerValues(ctx);
  const isEpisode = Boolean(values.season && values.episode);
  const result = { embeds: [], links: [], providers: [] };
  const byOrder = (a, b) => a.order - b.order;

  for (const src of cfg.sources || []) {
    if (!src || src.enabled === false) continue;
    const applies = Array.isArray(src.appliesTo) && src.appliesTo.length ? src.appliesTo : ["movie", "series"];
    if (!applies.includes(type)) continue;
    const template = isEpisode && src.episodeUrl ? src.episodeUrl : src.url;
    const url = playerFill(template, values);
    if (!url) continue;
    const entry = {
      id: src.id,
      name: src.name || src.id,
      icon: src.icon || "",
      url,
      primary: Boolean(src.primary),
      order: Number(src.order) || 100,
    };
    (src.kind === "embed" ? result.embeds : result.links).push(entry);
  }

  for (const p of cfg.providers || []) {
    if (!p || p.enabled === false) continue;
    const url = playerFill(p.url, values);
    if (url) result.providers.push({ id: p.id, name: p.name || p.id, url, order: Number(p.order) || 100 });
  }

  result.embeds.sort(byOrder);
  result.links.sort(byOrder);
  result.providers.sort(byOrder);
  return result;
}
// [player-sources:end]

const el = (html) => {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstChild;
};
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ------------- Google Ad Manager (GPT) grid helpers -------------
const gamBoxHTML = () => '<div class="item ad-in-grid ad-box" id="div-gpt-ad-sidebar"></div>';
const ad468x60Home = '<div class="ad-slot ad-desktop-only" id="div-gpt-ad-468x60"></div>';
const ad160x600Home = '<div class="ad-slot ad-desktop-only" id="div-gpt-ad-160x600"></div>';
const ad160x300Detail = '<div class="ad-slot ad-desktop-only" id="div-gpt-ad-160x300"></div>';
const adMount = () => {};
function withGridAds(cards) {
  const n = cards.length;
  if (!n) return "";
  const ads = [gamBoxHTML()];
  if (n < 4) return cards.concat(ads).join("");
  const min = 1;
  const max = n - 1;
  const p = min + Math.floor(Math.random() * (max - min));
  const out = cards.slice();
  out.splice(p, 0, ads[0]);
  return out.join("");
}

let CATALOG = { movies: [], series: [], genres: {}, countries: {}, genresList: [], countriesList: [], tags: {}, recentEpisodes: [], meta: {} };
let loaded = false;

const root = document.getElementById("main-content");
const header = document.querySelector("header.main");

function getRouteParts() {
  // Admite temporalmente los enlaces antiguos con hash.
  // Cuando todos los enlaces hayan sido migrados, se puede eliminar el fallback.
  const cleanPath = window.location.pathname
    .replace(/^\/+|\/+$/g, "");

  let parts = cleanPath ? cleanPath.split("/").filter(Boolean) : window.location.hash
    .replace(/^#\/?/, "")
    .split("/")
    .filter(Boolean);

  // En el despliegue integrado la seccion vive bajo /pelis/: se descarta el
  // prefijo para que el router resuelva las rutas internas correctamente.
  if (parts.length && parts[0] === "pelis") parts = parts.slice(1);

  return parts;
}

const PELIS_BASE = /^\/pelis(\/|$)/.test(window.location.pathname) ? "/pelis" : "";

function routeUrl(path) {
  return `${PELIS_BASE}/${String(path).replace(/^\/+/, "")}`;
}

async function loadData() {
  if (loaded) return;
  try {
    const res = await fetch("data/catalog.json");
    CATALOG = await res.json();
    loaded = true;
  } catch (e) {
    root.innerHTML = `<div class="empty">No se pudo cargar el catÃ¡logo (data/catalog.json).<br>Ejecuta primero: <code>node scraper/scrape.mjs</code></div>`;
  }
}

// ------------- helpers -------------
const allItems = () => [...CATALOG.movies, ...CATALOG.series];
const genreName = (id) => CATALOG.genres[id] || "";
const countryName = (id) => CATALOG.countries[id] || "";
const genreSlug = (id) => {
  const g = (CATALOG.genresList || []).find((x) => String(x.id) === String(id));
  return g ? g.slug : null;
};
const countrySlug = (id) => {
  const c = (CATALOG.countriesList || []).find((x) => String(x.id) === String(id));
  return c ? c.slug : null;
};
const countrySlugByName = (name) => {
  const c = (CATALOG.countriesList || []).find((x) => x.name.toLowerCase() === String(name || "").toLowerCase());
  return c ? c.slug : null;
};

function findBySlug(type, slug) {
  const list = type === "movie" ? CATALOG.movies : CATALOG.series;
  return list.find((x) => x.slug === slug) || null;
}

function resolveSlugs(slugs, type) {
  // slugs may include japanese-encoded or unmatched ones; match by exact slug
  const found = [];
  const seen = new Set();
  const list = type ? (type === "movie" ? CATALOG.movies : CATALOG.series) : allItems();
  const map = new Map(list.map((x) => [x.slug, x]));
  for (const s of slugs) {
    const item = map.get(s);
    if (item && !seen.has(item.slug)) { seen.add(item.slug); found.push(item); }
  }
  return found;
}

// ------------- UI renderers -------------
function card(item, featured) {
  const typeLabel = item.type === "movie" ? "Pel?cula" : "Serie";
  const href = routeUrl(`detalle/${item.type}/${item.slug}/`);
  const img = item.backdrop || item.poster || "";
  const year = item.year ? `<span>${esc(item.year)}</span>` : "";
  const rating = item.rating > 0 ? `<span class="rating-star">? ${Number(item.rating).toFixed(1)}</span>` : "";
  const genres = (item.genres || []).map(genreName).filter(Boolean).slice(0, 3);
  const synopsis = esc((item.synopsis || "").slice(0, featured ? 180 : 120) + ((item.synopsis || "").length > (featured ? 180 : 120) ? "?" : ""));
  return `
  <li class="post-card ${featured ? "post-card--featured" : ""}">
    <a class="post-card__link" href="${href}">
      <img class="post-card__cover" src="${esc(img)}" alt="${esc(item.title)}" loading="lazy" onerror="this.style.display='none'">
      <div class="post-card__body">
        <div class="post-card__meta">
          <span class="badge badge--type">${typeLabel}</span>
          ${year}
          ${rating ? `<span aria-hidden="true">?</span>${rating}` : ""}
        </div>
        <h3>${esc(item.title)}</h3>
        ${synopsis ? `<p>${synopsis}</p>` : ""}
        <div class="post-card__meta">${genres.map(g => `<span class="tag">${esc(g)}</span>`).join("") || ""}</div>
        <span class="post-card__more">Ver ${typeLabel.toLowerCase()} ?</span>
      </div>
    </a>
  </li>`;
}

function episodeHomeCard(ep) {
  const serie = CATALOG.series.find((s) => s.title.toLowerCase() === String(ep.serie || "").toLowerCase());
  const href = serie ? routeUrl(`detalle/series/${serie.slug}/`) : routeUrl("episodios/");
  const label = `T${ep.season} E${ep.episode}`;
  const img = (serie && (serie.backdrop || serie.poster)) || "";
  return `
  <li class="post-card">
    <a class="post-card__link" href="${href}">
      ${img ? `<img class="post-card__cover" src="${esc(img)}" alt="${esc(ep.serie)}" loading="lazy" onerror="this.style.display='none'">` : ""}
      <div class="post-card__body">
        <div class="post-card__meta"><span class="badge badge--type">Episodio</span><span>${esc(label)}</span></div>
        <h3>${esc(ep.serie)}</h3>
        <p>${esc(ep.title || "")}</p>
        <span class="post-card__more">Ver serie ?</span>
      </div>
    </a>
  </li>`;
}

function renderModule(title, items, link, icon, ads) {
  const cards = items.map((it) => card(it, false)).join("");
  return `
  <section class="section container home-articles">
    <div class="section__head">
      <h2>${esc(title)}</h2>
      ${link ? `<a href="${link}">Ver todo ?</a>` : ""}
    </div>
    <ul class="post-grid">${cards}</ul>
  </section>`;
}

function renderSlider(title, items) {
  const featured = (items || []).filter((x) => x.backdrop || x.poster).slice(0, 3);
  if (!featured.length) return "";
  const cards = featured.map((it, idx) => card(it, idx === 0)).join("");
  return `
  <section class="section container home-articles">
    <div class="section__head">
      <h2>${esc(title || "Destacados")}</h2>
      <a href="${routeUrl("tendencias")}">Ver tendencias ?</a>
    </div>
    <ul class="post-grid">${cards}</ul>
  </section>`;
}

function initSlider() { /* no-op: slider replaced by featured cards */ }

// ------------- Pagination -------------
function pagination(total, page, base) {
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  if (pages <= 1) return "";
  const p = Math.min(Math.max(1, page), pages);
  const link = (label, href, cls, disabled) => disabled
    ? `<li><span class="${cls||""}">${label}</span></li>`
    : `<li class="${cls||""}"><a href="${href}">${label}</a></li>`;
  let nums = "";
  const start = Math.max(1, p - 2);
  const end = Math.min(pages, p + 2);
  for (let k = start; k <= end; k++) {
    nums += `<li class="${k === p ? "active" : ""}"><a href="${base}/page/${k}/">${k}</a></li>`;
  }
  return `
    <ul class="pagination">
      ${p > 1 ? link("? Anterior", `${base}/page/${p - 1}/`, "prev", false) : ""}
      ${start > 1 ? `<li><a href="${base}/page/1/">1</a></li>${start > 2 ? "<li><span>?</span></li>" : ""}` : ""}
      ${nums}
      ${end < pages ? `${end < pages - 1 ? "<li><span>?</span></li>" : ""}<li><a href="${base}/page/${pages}/">${pages}</a></li>` : ""}
      ${p < pages ? link("Siguiente ?", `${base}/page/${p + 1}/`, "next", false) : ""}
    </ul>`;
}

function paginatedList(items, page, base) {
  const pages = Math.max(1, Math.ceil(items.length / PER_PAGE));
  const p = Math.min(Math.max(1, page), pages);
  const slice = items.slice((p - 1) * PER_PAGE, p * PER_PAGE);
  return `
    <ul class="post-grid">${slice.map((it) => card(it, false)).join("")}</ul>
    ${pagination(items.length, p, base)}
  `;
}


async function route() {
  await loadData();
  const parts = getRouteParts();

  if (!parts.length) return renderHome();

  switch (parts[0]) {
    case "home": return renderHome();
    case "peliculas": return renderMovies(parts[1], parts[2]);
    case "series": return renderListing("Series", CATALOG.series, parts[1], "/series");
    case "episodios": return renderListing("Episodios recientes", (CATALOG.recentEpisodes||[]).map(ep => {
      const serie = CATALOG.series.find(s => (s.title||"").toLowerCase() === String(ep.serie||"").toLowerCase());
      return serie ? { ...serie, _ep: ep } : null;
    }).filter(Boolean), parts[1], "/episodios");
    case "tendencias": return renderTendencias(parts[1]);
    case "imdb": return renderTendencias(parts[1]);
    case "animes": return renderTag("anime", parts[1]);
    case "tag": return parts[1] ? renderTagByName(parts[1], parts[2]) : renderHome();
    case "genero": return parts[1] ? renderGenre(parts[1], parts[2], parts[3]) : renderHome();
    case "pais": return parts[1] ? renderCountry(parts[1], parts[2], parts[3]) : renderHome();
    case "detalle": return parts[1] && parts[2] ? renderDetail(parts[1], parts[2]) : renderHome();
    case "estrenos": return renderEstrenos(parts[1]);
    case "buscar": {
      const qs = window.location.search || "";
      history.replaceState({}, "", PELIS_BASE + "/" + (qs || ""));
      return renderHome();
    }
    default: return renderHome();
  }
}

function renderHome() {
  const params = getQueryParams();
  const qText = (params.q || "").trim();
  const tipo = (params.tipo || "").trim();
  const genero = (params.genero || "").trim();
  const anio = (params.anio || params.year || "").trim();
  const hasFilter = !!(qText || tipo || genero || anio);

  if (hasFilter) {
    return renderBuscar({ basePath: PELIS_BASE + "/", title: "Pel?culas y Series" });
  }

  const movies = CATALOG.movies;
  const series = CATALOG.series;
  const recommended = movies.filter((m) => m.rating >= 7.0).slice(0, 8);
  const latestMovies = movies.slice(0, HOME_ITEMS);
  const latestSeries = series.slice(0, HOME_ITEMS);
  const latestEpisodes = (CATALOG.recentEpisodes || []).slice(0, 6);

  root.innerHTML = `
    <section class="hero">
      <div class="container">
        <p class="hero__eyebrow">Cat?logo en espa?ol</p>
        <h1>Pel?culas y series, <em>para ver hoy.</em></h1>
        <p class="hero__lead">Explora estrenos, tendencias y el cat?logo completo. Elige un t?tulo y mira en el servidor que mejor te funcione.</p>
      </div>
    </section>

    <section class="section container home-articles" id="home-filters">
      <div class="section__head">
        <h2>Buscar en el cat?logo</h2>
        <span class="filters__count"><span>${(CATALOG.movies||[]).length + (CATALOG.series||[]).length}</span> t?tulos</span>
      </div>
      ${buildFilterBlock({ q: "", tipo: "", genero: "", anio: "" }, PELIS_BASE + "/")}
    </section>

    ${renderSlider("Destacados", recommended)}
    ${renderModule("?ltimas pel?culas", latestMovies, routeUrl("peliculas"), "", false)}
    ${renderModule("?ltimas series", latestSeries, routeUrl("series"), "", false)}
    ${latestEpisodes.length ? `
    <section class="section container home-articles">
      <div class="section__head">
        <h2>?ltimos episodios</h2>
        <a href="${routeUrl("episodios")}">Ver todo ?</a>
      </div>
      <ul class="post-grid">${latestEpisodes.map(episodeHomeCard).join("")}</ul>
    </section>` : ""}
  `;
  initSlider();
  adMount();
  bindFilterForm(PELIS_BASE + "/");
}

function renderListing(title, items, pageStr, base) {
  const page = parseInt(pageStr, 10) || 1;
  const total = items.length;
  root.innerHTML = `
    <section class="section container home-articles">
      <div class="section__head">
        <h1>${esc(title)}</h1>
        <span class="filters__count"><span>${total}</span> t?tulos</span>
      </div>
      ${paginatedList(items, page, base)}
    </section>`;
  adMount();
}

function renderMovies(pageStr, letter) {
  const page = parseInt(pageStr, 10) || 1;
  let items = CATALOG.movies;
  let key = "";
  let base = "/peliculas";
  if (letter && /^[a-z]$/.test(letter)) { key = letter; base = `/peliculas/${letter}`; }
  else if (pageStr && /^[a-z]$/.test(pageStr)) { key = pageStr; base = `/peliculas/${key}`; pageStr = null; }
  const lettered = key ? items.filter((x) => String(x.title || "").trim().toLowerCase().startsWith(key)) : items;
  const actualPage = (key && pageStr && /^[a-z]$/.test(pageStr)) ? 1 : page;
  root.innerHTML = `
    <section class="section container home-articles">
      <div class="section__head">
        <h1>Pel?culas</h1>
        <span class="filters__count"><span>${lettered.length}</span> t?tulos${key ? ` ? letra ${esc(key.toUpperCase())}` : ""}</span>
      </div>
      ${alphaIndex(key)}
      ${paginatedList(lettered, actualPage, base)}
    </section>`;
  adMount();
}

function renderTendencias(pageStr) {
  const page = parseInt(pageStr, 10) || 1;
  const items = allItems().filter((x) => x.rating > 0).sort((a, b) => b.rating - a.rating);
  root.innerHTML = `
    <section class="section container home-articles">
      <div class="section__head">
        <h1>Tendencias</h1>
        <span class="filters__count"><span>${items.length}</span> t?tulos</span>
      </div>
      ${paginatedList(items, page, "/tendencias")}
    </section>`;
  adMount();
}

function renderEstrenos(pageStr) {
  const page = parseInt(pageStr, 10) || 1;
  const thisYear = new Date().getFullYear();
  const items = allItems()
    .filter((x) => Number(x.year) >= thisYear - 1)
    .sort((a, b) => (b.year || 0) - (a.year || 0) || String(b.date || "").localeCompare(String(a.date || "")));
  root.innerHTML = `
    <section class="section container home-articles">
      <div class="section__head">
        <h1>Estrenos</h1>
        <span class="filters__count"><span>${items.length}</span> t?tulos</span>
      </div>
      ${paginatedList(items, page, "/estrenos")}
    </section>`;
  adMount();
}

function renderTag(slug, pageStr) {
  const page = parseInt(pageStr, 10) || 1;
  const items = (CATALOG.tags[slug] || []).map((id) => allItems().find((x) => x.id === id)).filter(Boolean);
  root.innerHTML = `
    <section class="section container home-articles">
      <div class="section__head">
        <h1>${esc(slug.charAt(0).toUpperCase() + slug.slice(1))}</h1>
        <span class="filters__count"><span>${items.length}</span> t?tulos</span>
      </div>
      ${items.length ? paginatedList(items, page, `/${slug}s`) : '<div class="empty">No hay contenido todav?a.</div>'}
    </section>`;
  adMount();
}

function renderTagByName(slug, pageStr) {
  const page = parseInt(pageStr, 10) || 1;
  const tag = (CATALOG.tagsList || []).find((t) => t.slug === slug);
  if (!tag) { root.innerHTML = '<section class="section container"><div class="empty">Etiqueta no encontrada.</div></section>'; return; }
  const items = (tag.ids || []).map((id) => allItems().find((x) => x.id === id)).filter(Boolean);
  root.innerHTML = `
    <section class="section container home-articles">
      <div class="section__head">
        <h1>${esc(tag.name)}</h1>
        <span class="filters__count"><span>${items.length}</span> t?tulos</span>
      </div>
      ${items.length ? paginatedList(items, page, `/tag/${slug}`) : '<div class="empty">No hay contenido todav?a.</div>'}
    </section>`;
  adMount();
}

function renderGenre(slug, seg2, seg3) {
  let key = slug;
  let page = parseInt(seg2, 10) || 1;
  if (seg2 === "page") page = parseInt(seg3, 10) || 1;
  const g = (CATALOG.genresList || []).find((x) => x.slug === key || String(x.id) === String(key));
  if (!g) { root.innerHTML = '<section class="section container"><div class="empty">G?nero no encontrado.</div></section>'; return; }
  const items = allItems().filter((x) => (x.genres || []).includes(g.id));
  root.innerHTML = `
    <section class="section container home-articles">
      <div class="section__head">
        <h1>G?nero: ${esc(g.name)}</h1>
        <span class="filters__count"><span>${items.length}</span> t?tulos</span>
      </div>
      ${paginatedList(items, page, `/genero/${g.slug}`)}
    </section>`;
  adMount();
}

function renderCountry(slug, seg2, seg3) {
  let key = slug;
  let page = parseInt(seg2, 10) || 1;
  if (seg2 === "page") page = parseInt(seg3, 10) || 1;
  const c = (CATALOG.countriesList || []).find((x) => x.slug === key || String(x.id) === String(key));
  if (!c) { root.innerHTML = '<section class="section container"><div class="empty">Pa?s no encontrado.</div></section>'; return; }
  const items = allItems().filter((x) => (x.countries || []).includes(c.id));
  root.innerHTML = `
    <section class="section container home-articles">
      <div class="section__head">
        <h1>Pa?s: ${esc(c.name)}</h1>
        <span class="filters__count"><span>${items.length}</span> t?tulos</span>
      </div>
      ${paginatedList(items, page, `/pais/${c.slug}`)}
    </section>`;
  adMount();
}

function renderDetail(type, slug) {
  const item = findBySlug(type, slug);
  if (!item) { root.innerHTML = `<section class="section container"><div class="empty">No se encontr? el t?tulo.</div></section>`; return; }

  const genres = (item.genres || [])
    .map((gid) => ({ name: genreName(gid), slug: genreSlug(gid) }))
    .filter((g) => g.name)
    .map((g) => `<a class="tag" href="${routeUrl(`genero/${encodeURIComponent(g.slug || g.name)}/`)}">${esc(g.name)}</a>`)
    .join("");

  const metaLine = [
    item.year ? `<span>${esc(item.year)}</span>` : "",
    item.runtime ? `<span>${esc(item.runtime)} min</span>` : "",
    item.country ? `<span>${esc(item.country)}</span>` : "",
    item.rating ? `<span class="rating-star">? IMDb ${Number(item.rating).toFixed(1)}</span>` : "",
    item.tmdbRating ? `<span class="rating-star">? TMDb ${Number(item.tmdbRating).toFixed(1)}</span>` : "",
    item.seasons ? `<span>${esc(item.seasons)} temporada${item.seasons > 1 ? "s" : ""}</span>` : "",
    item.episodesCount ? `<span>${esc(item.episodesCount)} episodios</span>` : "",
  ].filter(Boolean).join('<span aria-hidden="true">?</span>');

  const playBtn = item.type === "movie"
    ? `<button class="btn-primary" id="play-main" ${cvAttrs(cvCtx(item), item.title)} data-cv-player="player-${item.slug}">? Reproducir</button>`
    : "";

  const trailerBtn = item.trailer
    ? `<a class="btn-secondary" href="${esc(item.trailer)}" target="_blank" rel="noopener">Ver tr?iler</a>`
    : "";

  const episodeSection = item.type === "series" && item.episodes && item.episodes.length
    ? renderEpisodes(item)
    : "";

  const directorBlock = (item.director && item.director.length)
    ? peopleBlock(item.type === "series" ? "Creador" : "Director", item.director, false)
    : (item.creator && item.creator.length ? peopleBlock("Creador", item.creator, false) : "");

  const castBlock = (item.cast && item.cast.length) ? peopleBlock("Reparto", item.cast, true) : "";
  const keywordsBlock = (item.keywords && item.keywords.length)
    ? `<div class="detail-genres" style="margin-top:.6rem">${item.keywords.slice(0, 10).map((k) => `<span class="tag">${esc(k)}</span>`).join("")}</div>`
    : "";
  const synopsisText = (item.synopsis || "").trim();
  const relatedBlock = renderRelated(item);

  root.innerHTML = `
    <section class="section container detail-hero">
      <a class="back-link" href="javascript:history.back()">? Volver</a>
      <div class="detail-layout">
        <div class="detail-poster">
          <img src="${esc(item.poster)}" alt="${esc(item.title)}" onerror="this.style.display='none'">
        </div>
        <div class="detail-info">
          <p class="hero__eyebrow">${item.type === "movie" ? "Pel?cula" : "Serie"}</p>
          <h1>${esc(item.title)}</h1>
          ${item.originalTitle && item.originalTitle !== item.title ? `<p class="detail-meta" style="margin-top:-.4rem">${esc(item.originalTitle)}</p>` : ""}
          <div class="detail-meta">${metaLine}</div>
          ${synopsisText ? `<p class="detail-synopsis">${esc(synopsisText)}</p>` : ""}
          ${genres ? `<div class="detail-genres">${genres}</div>` : ""}
          <div class="detail-actions">
            ${playBtn}
            ${trailerBtn}
          </div>
          ${keywordsBlock}
        </div>
      </div>

      <div class="player-wrap" id="player-${item.slug}"></div>
      ${item.type === "series" ? `<div class="player-wrap" id="show-player"></div>` : ""}

      ${episodeSection}
      ${directorBlock}
      ${castBlock}
    </section>
    ${relatedBlock}`;

  const btn = root.querySelector("#play-main");
  if (btn) {
    btn.addEventListener("click", () => {
      const wrap = document.getElementById(btn.dataset.cvPlayer);
      if (!wrap) return;
      cvAbrir(wrap, cvCtx(item), item.title);
    });
  }
  bindSeasonAccordion();
  adMount();
}

// Person/people block (Director, Creador, Reparto)
function peopleBlock(title, people, showRoles) {
  const chips = people.slice(0, 12).map((p) => `
    <li class="post-card" style="max-width:220px">
      <div class="post-card__link" style="cursor:default">
        ${p.photo && !String(p.photo).endsWith("/null") ? `<img class="post-card__cover" style="height:220px;aspect-ratio:2/3" src="${esc(p.photo)}" alt="${esc(p.name)}" loading="lazy" onerror="this.style.display='none'"/>` : `<div class="post-card__cover" style="height:120px;display:grid;place-items:center;font-size:1.6rem;color:var(--muted)">${esc((p.name||"?").charAt(0))}</div>`}
        <div class="post-card__body" style="padding:1rem">
          <h3 style="font-size:1rem">${esc(p.name)}</h3>
          ${showRoles && p.role ? `<p>${esc(p.role)}</p>` : ""}
        </div>
      </div>
    </li>`).join("");
  return `<div class="episodes"><h2>${esc(title)}</h2><ul class="post-grid" style="grid-template-columns:repeat(auto-fill,minmax(160px,1fr))">${chips}</ul></div>`;
}

function renderRelated(item) {
  const myGenres = item.genres || [];
  const scored = allItems()
    .filter((x) => x.slug !== item.slug)
    .map((x) => ({ x, overlap: (x.genres || []).filter((g) => myGenres.includes(g)).length }))
    .filter((o) => o.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap || (b.x.rating || 0) - (a.x.rating || 0))
    .slice(0, 8)
    .map((o) => o.x);
  if (!scored.length) return "";
  return `
  <section class="section container home-articles">
    <div class="section__head"><h2>T?tulos similares</h2></div>
    <ul class="post-grid">${scored.map((it) => card(it, false)).join("")}</ul>
  </section>`;
}

function renderEpisodes(show) {
  const bySeason = {};
  for (const ep of show.episodes || []) {
    const s = ep.season || "1";
    (bySeason[s] = bySeason[s] || []).push(ep);
  }
  const seasons = Object.keys(bySeason).map(Number).sort((a, b) => a - b);
  return `
    <div class="episodes">
      <h2>Temporadas y episodios</h2>
      ${seasons.map((s, i) => {
        const eps = bySeason[s].map((ep) => `
          <a class="episode" href="javascript:void(0)" ${cvAttrs(cvCtx({ slug: show.slug, type: "series", temporada: ep.season, episodio: ep.episode, externalId: show.externalId, tmdb: show.tmdb, player: ep.player }), `${show.title} - T${ep.season} E${ep.episode}`)}>
            <span class="num">E${ep.episode}</span>
            <span><strong>T${ep.season} E${ep.episode}</strong> ? ${esc(ep.title || `Episodio ${ep.episode}`)}${ep.date ? ` <span style="color:var(--muted)">(${esc(ep.date)})</span>` : ""}</span>
          </a>`).join("");
        const open = i === 0;
        return `
        <div class="season">
          <div class="se-q season-header ${open ? "open" : ""}">
            <span class="se-title">Temporada ${s}</span>
            <span class="se-o">${open ? "?" : "+"}</span>
          </div>
          <div class="episode-list episodes-list ${open ? "open" : ""}" ${open ? "" : 'style="display:none;"'}>${eps}</div>
        </div>`;
      }).join("")}
    </div>`;
}

function bindSeasonAccordion() {
  root.querySelectorAll(".se-q, .season-header").forEach((q) => {
    q.addEventListener("click", () => {
      const list = q.nextElementSibling;
      const open = q.classList.toggle("open");
      if (list) { list.style.display = open ? "" : "none"; list.classList.toggle("open", open); }
      const icon = q.querySelector(".se-o");
      if (icon) icon.textContent = open ? "?" : "+";
    });
  });
}

document.addEventListener("click", (e) => {
  // pestaÃ±a de idioma
  const tab = e.target.closest(".cv-tab[data-cv-idioma]");
  if (tab && cvEstado && cvEstado.grupos) {
    cvEstado.idioma = tab.dataset.cvIdioma;
    cvPintar(cvEstado.wrap, cvEstado.grupos, cvEstado.nombre);
    return;
  }
  // servidor concreto
  const srv = e.target.closest(".cv-srv[data-cv-url]");
  if (srv && cvEstado) {
    cvReproducir(cvEstado.wrap, srv.dataset.cvUrl, srv.dataset.cvNombre);
    return;
  }
  // botÃ³n que abre el selector (Reproducir, episodios, tarjetas de portada)
  const abrir = e.target.closest("[data-cv-slug]");
  if (abrir) {
    const wrap =
      document.getElementById(abrir.dataset.cvPlayer) ||
      abrir.closest(".player-wrap") ||
      document.getElementById("show-player");
    cvAbrir(
      wrap,
      {
        slug: abrir.dataset.cvSlug,
        tipo: abrir.dataset.cvTipo || "movie",
        temporada: abrir.dataset.cvTemporada,
        episodio: abrir.dataset.cvEpisodio,
        imdb: abrir.dataset.cvImdb || "",
        tmdb: abrir.dataset.cvTmdb || "",
        trid: abrir.dataset.cvTrid || "",
        trtype: abrir.dataset.cvTrtype || "",
        trembed: abrir.dataset.cvTrembed || "",
        embed: abrir.dataset.cvEmbed || "",
        server: abrir.dataset.cvServer || "",
      },
      abrir.dataset.cvNombre || ""
    );
  }
});

// Internal clean-route navigation. The static host only serves real files
// (detalle/... and the section pages), so /peliculas, /series, /genero/...,
// pagination etc. would 404 on a full page load. Intercept and render SPA-side.
// Detail routes (/detalle/...) are intentionally EXCLUDED: they must load via
// normal navigation so the server delivers the static HTML and Facebook/crawlers
// read the Open Graph metadata from the real file.
document.addEventListener("click", (e) => {
  const link = e.target.closest("a[href]");
  if (!link) return;
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const href = link.getAttribute("href") || "";
  if (!href.startsWith("/") || href.startsWith("//")) return;
  if (href.startsWith("http") || href.startsWith("javascript:") || href.startsWith("#")) return;
  if (href.startsWith("/detalle/")) return;
  if (link.target && link.target !== "_self") return;
  e.preventDefault();
  history.pushState({}, "", href);
  window.scrollTo(0, 0);
  route();
  highlightNav();
});

window.addEventListener("popstate", () => {
  window.scrollTo(0, 0);
  route();
  highlightNav();
});
window.addEventListener("DOMContentLoaded", init);

async function init() {
  await loadData();
  buildHeaderMenus();
  route();
  initSearch();
  initMobile();
  highlightNav();
}

// ------------- Header menus -------------
// Nombres de paÃ­ses que muestra el menÃº del original (43). Los otros del catÃ¡logo quedan
// accesibles solo por URL (#/pais/<slug>), igual que en el original.
const HEADER_COUNTRIES = [
  "Argentina", "Australia", "Austria", "Belgium", "Brazil", "Bulgaria", "Canada", "Chile", "China",
  "Colombia", "Costa Rica", "Denmark", "Dominican Republic", "Ecuador", "Finland", "France", "Germany",
  "Hong Kong", "Hungary", "Iceland", "India", "Indonesia", "Ireland", "Italy", "Japan", "Luxembourg",
  "Mexico", "Netherlands", "New Zealand", "Norway", "Panama", "Peru", "Philippines", "Poland", "Portugal",
  "Puerto Rico", "South Africa", "South Korea", "Spain", "United Kingdom", "United States", "Uruguay", "Venezuela"
];
const HEADER_COUNTRY_ALIASES = { "United States of America": "United States" };
function buildHeaderMenus() {
  const gMenu = document.getElementById("genres-menu");
  const cMenu = document.getElementById("countries-menu");
  if (gMenu) {
    gMenu.innerHTML = (CATALOG.genresList || [])
      .map((g) => `<li><a href="/genero/${encodeURIComponent(g.slug)}">${esc(g.name)}</a></li>`)
      .join("");
  }
  if (cMenu) {
    const byName = {};
    (CATALOG.countriesList || []).forEach((c) => { byName[c.name] = c; byName[HEADER_COUNTRY_ALIASES[c.name] || c.name] = c; });
    cMenu.innerHTML = HEADER_COUNTRIES
      .map((name) => byName[name])
      .filter(Boolean)
      .map((c) => `<li><a href="/pais/${encodeURIComponent(c.slug)}">${esc(HEADER_COUNTRY_ALIASES[c.name] || c.name)}</a></li>`)
      .join("");
  }
}

function highlightNav() {
  const currentRoute = getRouteParts()[0] || "";
  const map = { peliculas: "peliculas", series: "series" };
  header.querySelectorAll("a[data-route]").forEach((a) => {
    a.parentElement.classList.toggle("active", a.dataset.route === map[currentRoute]);
  });
}

// ------------- Buscar / Filtros -------------
function getQueryParams() {
  const out = {};
  const src = window.location.search || (window.location.hash.includes("?") ? window.location.hash.slice(window.location.hash.indexOf("?")) : "");
  const sp = new URLSearchParams(src.replace(/^\?/, ""));
  sp.forEach((v, k) => { out[k] = v; });
  return out;
}

function normalizeText(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function filterOptionsData(selected) {
  const genero = selected.genero || "";
  const anio = selected.anio || "";
  const tipo = selected.tipo || "";
  const yearsSet = new Set();
  allItems().forEach((it) => { if (it.year) yearsSet.add(String(it.year)); });
  const years = Array.from(yearsSet).sort((a, b) => Number(b) - Number(a));
  const genres = (CATALOG.genresList || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name), "es"));

  const genreOptions = ['<option value="">Todos los gÃ©neros</option>']
    .concat(genres.map((g) => `<option value="${esc(g.slug || g.id)}" ${String(genero) === String(g.slug) || String(genero) === String(g.id) ? "selected" : ""}>${esc(g.name)}</option>`))
    .join("");
  const yearOptions = ['<option value="">Todos los aÃ±os</option>']
    .concat(years.map((y) => `<option value="${esc(y)}" ${String(anio) === String(y) ? "selected" : ""}>${esc(y)}</option>`))
    .join("");
  const tipoOptions = [
    { v: "", l: "PelÃ­culas y series" },
    { v: "movie", l: "Solo pelÃ­culas" },
    { v: "series", l: "Solo series" },
  ].map((o) => `<option value="${o.v}" ${tipo === o.v ? "selected" : ""}>${o.l}</option>`).join("");
  return { genres, genreOptions, yearOptions, tipoOptions };
}

function buildFilterBlock(selected, basePath) {
  const { genreOptions, yearOptions, tipoOptions } = filterOptionsData(selected);
  const clearHref = basePath || "/";
  return `
    <form id="buscar-form" class="buscar-filtros">
      <div class="bf-field bf-q">
        <label for="bf-q">Nombre</label>
        <input id="bf-q" name="q" type="text" placeholder="Ej: Avatar, Batman..." value="${esc(selected.q || "")}" />
      </div>
      <div class="bf-field">
        <label for="bf-tipo">Tipo</label>
        <select id="bf-tipo" name="tipo">${tipoOptions}</select>
      </div>
      <div class="bf-field">
        <label for="bf-genero">GÃ©nero</label>
        <select id="bf-genero" name="genero">${genreOptions}</select>
      </div>
      <div class="bf-field">
        <label for="bf-anio">AÃ±o</label>
        <select id="bf-anio" name="anio">${yearOptions}</select>
      </div>
      <div class="bf-field bf-actions">
        <button type="submit" class="bf-btn">Filtrar</button>
        <a class="bf-clear" href="${esc(clearHref)}">Limpiar</a>
      </div>
    </form>`;
}

function bindFilterForm(basePath) {
  const form = document.getElementById("buscar-form");
  if (!form) return;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const params = {
      q: (fd.get("q") || "").toString().trim(),
      tipo: (fd.get("tipo") || "").toString().trim(),
      genero: (fd.get("genero") || "").toString().trim(),
      anio: (fd.get("anio") || "").toString().trim(),
    };
    const qs = buildBuscarQuery(params);
    navigateTo((basePath || PELIS_BASE + "/") + qs);
  });
}

function renderBuscar(opts) {
  const basePath = (opts && opts.basePath) || PELIS_BASE + "/buscar";
  const title = (opts && opts.title) || "Buscar";
  const q = getQueryParams();
  const qText = (q.q || "").trim();
  const tipo = (q.tipo || "all").trim();
  const genero = (q.genero || q.genre || "").trim();
  const anio = (q.anio || q.year || "").trim();
  const page = Math.max(1, parseInt(q.page || "1", 10) || 1);

  let items = allItems();
  if (tipo === "movie") items = items.filter((x) => x.type === "movie");
  if (tipo === "series") items = items.filter((x) => x.type === "series");
  if (genero) {
    items = items.filter((x) => (x.genres || []).some((g) => {
      const name = genreName(g);
      const slug = genreSlug(g);
      return String(g) === String(genero) || String(slug) === String(genero) || normalizeText(name) === normalizeText(genero);
    }));
  }
  if (anio) items = items.filter((x) => String(x.year || "") === String(anio));
  if (qText) {
    const nq = normalizeText(qText);
    items = items.filter((x) => normalizeText(x.title).includes(nq) || normalizeText(x.originalTitle || "").includes(nq));
  }

  items = items.slice().sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.year || 0) - (a.year || 0));
  const total = items.length;
  const perPage = 28;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * perPage;
  const pageItems = items.slice(start, start + perPage);

  const chips = [];
  if (qText) chips.push(`"${esc(qText)}"`);
  if (tipo === "movie") chips.push("Pel?culas");
  if (tipo === "series") chips.push("Series");
  if (genero) { const g = (CATALOG.genresList || []).find((x) => String(x.slug) === String(genero) || String(x.id) === String(genero)); chips.push(esc((g && g.name) || genero)); }
  if (anio) chips.push(esc(anio));

  root.innerHTML = `
    <section class="section container home-articles">
      <div class="section__head">
        <h1>${esc(title)}</h1>
        <span class="filters__count"><span>${total}</span> t?tulos${chips.length ? " ? " + chips.join(" ? ") : ""}</span>
      </div>
      ${buildFilterBlock({ q: qText, tipo, genero, anio }, basePath)}
      ${pageItems.length
        ? `<ul class="post-grid">${pageItems.map((it) => card(it, false)).join("")}</ul>${paginationBuscar(total, safePage, { q: qText, tipo, genero, anio }, basePath)}`
        : `<div class="empty">No se encontraron resultados con esos filtros.</div>`}
    </section>`;
  bindFilterForm(basePath);
  adMount();
}

function buildBuscarQuery({ q, tipo, genero, anio, page }) {
  const sp = new URLSearchParams();
  if (q) sp.set("q", q);
  if (tipo) sp.set("tipo", tipo);
  if (genero) sp.set("genero", genero);
  if (anio) sp.set("anio", anio);
  if (page && Number(page) > 1) sp.set("page", String(page));
  const s = sp.toString();
  return s ? `?${s}` : "";
}

function paginationBuscar(total, current, params, basePath) {
  const base = basePath || PELIS_BASE + "/";
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  if (pages <= 1) return "";
  const mk = (p, label, cls = "") => {
    const href = base + buildBuscarQuery({ ...params, page: p });
    const active = p === current ? " class=\"active\"" : "";
    return `<li${active}><a class="${cls}" href="${href}" data-page="${p}">${label}</a></li>`;
  };
  const out = [];
  if (current > 1) out.push(mk(current - 1, "Â« Anterior", "prev"));
  const windowSize = 2;
  const from = Math.max(1, current - windowSize);
  const to = Math.min(pages, current + windowSize);
  if (from > 1) { out.push(mk(1, "1")); if (from > 2) out.push('<li class="dots"><span>...</span></li>'); }
  for (let p = from; p <= to; p++) out.push(mk(p, String(p)));
  if (to < pages) { if (to < pages - 1) out.push('<li class="dots"><span>...</span></li>'); out.push(mk(pages, String(pages))); }
  if (current < pages) out.push(mk(current + 1, "Siguiente Â»", "next"));
  return `<ul class="pagination">${out.join("")}</ul>`;
}

// ------------- Search -------------
function navigateTo(href) {
  history.pushState({}, "", href);
  window.scrollTo(0, 0);
  route();
  highlightNav();
}

function initSearch() {
  const form = document.getElementById("searchform");
  const formMob = document.getElementById("searchform-mob");
  const s = document.getElementById("s");

  const doSearch = (q) => {
    q = (q || "").trim();
    if (!q) {
      navigateTo(PELIS_BASE + "/");
      return;
    }
    navigateTo(PELIS_BASE + "/buscar" + buildBuscarQuery({ q }));
  };

  if (form) form.addEventListener("submit", (e) => { e.preventDefault(); doSearch(s.value); });
  if (formMob) formMob.addEventListener("submit", (e) => {
    e.preventDefault();
    doSearch(document.getElementById("s-mob").value);
    const nav = document.querySelector(".head-main-nav");
    if (nav && nav.classList.contains("open")) toggleMenu();
  });

  // desktop + mobile search buttons
  const resp = document.getElementById("search-resp");
  if (resp) resp.addEventListener("click", () => {
    const existing = document.querySelector(".search-mobile-bar");
    if (existing) { existing.remove(); return; }
    const bar = document.createElement("div");
    bar.className = "search-mobile-bar";
    bar.innerHTML = `<form><input type="text" id="s-mob-bar" placeholder="Buscar pelÃ­culas, series..." /><button type="submit" class="search-button"><span class="fas fa-search"></span></button></form>`;
    header.insertAdjacentElement("afterend", bar);
    bar.querySelector("form").addEventListener("submit", (e) => {
      e.preventDefault();
      doSearch(bar.querySelector("input").value);
      bar.remove();
    });
    bar.querySelector("input").focus();
  });
}

// ------------- Mobile menu -------------
function initMobile() {
  const bars = document.getElementById("mob-bars");
  const nav = document.querySelector(".head-main-nav");
  if (bars && nav) bars.addEventListener("click", () => toggleMenu());

  if (nav) nav.addEventListener("click", (e) => {
    if (window.innerWidth > 920) return;
    const li = e.target.closest("li.has-sub");
    const toggle = e.target.closest("li.has-sub > a");
    const link = e.target.closest("a");
    if (toggle && toggle.getAttribute("href") === "javascript:void(0)") {
      e.preventDefault();
      li.classList.toggle("open");
      return;
    }
    if (link) toggleMenu();
  });

  // close menu when clicking a nav link
  window.addEventListener("click", (e) => {
    if (nav && nav.classList.contains("open") && !e.target.closest("header.main")) toggleMenu();
  });
}
function toggleMenu() {
  const nav = document.querySelector(".head-main-nav");
  nav.classList.toggle("open");
}
