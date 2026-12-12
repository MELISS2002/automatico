// preparar_lote_viral.cjs - Lote viral/global desde medios grandes (LATAM + mundo).
// Captura noticias reales (RSS), extrae hechos + imagenes reales, y arma
// public/lote_diario.json para que el pipeline existente lo reescriba/publique.
//
// Pilares: salud | ia | finanzas | tendencia | mixto (default)
// Uso:
//   node scripts/preparar_lote_viral.cjs --pilar salud --max 5 --horas 48
//   node scripts/preparar_lote_viral.cjs --pilar ia --max 4
//   node scripts/preparar_lote_viral.cjs --pilar mixto --max 5 --dry-run

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const FUENTES = path.join(PUBLIC, 'fuentes_rss_confiables.json');
const ESTRATEGIA = path.join(PUBLIC, 'estrategia_contenido.json');
const POSTS = path.join(PUBLIC, 'posts');
const IMG_BASE = path.join(PUBLIC, 'imgs_lote');
const LOTE = path.join(PUBLIC, 'lote_diario.json');
const ESTADO = path.join(PUBLIC, 'lote_estado.json');

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const num = (n, d) => { const i = args.indexOf(n); return i >= 0 ? parseInt(args[i + 1], 10) : d; };
const str = (n, d) => { const i = args.indexOf(n); return i >= 0 ? String(args[i + 1]) : d; };

const DRY = flag('--dry-run');
const MAX = Math.max(2, num('--max', 5));
const HORAS = num('--horas', 48);
const PILAR = str('--pilar', 'mixto').toLowerCase();
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const PILARES = {
  salud: {
    cats: ['salud'], blogCat: 'salud',
    kw: /\b(salud|health|medic|hospital|c[aá]ncer|cancer|diabetes|coraz[oó]n|heart|cerebro|brain|sue[nñ]o|sleep|peso|dieta|diet|nutrici[oó]n|nutrition|vitamina|ejercicio|ansiedad|depresi[oó]n|vacuna|vaccine|virus|oms|who|enfermedad|disease|s[ií]ntoma|tratamiento|treatment|prevenci[oó]n|longevidad|mental|alzheimer|obesidad|colesterol|presi[oó]n|dengue)\b/i,
    sourceCats: new Set(['salud','ciencia','general']),
  },
  ia: {
    cats: ['tech'], blogCat: 'home',
    kw: /\b(inteligencia artificial|artificial intelligence|\bai\b|chatgpt|openai|gemini|copilot|claude|llm|robot|automatiz|machine learning|deep learning|deepseek|grok|midjourney|sora|nvidia|ciberseguridad|ciberataque|hacker|algoritmo|modelo de lenguaje|agente ia|gpt)\b/i,
    sourceCats: new Set(['tech','ciencia','general','economia']),
  },
  finanzas: {
    cats: ['gana'], blogCat: 'gana',
    kw: /\b(dinero|money|ingresos|trabajo|empleo|job|sueldo|salario|ahorro|saving|inversi[oó]n|invest|negocio|business|emprend|d[oó]lar|precio|inflaci[oó]n|bono|subsidio|pensi[oó]n|afp|impuesto|tarjeta|credito|finanz|econom[ií]a)\b/i,
    sourceCats: new Set(['gana','economia','general']),
  },
  tendencia: {
    cats: ['general'], blogCat: 'home',
    kw: /\b(viral|r[eé]cord|hist[oó]ric|impactante|descubr|espacio|nasa|clima|terremoto|elecci[oó]n|alerta|millon|incre[ií]ble|ins[oó]lito|revela|warning|breakthrough|crisis|guerra|world|global)\b/i,
    sourceCats: new Set(['general','ciencia','entretenimiento','tech','agregador']),
  },
};

function pilaresActivos() {
  if (PILAR === 'mixto') return ['salud','ia','tendencia','finanzas'];
  if (PILARES[PILAR]) return [PILAR];
  console.log('[aviso] pilar desconocido, uso mixto'); return ['salud','ia','tendencia','finanzas'];
}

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
catch { TIENE_FFMPEG = false; console.log('[aviso] ffmpeg/ffprobe no disponible: imagenes sin normalizar.'); }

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
  const ruido = /^(comparte|compartir|s[ií]guenos|suscr[ií]bete|lee tambi[eé]n|te puede interesar|publicidad|foto|cr[eé]dito|m[aá]s noticias|newsletter|sign up|subscribe|advertisement|read more)/i;
  const juridico = /t[eé]rminos y condiciones|pol[ií]tica de privacidad|todos los derechos|copyright|all rights reserved|cookie/i;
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
  for (const m of html.matchAll(/<source[^>]+srcset=["']([^"']+)["']/gi)) addImg(m[1].split(',')[0].trim().split(' ')[0]);
  for (const m of html.matchAll(/<img[^>]+(?:data-src|data-original|data-lazy-src|srcset|src)=["']([^"']+)["']/gi)) {
    const cand = m[1].split(',')[0].trim().split(' ')[0];
    if (/\.(jpe?g|png|webp)/i.test(cand) || /image|foto|uploads|media|fotografia|photo/i.test(cand)) addImg(cand);
  }
  return { og, parrafos: parrafos.slice(0, 12), imgs: imgs.slice(0, 12) };
}

function blogCatPara(pilarId, titulo) {
  if (pilarId === 'salud') return 'salud';
  if (pilarId === 'finanzas') return 'gana';
  if (pilarId === 'ia') return 'home';
  // tendencia: si huele a salud/finanzas, respeta eso
  if (/\b(salud|health|medic|c[aá]ncer|diabetes|vacuna|virus|hospital|enfermedad)\b/i.test(titulo)) return 'salud';
  if (/\b(dinero|ahorro|sueldo|empleo|inversi[oó]n|negocio|d[oó]lar|precio)\b/i.test(titulo)) return 'gana';
  return 'home';
}

async function main() {
  console.log(`== preparar_lote_viral ${new Date().toISOString()} pilar=${PILAR} max=${MAX} horas=${HORAS} dry=${DRY} ==`);
  const readJson = (f)=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
  const cfg = readJson(FUENTES);
  const activos = pilaresActivos();

  // fuentes: globales (no solo PE). Priorizamos medios grandes.
  const est = readJson(ESTRATEGIA);
  const grandes = new Set([...(est.medios_prioritarios?.latam_grandes||[]), ...(est.medios_prioritarios?.mundo_grandes||[])]);
  const fuentes = (cfg.fuentes || []).filter((f) => /^https?:/i.test(f.url) && f.cat !== 'agregador' || (f.cat === 'agregador' && /Google News (Mundo|Salud|Tech|Ciencia|Negocios)/i.test(f.name)));
  // preferir grandes + relevantes por pilar
  const sourceCats = new Set(activos.flatMap(p => [...PILARES[p].sourceCats]));
  const fuentesSel = fuentes.filter(f => sourceCats.has(f.cat) || grandes.has(f.name));
  const fuentesFinal = fuentesSel.length >= 20 ? fuentesSel : fuentes.filter(f => f.cat !== 'deportes');

  // publicados
  const publicados = [];
  for (const cat of ['home','salud','gana']) {
    const f = path.join(POSTS, cat + '.json');
    if (!fs.existsSync(f)) continue;
    try { for (const it of JSON.parse(fs.readFileSync(f,'utf8'))) if (it && it.slug) publicados.push({ slug: it.slug, title: it.title || '' }); } catch {}
  }
  const slugsPub = new Set(publicados.map(p => p.slug));

  // fetch RSS
  const candidatos = [];
  const rs = await Promise.allSettled(fuentesFinal.map(async (f) => {
    const xml = await fetchTexto(f.url, 15000);
    return { fuente: f, items: itemsRss(xml) };
  }));
  for (const r of rs) {
    if (r.status !== 'fulfilled') continue;
    for (const it of r.value.items) {
      if (!/^https?:/i.test(it.link)) continue;
      if (it.title.length < 25 || it.title.length > 180) continue;
      candidatos.push({ ...it, medio: r.value.fuente.name, catFuente: r.value.fuente.cat, lang: r.value.fuente.lang || 'es', ts: fechaMs(it.pub) });
    }
  }
  const ahora = Date.now();
  let frescos = candidatos.filter((c) => c.ts && ahora - c.ts <= HORAS * 3600 * 1000);
  if (frescos.length < MAX * 3) frescos = candidatos.filter((c) => c.ts && ahora - c.ts <= HORAS * 3 * 3600 * 1000);
  if (frescos.length < MAX * 3) frescos = candidatos.filter((c) => !c.ts || ahora - c.ts <= 7 * 24 * 3600 * 1000); // ultimo recurso: semana
  frescos.sort((a,b)=>b.ts-a.ts);
  console.log(`RSS: ${candidatos.length} items, ${frescos.length} recientes de ${fuentesFinal.length} fuentes.`);

  // puntuar por pilar/viralidad
  function score(c) {
    let s = 0;
    for (const p of activos) { if (PILARES[p].kw.test(normalizarTitulo(c.title + ' ' + (c.desc||'')))) s += 5; if (PILARES[p].sourceCats.has(c.catFuente)) s += 1; }
    if (grandes.has(c.medio)) s += 2;
    // boost viral words
    if (/\b(alerta|descubr|r[eé]cord|hist[oó]ric|gratis|nuevo|revela|impact|warning|breakthrough|mejor|peor|nunca|millones)\b/i.test(c.title)) s += 2;
    // recencia
    const ageH = c.ts ? (ahora - c.ts) / 3600000 : 999;
    if (ageH < 6) s += 3; else if (ageH < 24) s += 2; else if (ageH < 48) s += 1;
    return s;
  }

  const unicos = [];
  for (const c of frescos.sort((a,b)=>score(b)-score(a) || b.ts-a.ts)) {
    const slug = slugify(c.title);
    if (!slug || slugsPub.has(slug)) continue;
    if (publicados.some((p) => parecido(p.title, c.title) > 0.72)) continue;
    if (unicos.some((u) => parecido(u.title, c.title) > 0.60)) continue;
    // debe matchear algun pilar activo (pilar especifico: exige keyword en TITULO; mixto: titulo o desc)
    const pilarKwTitle = activos.find(p => PILARES[p].kw.test(normalizarTitulo(c.title)));
    const pilarKwDesc  = activos.find(p => PILARES[p].kw.test(normalizarTitulo((c.desc||'').slice(0,260))));
    const pilarKw = pilarKwTitle || pilarKwDesc;
    const pilarSrc = activos.find(p => PILARES[p].sourceCats.has(c.catFuente));
    const pilarHit = pilarKwTitle || (PILAR === 'mixto' ? (pilarKwDesc || pilarSrc) : null);
    if (!pilarHit) continue;
    unicos.push({ ...c, pilar: pilarHit || activos[0], _score: score(c) });
  }
  console.log(`Tras dedupe/score: ${unicos.length} candidatos.`);

  // balancear por pilar
  const cola = [];
  const porPilar = {};
  for (const p of activos) porPilar[p] = 0;
  const limitePilar = Math.max(1, Math.ceil(MAX / Math.max(1, activos.length)));
  for (const c of unicos) {
    if (cola.length >= MAX * 4) break;
    if (porPilar[c.pilar] >= limitePilar + 1 && activos.length > 1) continue;
    cola.push(c); porPilar[c.pilar]++;
  }
  // rellenar si faltó
  // sin relleno suelto: mantener calidad del pilar

  const lote = [];
  let intentos = 0;
  for (const e of cola) {
    if (lote.length >= MAX) break;
    if (++intentos > MAX * 6) break;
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
        try { await descargarImagen(url, dest, e.link); bajadas.push(nombre); } catch {}
      }
      if (bajadas.length === 0) throw new Error('sin imagenes descargables');
      const hechos = art.parrafos.slice(0, 8).map((p) => '- ' + p).join('\n');
      const nota = `Fuente: ${e.medio} (${e.link}). Hechos extraidos de la fuente (resumir y reescribir con voz propia, NO copiar):\n${hechos}`;
      const cat = blogCatPara(e.pilar, e.title);
      lote.push({ tema: e.title, cat, slug, nota, source_url: e.link, imgs: bajadas, img_dir: dir, pilar: e.pilar, medio: e.medio });
      console.log(`  OK [${cat}/${e.pilar}] ${slug} (${art.parrafos.length}p, ${bajadas.length}img) <- ${e.medio}`);
    } catch (err) {
      console.log(`  DESCARTADO ${e.title.slice(0, 70)} :: ${err.message}`);
    }
  }

  if (lote.length < 2) { console.error(`\nFATAL: solo ${lote.length} notas validas. No se escribe lote.`); process.exit(1); }
  if (DRY) { console.log('\nDRY-RUN: no se escribe'); console.log(JSON.stringify(lote.map(l=>({cat:l.cat,pilar:l.pilar,slug:l.slug,imgs:l.imgs.length,medio:l.medio})),null,2)); return; }
  // backup del lote anterior (evita perder lote diario si se solapan)
  if (fs.existsSync(LOTE)) {
    try { fs.copyFileSync(LOTE, path.join(PUBLIC, 'lote_diario_backup.json')); } catch {}
  }
  fs.writeFileSync(LOTE, JSON.stringify(lote, null, 2), 'utf8');
  fs.writeFileSync(ESTADO, JSON.stringify({ fecha: new Date().toISOString().slice(0,10), generado: new Date().toISOString(), modo: 'viral', pilar: PILAR, titulos: lote.map(l=>({slug:l.slug,cat:l.cat,pilar:l.pilar,medio:l.medio,source:l.source_url})) }, null, 2), 'utf8');
  console.log(`\nLote escrito: ${LOTE} (${lote.length} notas).`);
}

main().catch((e) => { console.error('FATAL:', e); process.exit(1); });


