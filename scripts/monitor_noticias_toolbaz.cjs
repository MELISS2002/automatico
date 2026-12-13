// monitor_noticias_toolbaz.cjs
// Vigila RSS de medios grandes (CNN en Español, Infobae, BBC Mundo, etc.),
// toma articulos NUEVOS, extrae hechos + imagenes reales y arma lote_diario.json
// (1 item por corrida) para que crear_lote_v2.py (Toolbaz) lo reescriba y publique.
//
// Uso:
//   node scripts/monitor_noticias_toolbaz.cjs --max 1
//   node scripts/monitor_noticias_toolbaz.cjs --max 2 --horas 24
//   node scripts/monitor_noticias_toolbaz.cjs --solo-cnn
// Exit codes: 0 = lote escrito, 2 = no hay noticias nuevas, 1 = error

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const FUENTES = path.join(PUBLIC, 'fuentes_rss_confiables.json');
const POSTS = path.join(PUBLIC, 'posts');
const IMG_BASE = path.join(PUBLIC, 'imgs_lote');
const LOTE = path.join(PUBLIC, 'lote_diario.json');
const ESTADO = path.join(PUBLIC, 'lote_estado.json');
const SEEN = path.join(PUBLIC, 'monitor_vistos.json');

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const num = (n, d) => { const i = args.indexOf(n); return i >= 0 ? parseInt(args[i + 1], 10) : d; };
const MAX = Math.max(1, num('--max', 1));
const HORAS = num('--horas', 48);
const SOLO_CNN = flag('--solo-cnn');
const DRY = flag('--dry-run');
const FUENTE = (() => { const i = args.indexOf('--fuente'); return i >= 0 && args[i + 1] ? args[i + 1].toLowerCase() : ''; })();
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MEDIOS_OBJETIVO = new Set([
  'CNN en Espanol','CNN Español','CNN en Español','CNN Chile','CNN Brasil',
  'BBC Mundo','DW Espanol','DW Español','France24 Espanol','France24 Español',
  'RT en Espanol','RT en Español',
  'Infobae (Latam)','El Pais (Espana)','El País (España)','El Mundo (Espana)',
  'RPP Noticias','El Comercio Peru','La Republica (PE)','Gestion','Agencia Andina',
  'La Nacion (Argentina)','Clarin (Argentina)','El Financiero (Mexico)',
  'El Universal (Mexico)','Milenio (Mexico)','Forbes Mexico','Expansion (Mexico)',
  'La Tercera (Chile)','BioBioChile','El Espectador (Colombia)',
  'Semana (Colombia)','El Tiempo (Colombia)','Primicias (Ecuador)','El Universo (Ecuador)',
  'El Pais America','La Republica (Colombia)',
  'BBC News (EN)','NYT Homepage','The Guardian World','Al Jazeera (EN)','Reuters','Washington Post World'
]);
const MEDIOS_CNN = new Set(['CNN en Espanol','CNN Español','CNN en Español','CNN Chile','CNN Brasil']);

const limpiar = (s) => String(s || '')
  .replace(/<!\[CDATA\[|\]\]>/g, '')
  .replace(/<script[\s\S]*?<\/script>/gi, '')
  .replace(/<style[\s\S]*?<\/style>/gi, '')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/\s+/g, ' ').trim();

const slugify = (s) => {
  let t = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (t.length > 80) { t = t.slice(0, 80); if (t.includes('-')) t = t.slice(0, t.lastIndexOf('-')); }
  return t.replace(/-$/g, '');
};

async function fetchTexto(url, ms = 20000, referer = '') {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers: {
      'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'es-PE,es;q=0.9,en;q=0.7', ...(referer ? { Referer: referer } : {}),
    }});
    if (r.status !== 200) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

let TIENE_FFMPEG = true;
try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 8000 }); execFileSync('ffprobe', ['-version'], { stdio: 'ignore', timeout: 8000 }); }
catch { TIENE_FFMPEG = false; console.log('[aviso] ffmpeg/ffprobe no disponible.'); }

async function descargarImagen(url, dest, referer) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25000);
  const tmp = dest + '.tmp';
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': UA, Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8', Referer: referer || '' } });
    if (r.status !== 200) throw new Error('HTTP ' + r.status);
    const tipo = String(r.headers.get('content-type') || '').toLowerCase();
    const buf = Buffer.from(await r.arrayBuffer());
    const hex = buf.slice(0, 12).toString('hex');
    const esImg = hex.startsWith('ffd8ff') || hex.startsWith('89504e47') || hex.startsWith('52494646');
    if (!tipo.startsWith('image/') && !esImg) throw new Error('no es imagen: ' + tipo);
    if (buf.length < 12000) throw new Error('imagen muy chica (' + buf.length + 'b)');
    fs.writeFileSync(tmp, buf);
    if (!TIENE_FFMPEG) { fs.copyFileSync(tmp, dest); return tipo; }
    const info = JSON.parse(execFileSync('ffprobe', ['-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json', tmp], { encoding: 'utf8', timeout: 20000 }));
    const s = (info.streams || [])[0] || {};
    if (!s.width || !s.height) throw new Error('sin dimensiones');
    if (s.width < 480 || s.height < 240) throw new Error(`imagen pequena ${s.width}x${s.height}`);
    execFileSync('ffmpeg', ['-y','-v','error','-i',tmp,'-vf',"scale='min(1400,iw)':-2",'-q:v','3', dest], { timeout: 45000 });
    if (!fs.existsSync(dest) || fs.statSync(dest).size < 12000) throw new Error('conversion JPEG fallida');
    return 'image/jpeg';
  } finally { clearTimeout(t); try { fs.unlinkSync(tmp); } catch {} }
}

function itemsRss(xml) {
  const out = [];
  const bloques = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of bloques) {
    const title = limpiar((b.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
    let link = limpiar((b.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1]);
    if (!link) link = (b.match(/<link[^>]*href="([^"]+)"/i) || [])[1] || '';
    const pub = limpiar((b.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1]) || limpiar((b.match(/<updated>([\s\S]*?)<\/updated>/i) || [])[1]) || limpiar((b.match(/<dc:date>([\s\S]*?)<\/dc:date>/i) || [])[1]);
    const desc = limpiar((b.match(/<description>([\s\S]*?)<\/description>/i) || [])[1]) || limpiar((b.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i) || [])[1]);
    if (title && link) out.push({ title, link, pub, desc });
  }
  return out;
}

// Fuentes sin RSS (CNN en Espanol, CNN Chile): leer portada y sacar enlaces de notas.
async function itemsDeHome(f, ahora) {
  const html = await fetchTexto(f.url, 20000);
  const out = [];
  const vistos = new Set();
  const patron = f.patron ? new RegExp(f.patron, 'i') : null;
  const excluir = f.excluir ? new RegExp(f.excluir, 'i') : null;
  let idx = 0;
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let abs; try { abs = new URL(m[1], f.url).toString(); } catch { continue; }
    if (!/^https?:/i.test(abs)) continue;
    if (f.soloHost && !abs.includes(f.soloHost)) continue;
    if (excluir && excluir.test(abs)) continue;
    if (patron && !patron.test(abs)) continue;
    const title = limpiar(m[2]);
    if (!title || title.length < 35 || title.length > 180) continue;
    const nPalabras = title.split(/\s+/).filter(w => /[A-Za-z\u00c0-\u024f]{2,}/.test(w)).length;
    if (nPalabras < 5) continue;
    if (/(getty|reuters|\bafp\b|file photo|archivo|imagen de|foto:|photo:)/i.test(title)) continue;
    if (vistos.has(abs)) continue;
    vistos.add(abs);
    // fecha en la URL (cnnespanol.com/2026/12/12/...) o por orden de portada
    const dm = abs.match(/\/(20\d{2})\/(\d{2})\/(\d{2})\//);
    const tsBase = dm ? new Date(`${dm[1]}-${dm[2]}-${dm[3]}T12:00:00Z`).getTime() : ahora;
    const ts = tsBase - idx * 60000;
    out.push({ title, link: abs, pub: new Date(ts).toUTCString(), desc: '' });
    idx++;
  }
  return out;
}

function extraerFecha(html) {
  const cands = [];
  const metas = html.match(/<meta[^>]+(?:property|name|itemprop)=["'](?:article:published_time|published_time|datePublished|pubdate|og:updated_time)["'][^>]+content=["']([^"']+)["']/gi) || [];
  for (const m of metas) { const c = (m.match(/content=["']([^"']+)["']/i) || [])[1]; if (c) cands.push(c); }
  const ld = (html.match(/["']datePublished["']\s*:\s*["']([^"']+)["']/i) || [])[1];
  if (ld) cands.push(ld);
  for (const c of cands) { const t = Date.parse(c); if (!isNaN(t)) return t; }
  return 0;
}

function fechaMs(s) { const d = new Date(s); return isNaN(d.getTime()) ? 0 : d.getTime(); }
function normalizarTitulo(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); }
function parecido(a, b) {
  const A = new Set(normalizarTitulo(a).split(' ').filter((w) => w.length > 3));
  const B = new Set(normalizarTitulo(b).split(' ').filter((w) => w.length > 3));
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const w of A) if (B.has(w)) inter++;
  return inter / Math.min(A.size, B.size);
}
function dividirLargo(texto) {
  const frases = texto.split(/(?<=[.!?])\s+/);
  const out = []; let buf = '';
  for (const f of frases) { if ((buf + ' ' + f).trim().length > 520 && buf) { out.push(buf.trim()); buf = f; } else { buf = buf ? buf + ' ' + f : f; } }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

function extraerArticulo(html, url) {
  const og = (html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || [])[1]
    || (html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) || [])[1]
    || (html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i) || [])[1] || '';
  const parrafos = []; const vistos = new Set();
  const ruido = /^(comparte|compartir|siguenos|suscribete|lee tambien|te puede interesar|publicidad|foto|credito|mas noticias|newsletter|sign up|subscribe|advertisement|read more)/i;
  const juridico = /terminos y condiciones|politica de privacidad|todos los derechos|copyright|all rights reserved|cookie/i;
  const agregar = (t) => {
    if (!t) return; if (t.length < 55 && !/\d/.test(t)) return; if (ruido.test(t) || juridico.test(t)) return;
    const k = t.slice(0, 60).toLowerCase(); if (vistos.has(k)) return; vistos.add(k);
    if (t.length > 700) parrafos.push(...dividirLargo(t)); else parrafos.push(t);
  };
  for (const m of html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)) agregar(limpiar(m[1]));
  if (parrafos.length < 3) {
    for (const m of html.matchAll(/<(?:article|div)[^>]+class=["'][^"']*(?:cuerpo|texto|contenido|article-body|story|nota|entry-content|post-content)[^"']*["'][^>]*>([\s\S]{200,20000}?)<\/(?:article|div)>/gi)) {
      const bloques = limpiar(m[1]).split(/\s{2,}|\n/).filter((x) => x.length > 80);
      for (const b of bloques) agregar(b); if (parrafos.length >= 3) break;
    }
  }
  const imgs = [];
  const addImg = (u) => {
    if (!u) return;
    let limpio = String(u).replace(/&amp;/gi,'&').replace(/&#38;/g,'&').replace(/&#x26;/gi,'&').replace(/&quot;/gi,'"').trim();
    let abs; try { abs = new URL(limpio, url).toString(); } catch { return; }
    if (!/^https?:/i.test(abs)) return;
    if (/logo|icon|sprite|avatar|placeholder|pixel|1x1|favicon|\.svg|\.gif/i.test(abs)) return;
    if (!imgs.includes(abs)) imgs.push(abs);
  };
  addImg(og);
  for (const m of html.matchAll(/"image"\s*:\s*(?:"([^"]+)"|\[([^\]]+)\])/gi)) {
    const trozos = m[1] ? [m[1]] : (m[2] || '').split(','); for (const t of trozos) addImg(t.replace(/["\s]/g, ''));
  }
  for (const m of html.matchAll(/<img[^>]+(?:data-src|data-original|data-lazy-src|srcset|src)=["']([^"']+)["']/gi)) {
    const cand = m[1].split(',')[0].trim().split(' ')[0];
    if (/\.(jpe?g|png|webp)/i.test(cand) || /image|foto|uploads|media|fotografia|photo/i.test(cand)) addImg(cand);
  }
  return { og, parrafos: parrafos.slice(0, 12), imgs: imgs.slice(0, 12) };
}

function blogCatPara(titulo) {
  const t = normalizarTitulo(titulo);
  if (/\b(salud|medic|cancer|diabetes|corazon|cerebro|sueno|dieta|nutricion|vitamina|ejercicio|ansiedad|depresion|vacuna|virus|oms|enfermedad|sintoma|tratamiento|prevencion|hospital|mental|obesidad|colesterol|dengue)\b/.test(t)) return 'salud';
  if (/\b(dinero|ingresos|trabajo|empleo|sueldo|ahorro|inversion|negocio|emprend|dolar|precio|inflacion|bono|subsidio|pension|afp|impuesto|finanz|economia)\b/.test(t)) return 'gana';
  return 'home';
}

function cargarSeen() {
  try { return JSON.parse(fs.readFileSync(SEEN, 'utf8')); } catch { return { links: [], slugs: [] }; }
}
function guardarSeen(seen) {
  // keep bounded
  seen.links = (seen.links || []).slice(-2000);
  seen.slugs = (seen.slugs || []).slice(-2000);
  fs.writeFileSync(SEEN, JSON.stringify(seen, null, 2), 'utf8');
}

async function main() {
  console.log(`== monitor_noticias_toolbaz ${new Date().toISOString()} max=${MAX} horas=${HORAS} soloCNN=${SOLO_CNN} ==`);
  const cfg = JSON.parse(fs.readFileSync(FUENTES, 'utf8'));
  const target = SOLO_CNN ? MEDIOS_CNN : MEDIOS_OBJETIVO;

  const fuentes = (cfg.fuentes || []).filter(f => {
    if (!/^https?:/i.test(f.url)) return false;
    const name = String(f.name || '');
    const nameNorm = name.normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    if (FUENTE && !nameNorm.toLowerCase().includes(FUENTE)) return false;    for (const t of target) {
      const tn = t.normalize('NFD').replace(/[\u0300-\u036f]/g,'');
      if (nameNorm.toLowerCase().includes(tn.toLowerCase()) || tn.toLowerCase().includes(nameNorm.toLowerCase())) return true;
    }
    // tambien aceptar por pais/cat si es medio grande latino conocido
    if (!SOLO_CNN && /CNN en Espanol|CNN Chile|CNN Brasil|Infobae|BBC Mundo|DW Espanol|France24 Espanol|RT en Espanol|El Pais|RPP|El Comercio|La Republica|Gestion|La Nacion|Clarin|El Financiero|El Universal|Milenio|La Tercera|BioBio|El Espectador|Semana|El Tiempo|Primicias|El Universo|NYT|The Guardian|Al Jazeera|Reuters|Washington Post/i.test(nameNorm)) return true;
    return false;
  });
  console.log(`Fuentes objetivo: ${fuentes.length}`);

  // publicados + vistos
  const publicados = [];
  for (const cat of ['home','salud','gana']) {
    const f = path.join(POSTS, cat + '.json');
    if (!fs.existsSync(f)) continue;
    try { for (const it of JSON.parse(fs.readFileSync(f,'utf8'))) if (it && it.slug) publicados.push({ slug: it.slug, title: it.title || '' }); } catch {}
  }
  // tambien slugs por carpeta (por si no estan en json)
  try { for (const d of fs.readdirSync(POSTS, { withFileTypes: true })) { if (d.isDirectory()) publicados.push({ slug: d.name, title: d.name }); } } catch {}
  const slugsPub = new Set(publicados.map(p => p.slug));
  const seen = cargarSeen();
  const seenLinks = new Set(seen.links || []);
  const seenSlugs = new Set(seen.slugs || []);

  // fetch RSS
  const candidatos = [];
  const rs = await Promise.allSettled(fuentes.map(async (f) => {
    const items = f.tipo === 'html' ? await itemsDeHome(f, Date.now()) : itemsRss(await fetchTexto(f.url, 15000));
    return { fuente: f, items };
  }));
  for (const r of rs) {
    if (r.status !== 'fulfilled') continue;
    for (const it of r.value.items) {
      if (!/^https?:/i.test(it.link)) continue;
      if (seenLinks.has(it.link)) continue;
      if (it.title.length < 25 || it.title.length > 180) continue;
      candidatos.push({ ...it, medio: r.value.fuente.name, catFuente: r.value.fuente.cat, lang: r.value.fuente.lang || 'es', ts: fechaMs(it.pub) });
    }
  }
  const ahora = Date.now();
  let frescos = candidatos.filter((c) => c.ts && ahora - c.ts <= HORAS * 3600 * 1000);
  if (frescos.length < MAX * 2) frescos = candidatos.filter((c) => c.ts && ahora - c.ts <= HORAS * 3 * 3600 * 1000);
  if (frescos.length < MAX * 2) frescos = candidatos.filter((c) => !c.ts || ahora - c.ts <= 7 * 24 * 3600 * 1000);
  frescos.sort((a,b)=>b.ts-a.ts);
  console.log(`RSS: ${candidatos.length} items nuevos, ${frescos.length} recientes.`);

  const lote = [];
  for (const e of frescos) {
    if (lote.length >= MAX) break;
    const slug = slugify(e.title);
    if (!slug || slugsPub.has(slug) || seenSlugs.has(slug)) continue;
    if (publicados.some((p) => parecido(p.title, e.title) > 0.72)) continue;
    if (lote.some((l) => parecido(l.tema, e.title) > 0.60)) continue;
    try {
      const html = await fetchTexto(e.link, 25000);
      const art = extraerArticulo(html, e.link);
      if (art.parrafos.length < 3) throw new Error(`solo ${art.parrafos.length} parrafos`);
      const pubArt = extraerFecha(html);
      if (pubArt && ahora - pubArt > HORAS * 3600 * 1000) throw new Error(`nota vieja (${new Date(pubArt).toISOString().slice(0, 10)})`);
      const dir = path.join(IMG_BASE, slug);
      fs.mkdirSync(dir, { recursive: true });
      const bajadas = [];
      for (const url of art.imgs) {
        if (bajadas.length >= 3) break;
        const nombre = `imagen${bajadas.length + 1}.jpg`;
        const dest = path.join(dir, nombre);
        try { await descargarImagen(url, dest, e.link); bajadas.push(nombre); } catch {}
      }
      if (bajadas.length === 0) throw new Error('sin imagenes descargables');
      const hechos = art.parrafos.slice(0, 8).map((p) => '- ' + p).join('\n');
      const nota = `Fuente: ${e.medio} (${e.link}). Hechos extraidos de la fuente (resumir y reescribir con voz propia, NO copiar):\n${hechos}`;
      const cat = blogCatPara(e.title);
      lote.push({ tema: e.title, cat, slug, nota, source_url: e.link, imgs: bajadas, img_dir: dir, medio: e.medio });
      seenLinks.add(e.link); seenSlugs.add(slug);
      console.log(`  OK [${cat}] ${slug} (${art.parrafos.length}p, ${bajadas.length}img) <- ${e.medio}`);
    } catch (err) {
      console.log(`  DESCARTADO ${e.title.slice(0, 70)} :: ${err.message}`);
      seenLinks.add(e.link); // evita reintentar roto en loop
    }
  }

  if (DRY) {
    console.log('DRY_RUN: no se escribe lote_diario.json ni el cache de vistos.');
    for (const l of lote) console.log(`  [${l.cat}] ${l.slug} <- ${l.medio} | imgs=${l.imgs.length}`);
    process.exit(lote.length ? 0 : 2);
  }

  guardarSeen({ links: Array.from(seenLinks), slugs: Array.from(seenSlugs) });

  if (lote.length === 0) { console.log('SIN_NUEVAS'); process.exit(2); }
  fs.writeFileSync(LOTE, JSON.stringify(lote, null, 2), 'utf8');
  fs.writeFileSync(ESTADO, JSON.stringify({ fecha: new Date().toISOString().slice(0,10), generado: new Date().toISOString(), modo: 'monitor', titulos: lote.map(l=>({slug:l.slug,cat:l.cat,medio:l.medio,source:l.source_url})) }, null, 2), 'utf8');
  console.log(`Lote escrito: ${LOTE} (${lote.length} notas).`);
}

main().catch((e) => { console.error('FATAL:', e); process.exit(1); });
