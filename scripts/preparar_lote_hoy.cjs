// preparar_lote_hoy.cjs - Arma el lote_diario.json del dia SOLO con noticias reales.
//
// Flujo:
//   1. Lee los RSS peruanos de public/fuentes_rss_confiables.json (evita Google News:
//      sus links son redirects que no sirven para extraer el articulo).
//   2. Filtra notas de las ultimas N horas y descarta temas ya publicados (por slug).
//   3. Elige un lote variado (home / salud / gana) por palabras clave.
//   4. Abre cada nota, extrae hechos (parrafos) e imagenes REALES (og:image + body imgs).
//   5. Descarga 3 imagenes JPEG por nota a public/imgs_lote/<slug>/.
//   6. Escribe public/lote_diario.json + public/lote_estado.json (fecha, slugs).
//
// Si no logra al menos 3 notas validas NO escribe nada y sale con codigo 1: el
// orquestador (rutina_diaria_auto.ps1) entonces no publica. Asi nunca se repiten
// articulos viejos ni se inventan noticias.
//
// Uso:
//   node scripts/preparar_lote_hoy.cjs            (escribe el lote del dia)
//   node scripts/preparar_lote_hoy.cjs --dry-run  (solo muestra que haria)
//   node scripts/preparar_lote_hoy.cjs --max 3 --horas 36

const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const FUENTES = path.join(PUBLIC, "fuentes_rss_confiables.json");
const POSTS = path.join(PUBLIC, "posts");
const IMG_BASE = path.join(PUBLIC, "imgs_lote");
const LOTE = path.join(PUBLIC, "lote_diario.json");
const ESTADO = path.join(PUBLIC, "lote_estado.json");

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const num = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 ? parseInt(args[i + 1], 10) : d;
};

const DRY = flag("--dry-run");
const MAX = Math.max(3, num("--max", 5));
const HORAS = num("--horas", 30);
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const SALUD = /\b(salud|m[eé]dic[oa]s?|hospital|minsa|enfermedad|virus|c[aá]ncer|diabetes|gripe|vacun\w*|embaraz\w*|nutrici[oó]n|dieta|obesidad|ansiedad|dengue|cardiovascular|hipertensi[oó]n)\b/i;
const GANA = /\b(econom[ií]a|precios?|d[oó]lar|soles|inflaci[oó]n|sueldos?|salarios?|empleo|negocios?|inversi[oó]n|miner[ií]a|exportaci\w*|importaci\w*|mercados?|banca|sunat|impuestos?|afp|gasolina|tarifas?|presupuesto|pib|mypes?)\b/i;
const DEPORTES = /\b(f[uú]tbol|partido|liga 1|selecci[oó]n peruana|universitario|alianza lima|cristal|melgar|gol|cl[aá]sico)\b/i;
const PERU = /\b(per[uú]|peruan\w*|lima|piura|arequipa|cusco|cajamarca|la libertad|jun[ií]n|lambayeque|tacna|puno|ucayali|amazonas|hu[aá]nuco|ayacucho|ica|moquegua|pasco|tumbes|[aá]ncash|san mart[ií]n|loreto|madre de dios|callao|onpe|minem|minsa|sunat|pcm|congreso|gobierno regional|municipalidad)\b/i;
const OTRO_PAIS = /\b(m[eé]xico|argentina|chile|colombia|espa[ñn]a|venezuela|ecuador|bolivia|brasil|uruguay|paraguay|estados unidos|ee\.?\s?uu\.?|china|rusia|ucrania|israel|gaza|india|jap[oó]n|california|miami|nueva york|texas|florida|washington|madrid|barcelona|bogot[aá]|santiago|buenos aires|wall street|reino unido|europa)\b/i;

// ---------------------------------------------------------------- utilidades
const limpiar = (s) =>
  String(s || "")
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&aacute;/gi, "á").replace(/&eacute;/gi, "é").replace(/&iacute;/gi, "í")
    .replace(/&oacute;/gi, "ó").replace(/&uacute;/gi, "ú").replace(/&ntilde;/gi, "ñ")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\s+/g, " ")
    .trim();

const slugify = (s) => {
  let t = String(s || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  if (t.length > 80) {
    t = t.slice(0, 80);
    if (t.includes("-")) t = t.slice(0, t.lastIndexOf("-"));  // no cortar palabras
  }
  return t.replace(/-$/g, "");
};

async function fetchTexto(url, ms = 20000, referer = "") {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: {
        "User-Agent": UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "es-PE,es;q=0.9",
        ...(referer ? { Referer: referer } : {}),
      },
    });
    if (r.status !== 200) throw new Error("HTTP " + r.status);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

let TIENE_FFMPEG = true;
try {
  execFileSync("ffmpeg", ["-version"], { stdio: "ignore", timeout: 8000 });
  execFileSync("ffprobe", ["-version"], { stdio: "ignore", timeout: 8000 });
} catch {
  TIENE_FFMPEG = false;
  console.log("[aviso] ffmpeg/ffprobe no disponible: las imagenes se guardan sin normalizar.");
}

async function descargarImagen(url, dest, referer) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25000);
  const tmp = dest + ".tmp";
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "User-Agent": UA, Accept: "image/jpeg,image/png,image/webp,image/*;q=0.8", Referer: referer || "" },
    });
    if (r.status !== 200) throw new Error("HTTP " + r.status);
    const tipo = String(r.headers.get("content-type") || "").toLowerCase();
    const buf = Buffer.from(await r.arrayBuffer());
    if (!tipo.startsWith("image/") && !esImagen(buf)) throw new Error("no es imagen: " + tipo);
    if (buf.length < 12000) throw new Error("imagen muy chica (" + buf.length + "b)");
    fs.writeFileSync(tmp, buf);

    if (!TIENE_FFMPEG) {
      fs.copyFileSync(tmp, dest);
      return tipo;
    }

    // Rechaza logos/banners por dimensiones y normaliza todo a JPEG real,
    // asi el .jpg que copia crear_lote_v2 tiene bytes JPEG de verdad.
    const info = JSON.parse(execFileSync("ffprobe", [
      "-v", "error", "-select_streams", "v:0",
      "-show_entries", "stream=width,height",
      "-of", "json", tmp,
    ], { encoding: "utf8", timeout: 20000 }));
    const s = (info.streams || [])[0] || {};
    if (!s.width || !s.height) throw new Error("sin dimensiones");
    if (s.width < 480 || s.height < 240) throw new Error(`imagen pequena ${s.width}x${s.height} (logo?)`);
    execFileSync("ffmpeg", [
      "-y", "-v", "error", "-i", tmp,
      "-vf", "scale='min(1400,iw)':-2",
      "-q:v", "3", dest,
    ], { timeout: 45000 });
    if (!fs.existsSync(dest) || fs.statSync(dest).size < 12000) throw new Error("conversion JPEG fallida");
    return "image/jpeg";
  } finally {
    clearTimeout(t);
    try { fs.unlinkSync(tmp); } catch { /* noop */ }
  }
}

function esImagen(buf) {
  if (!buf || buf.length < 12) return false;
  const hex = buf.slice(0, 12).toString("hex");
  return hex.startsWith("ffd8ff") || hex.startsWith("89504e47") || hex.startsWith("52494646");
}

function itemsRss(xml) {
  const out = [];
  const bloques = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of bloques) {
    const title = limpiar((b.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
    let link = limpiar((b.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1]);
    if (!link) link = (b.match(/<link[^>]*href="([^"]+)"/i) || [])[1] || "";
    const pub = limpiar((b.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1])
      || limpiar((b.match(/<updated>([\s\S]*?)<\/updated>/i) || [])[1])
      || limpiar((b.match(/<dc:date>([\s\S]*?)<\/dc:date>/i) || [])[1]);
    const desc = limpiar((b.match(/<description>([\s\S]*?)<\/description>/i) || [])[1])
      || limpiar((b.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i) || [])[1]);
    if (title && link) out.push({ title, link, pub, desc });
  }
  return out;
}

function fechaMs(s) {
  const d = new Date(s);
  return isNaN(d.getTime()) ? 0 : d.getTime();
}

function normalizarTitulo(t) {
  return String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function parecido(a, b) {
  const A = new Set(normalizarTitulo(a).split(" ").filter((w) => w.length > 3));
  const B = new Set(normalizarTitulo(b).split(" ").filter((w) => w.length > 3));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / Math.min(A.size, B.size);
}

function dividirLargo(texto) {
  // Muchos medios (Andina, Exitosa) meten todo el cuerpo en un solo <p>.
  // Se parte por frases en bloques legibles para que el redactor tenga hechos.
  const frases = texto.split(/(?<=[.!?])\s+/);
  const out = [];
  let buf = "";
  for (const f of frases) {
    if ((buf + " " + f).trim().length > 520 && buf) {
      out.push(buf.trim());
      buf = f;
    } else {
      buf = buf ? buf + " " + f : f;
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

function extraerArticulo(html, url) {
  const og = (html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || [])[1]
    || (html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) || [])[1]
    || (html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i) || [])[1]
    || "";

  const parrafos = [];
  const vistos = new Set();
  const ruido = /^(comparte|compartir|s[ií]guenos|suscr[ií]bete|lee tambi[eé]n|te puede interesar|publicidad|foto|cr[eé]dito|m[aá]s noticias|[uú]ltimas noticias|bolet[ií]n|descargue la app|menu|men[uú]|inicio|portada)/i;
  const juridico = /t[eé]rminos y condiciones|pol[ií]tica de privacidad|todos los derechos|grupo el comercio|copyright|aviso legal/i;

  const agregar = (t) => {
    if (!t) return;
    if (t.length < 55 && !/\d/.test(t)) return;
    if (ruido.test(t) || juridico.test(t)) return;
    const k = t.slice(0, 60).toLowerCase();
    if (vistos.has(k)) return;
    vistos.add(k);
    // Parrafos gigantes (= articulo completo) se dividen en bloques manejables.
    if (t.length > 700) parrafos.push(...dividirLargo(t));
    else parrafos.push(t);
  };

  for (const m of html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)) agregar(limpiar(m[1]));
  if (parrafos.length < 3) {
    // Fallback: contenedores de articulo tipicos (div con clase de cuerpo/texto).
    for (const m of html.matchAll(/<(?:article|div)[^>]+class=["'][^"']*(?:cuerpo|texto|contenido|article-body|story|nota|entry-content)[^"']*["'][^>]*>([\s\S]{200,20000}?)<\/(?:article|div)>/gi)) {
      const bloques = limpiar(m[1]).split(/\s{2,}|\n/).filter((x) => x.length > 80);
      for (const b of bloques) agregar(b);
      if (parrafos.length >= 3) break;
    }
  }

  const imgs = [];
  const addImg = (u) => {
    if (!u) return;
    // Los atributos HTML traen &amp; y a veces &#x2F;: sin decodificar, el fetch da 403.
    let limpio = String(u)
      .replace(/&amp;/gi, "&")
      .replace(/&#38;/g, "&")
      .replace(/&#x26;/gi, "&")
      .replace(/&quot;/gi, '"')
      .trim();
    let abs;
    try { abs = new URL(limpio, url).toString(); } catch { return; }
    if (!/^https?:/i.test(abs)) return;
    if (/logo|icon|sprite|avatar|placeholder|pixel|1x1|favicon|\.svg|\.gif/i.test(abs)) return;
    if (!imgs.includes(abs)) imgs.push(abs);
  };
  addImg(og);
  // JSON-LD (muchos medios declaran ahi la imagen principal)
  for (const m of html.matchAll(/"image"\s*:\s*(?:"([^"]+)"|\[([^\]]+)\])/gi)) {
    const trozos = m[1] ? [m[1]] : (m[2] || "").split(",");
    for (const t of trozos) addImg(t.replace(/["\s]/g, ""));
  }
  // <picture><source srcset> y <img data-src|srcset|src>
  for (const m of html.matchAll(/<source[^>]+srcset=["']([^"']+)["']/gi)) {
    addImg(m[1].split(",")[0].trim().split(" ")[0]);
  }
  for (const m of html.matchAll(/<img[^>]+(?:data-src|data-original|data-lazy-src|srcset|src)=["']([^"']+)["']/gi)) {
    const cand = m[1].split(",")[0].trim().split(" ")[0];
    if (/\.(jpe?g|png|webp)/i.test(cand) || /image|foto|uploads|media|fotografia/i.test(cand)) addImg(cand);
  }

  return { og, parrafos: parrafos.slice(0, 12), imgs: imgs.slice(0, 12) };
}

async function main() {
  console.log(`== preparar_lote_hoy ${new Date().toISOString()} (max=${MAX}, horas=${HORAS}, dry=${DRY}) ==`);

  const cfg = JSON.parse(fs.readFileSync(FUENTES, "utf8"));
  const fuentes = (cfg.fuentes || []).filter((f) => f.country === "PE" && f.cat !== "agregador" && /^https?:/i.test(f.url));

  // Slugs y titulos ya publicados (para no repetir temas)
  const publicados = [];
  for (const cat of ["home", "salud", "gana"]) {
    const f = path.join(POSTS, cat + ".json");
    if (!fs.existsSync(f)) continue;
    try {
      for (const it of JSON.parse(fs.readFileSync(f, "utf8"))) {
        if (it && it.slug) publicados.push({ slug: it.slug, title: it.title || "" });
      }
    } catch (e) { console.log(`[aviso] ${cat}.json: ${e.message}`); }
  }
  const slugsPub = new Set(publicados.map((p) => p.slug));

  // 1) RSS
  const candidatos = [];
  const rs = await Promise.allSettled(fuentes.map(async (f) => {
    const xml = await fetchTexto(f.url, 15000);
    return { fuente: f, items: itemsRss(xml) };
  }));
  for (const r of rs) {
    if (r.status !== "fulfilled") continue;
    for (const it of r.value.items) {
      if (!/^https?:/i.test(it.link)) continue;
      if (it.title.length < 25 || it.title.length > 150) continue;
      candidatos.push({ ...it, medio: r.value.fuente.name, catFuente: r.value.fuente.cat, ts: fechaMs(it.pub) });
    }
  }
  const ahora = Date.now();
  let frescos = candidatos.filter((c) => c.ts && ahora - c.ts <= HORAS * 3600 * 1000);
  if (frescos.length < MAX * 3) {
    console.log(`[aviso] solo ${frescos.length} notas en ${HORAS}h; ampliando a ${HORAS * 3}h`);
    frescos = candidatos.filter((c) => c.ts && ahora - c.ts <= HORAS * 3 * 3600 * 1000);
  }
  frescos.sort((a, b) => b.ts - a.ts);
  console.log(`RSS: ${candidatos.length} items, ${frescos.length} recientes de ${fuentes.length} medios.`);

  // 2) dedupe + ya publicados
  const unicos = [];
  for (const c of frescos) {
    const slug = slugify(c.title);
    if (slugsPub.has(slug)) continue;
    // Noticias de otros paises no sirven para un portal peruano.
    if (OTRO_PAIS.test(c.title) && !PERU.test(c.title)) continue;
    if (publicados.some((p) => parecido(p.title, c.title) > 0.72)) continue;
    if (unicos.some((u) => parecido(u.title, c.title) > 0.6)) continue;
    unicos.push(c);
  }
  console.log(`Tras dedupe: ${unicos.length} temas nuevos.`);

  // 3) orden de intentos: primero salud y gana, luego actualidad, y despues el resto.
  const CRIMEN = /\b(condena|robo|asesinat\w*|fiscal[ií]a|detenid\w*|sentencia|juicio|c[aá]rcel|perpetua|polic[ií]a|delito|banda|crimen|sicariato|extorsi[oó]n)\b/i;
  const clasificar = (t) => {
    if (DEPORTES.test(t) || CRIMEN.test(t)) return "home";  // judiciales/deportes no son "salud"
    if (SALUD.test(t)) return "salud";
    if (GANA.test(t)) return "gana";
    return "home";
  };
  const pools = { home: [], salud: [], gana: [] };
  for (const u of unicos) pools[clasificar(u.title)].push(u);
  const cola = [];
  const sacar = (cat, n = 1) => {
    for (let i = 0; i < n; i++) {
      const it = pools[cat].shift();
      if (it) cola.push({ ...it, cat });
    }
  };
  sacar("salud", 2);
  sacar("gana", 2);
  for (let i = 0; i < MAX * 5 && (pools.home.length || pools.salud.length || pools.gana.length); i++) {
    sacar("home", 2);
    sacar("salud", 1);
    sacar("gana", 1);
  }

  // 4) extraer + descargar imagenes (se intenta hasta juntar MAX notas validas)
  const lote = [];
  let intentos = 0;
  for (const e of cola) {
    if (lote.length >= MAX) break;
    if (++intentos > MAX * 5) break;
    const slug = slugify(e.title);
    if (!slug || lote.some((l) => l.slug === slug)) continue;
    try {
      const html = await fetchTexto(e.link, 25000);
      const art = extraerArticulo(html, e.link);
      if (art.parrafos.length < 3) throw new Error(`solo ${art.parrafos.length} parrafos`);

      const dir = path.join(IMG_BASE, slug);
      fs.mkdirSync(dir, { recursive: true });
      const bajadas = [];
      for (const url of art.imgs) {
        if (bajadas.length >= 3) break;
        const nombre = `imagen${bajadas.length + 1}.jpg`;
        const dest = path.join(dir, nombre);
        try {
          await descargarImagen(url, dest, e.link);
          bajadas.push(nombre);
        } catch (err) { /* siguiente imagen */ }
      }
      if (bajadas.length === 0) throw new Error("sin imagenes descargables");

      const hechos = art.parrafos.slice(0, 8).map((p) => "- " + p).join("\n");
      const nota = `Fuente: ${e.medio}. Hechos extraidos de la fuente (resumen):\n${hechos}`;

      lote.push({
        tema: e.title,
        cat: e.cat,
        slug,
        nota,
        source_url: e.link,
        imgs: bajadas,
        img_dir: dir,
      });
      console.log(`  OK [${e.cat}] ${slug} (${art.parrafos.length} parrafos, ${bajadas.length} imgs) <- ${e.medio}`);
    } catch (err) {
      console.log(`  DESCARTADO [${e.cat}] ${e.title.slice(0, 70)} :: ${err.message}`);
    }
  }

  if (lote.length < 3) {
    console.error(`\nFATAL: solo ${lote.length} notas validas (minimo 3). No se escribe lote.`);
    process.exit(1);
  }

  // Guarda anti-corrupcion: un "?" entre letras = se perdio un acento (ASCII 0x3F
  // en vez del caracter original). Ocurrio el 2026-12-10 y salieron 5 articulos
  // con "d?lares", "im?genes", "hut?..." -> mejor abortar antes de escribir.
  if (!process.env.ALLOW_ROTOS) {
    const rotos = [];
    for (const l of lote) {
      for (const campo of ['tema', 'nota']) {
        const limpio = String(l[campo] || '').replace(/https?:\/\/[^\s"'<>)]*/g, ' ');
        const m = limpio.match(/[A-Za-z]\?[A-Za-z]/g);
        if (m) rotos.push(`  [${l.slug}] ${campo}: ${[...new Set(m)].slice(0, 8).join(', ')}`);
      }
    }
    if (rotos.length) {
      console.error(`\nFALLO: ${rotos.length} campo(s) con texto corrompido ("?" entre letras):`);
      rotos.forEach(r => console.error(r));
      console.error('No se escribe el lote. Usa ALLOW_ROTOS=1 para forzar.');
      process.exit(1);
    }
  }

  if (DRY) {
    console.log("\nDRY-RUN: no se escribe lote_diario.json");
    console.log(JSON.stringify(lote.map((l) => ({ cat: l.cat, slug: l.slug, imgs: l.imgs.length })), null, 1));
    return;
  }

  fs.writeFileSync(LOTE, JSON.stringify(lote, null, 2), "utf8");
  fs.writeFileSync(ESTADO, JSON.stringify({
    fecha: new Date().toISOString().slice(0, 10),
    generado: new Date().toISOString(),
    titulos: lote.map((l) => ({ slug: l.slug, cat: l.cat, medio: l.source_url })),
  }, null, 2), "utf8");
  console.log(`\nLote escrito: ${LOTE} (${lote.length} notas). Estado: ${ESTADO}`);
}

main().catch((e) => { console.error("FATAL:", e); process.exit(1); });
