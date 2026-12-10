// reparar-acentos.cjs - repara el texto corrompido ("?" donde iban acentos y comillas)
// de los 5 articulos del lote del 10-dic y sus ficheros derivados.
//
// Paso 1) FRASES: reemplazos literales de comillas «» y del separador "·"
// Paso 2) PALABRAS: para cada palabra con "?" genera variantes (acentos, enie,
//         apostrofe) y elige la que exista en el lexicon del blog (mayor frecuencia).
//         MAPA_MANUAL cubre lo que no esta en el lexicon (nombres, futuros, etc.)
// Paso 3) Reporta todo "?" que quede sin tocar (para revision).
//
// Uso:
//   node reparar-acentos.cjs              # dry-run
//   node reparar-acentos.cjs --aplicar    # escribe (deja .bak-acento al lado)
const fs = require('fs');
const path = require('path');

const PUBLIC = 'C:/Users/dza/Documents/automatico-main/public';
const APLICAR = process.argv.includes('--aplicar');

// ---------------- 1) frases (comillas y separador) ----------------
const FRASES = [
  // Microsoft / neuralese (lo mas especifico primero)
  ['?denominado <strong>?neuralese?</strong>?', '«denominado <strong>neuralese</strong>»'],
  ['denominado ?neuralese??', 'denominado «neuralese»'],
  ['llamado ?neuralese?', 'llamado «neuralese»'],
  ['llamado ?neu…', 'llamado «neu…'],
  ['el ?neuralese?,', 'el «neuralese»,'],
  ['?La seguridad de la IA no puede esperar?', '«La seguridad de la IA no puede esperar»'],
  ['?para evitar ser supervisados?', '«para evitar ser supervisados»'],
  ['?no logra seguir el ritmo?', '«no logra seguir el ritmo»'],
  ['?capaz de ejecutar acciones por su cuenta?', '«capaz de ejecutar acciones por su cuenta»'],
  ['IA ?est?n empezando', 'IA «están empezando'],
  ['los humanos no comprenden?.', 'los humanos no comprenden».'],
  // Mega Millions
  ['?<strong>29, 32, 42, 45 y 57</strong>?', '«<strong>29, 32, 42, 45 y 57</strong>»'],
  ['principales ?29, 32, 42, 45 y 57?', 'principales «29, 32, 42, 45 y 57»'],
  // Telescopio
  ['?acantilados c?smicos?', '«acantilados cósmicos»'],
  // Rescate de bisontes
  ['?un macho adulto puede superar los <strong>800 kilos</strong>?', '«un macho adulto puede superar los <strong>800 kilos</strong>»'],
  ['?un macho adulto puede superar los 800 kilos?', '«un macho adulto puede superar los 800 kilos»'],
  // Ataque hutí
  ['?Se ha convertido en un objetivo leg?timo para nuestras fuerzas?', '«Se ha convertido en un objetivo legítimo para nuestras fuerzas»'],
  ['?los trabajos de reparaci?n de los da?os considerables comenzar?n ma?ana?', '«los trabajos de reparación de los daños considerables comenzarán mañana»'],
  ['?da?os materiales?', '«daños materiales»'],
  ['?evacuaci?n inmediata?', '«evacuación inmediata»'],
  ['?objetivo leg?timo?', '«objetivo legítimo»'],
  // barra superior
  ['UltimoLive ? Mundo', 'UltimoLive · Mundo'],
  ['UltimoLive ? Econom?a', 'UltimoLive · Economía'],
];

// ---------------- 2) correcciones manuales por palabra ----------------
const MAPA_MANUAL = {
  'V?a': 'Vía', 'L?ctea': 'Láctea', 'V?rgenes': 'Vírgenes',
  'hut?': 'hutí', 'hut?es': 'hutíes',
  'abri?': 'abrió', 'acert?': 'acertó', 'capt?': 'captó', 'vendi?': 'vendió',
  'public?': 'publicó', 'buscar?': 'buscará', 'observar?': 'observará',
  'estudiar?': 'estudiará', 'necesit?': 'necesitó',
  'Loter?a': 'Lotería', 'loter?as': 'loterías', "Casey?s": "Casey's",
  'panor?mica': 'panorámica', 'panor?micas': 'panorámicas', 'panor?': 'panorámica',
  'c?mulos': 'cúmulos', 're?nen': 'reúnen', 'l?gicos': 'lógicos',
  'Miros?awiec': 'Mirosławiec', 'G?rny': 'Górny', 'S?awomir': 'Sławomir',
  'gr?a': 'grúa', 'mam?fero': 'mamífero', 'bal?sticos': 'balísticos',
  'in?dito': 'inédito', 'da?ada': 'dañada', 'ic?nico': 'icónico',
  'yemen?es': 'yemeníes', 'c?smicos': 'cósmicos', 'c?smicos?': 'cósmicos',
  '?da?os': 'daños', '?evacuaci?n': 'evacuación', '?est?n': 'están',
  '?neuralese?': 'neuralese', '?neuralese??': 'neuralese',
  'compa??a': 'compañía',
};

const lote = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'lote_diario.json'), 'utf8'));
const SLUGS = lote.map(x => x.slug);

// ---------------- lexicon ----------------
const lex = new Map();
const postsDir = path.join(PUBLIC, 'posts');
for (const d of fs.readdirSync(postsDir)) {
  const p = path.join(postsDir, d, 'index.html');
  if (!fs.existsSync(p)) continue;
  const html = fs.readFileSync(p, 'utf8');
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
  for (const w of text.match(/[A-Za-zÁÉÍÓÚÑÜáéíóúñü]{2,}/g) || []) {
    const k = w.toLowerCase();
    lex.set(k, (lex.get(k) || 0) + 1);
  }
}
console.log('lexicon:', lex.size, 'palabras');

// ---------------- candidatos ----------------
const SUST = ['á', 'é', 'í', 'ó', 'ú', 'ñ', 'ü', "'", '¿', '¡', ''];
function variantes(word) {
  const pos = [];
  for (let i = 0; i < word.length; i++) if (word[i] === '?') pos.push(i);
  if (!pos.length || pos.length > 3) return [];
  let combos = [[]];
  for (let r = 0; r < pos.length; r++) {
    const next = [];
    for (const base of combos) for (const c of SUST) next.push([...base, c]);
    combos = next;
  }
  return combos.map(combo => {
    let k = 0;
    return word.split('').map(ch => (ch === '?' ? combo[k++] : ch)).join('');
  });
}

const resumen = new Map();
const pendientes = [];
const restantes = [];
const cuenta = (map, k) => map.set(k, (map.get(k) || 0) + 1);

function rangosURL(texto) {
  const ranges = [];
  const re = /https?:\/\/[^\s"'<>)]*/g;
  let m;
  while ((m = re.exec(texto))) ranges.push([m.index, m.index + m[0].length]);
  return ranges;
}
const dentro = (ranges, i) => ranges.some(([a, b]) => i >= a && i < b);

function aplicarFrases(s) {
  let out = s;
  for (const [de, a] of FRASES) {
    if (out.includes(de)) {
      const n = out.split(de).length - 1;
      out = out.split(de).join(a);
      cuenta(resumen, `FRASE ${de.slice(0, 46)} -> ${a.slice(0, 46)}  x${n}`);
    }
  }
  return out;
}

function repararPalabras(s, origen) {
  const ranges = rangosURL(s);
  return s.replace(/[A-Za-zÁÉÍÓÚÑÜáéíóúñüÀ-ÿ?][A-Za-zÁÉÍÓÚÑÜáéíóúñüÀ-ÿ?'?]*[A-Za-zÁÉÍÓÚÑÜáéíóúñüÀ-ÿ?]/g, (palabra, off) => {
    if (!palabra.includes('?')) return palabra;
    if (dentro(ranges, off)) return palabra;
    if (MAPA_MANUAL[palabra]) {
      cuenta(resumen, `${palabra} -> ${MAPA_MANUAL[palabra]}  [manual]`);
      return MAPA_MANUAL[palabra];
    }
    const cands = variantes(palabra).filter(v => v !== palabra && !v.includes('?') && !v.includes('undefined'));
    let mejor = null, mejorScore = 0;
    for (const c of cands) {
      const sc = lex.get(c.toLowerCase()) || 0;
      if (sc > mejorScore) { mejorScore = sc; mejor = c; }
    }
    if (mejor) {
      cuenta(resumen, `${palabra} -> ${mejor}  (${mejorScore})`);
      return mejor;
    }
    pendientes.push({ origen, palabra });
    return palabra;
  });
}

// ---------------- archivos ----------------
const archivos = [];
archivos.push({ p: path.join(PUBLIC, 'lote_diario.json'), etiqueta: 'lote_diario.json', texto: true });
archivos.push({ p: path.join(PUBLIC, 'lote_estado.json'), etiqueta: 'lote_estado.json', json: true, slugs: SLUGS, campos: ['tema'] });
SLUGS.forEach(s => {
  const p = path.join(PUBLIC, 'posts', s, 'index.html');
  if (fs.existsSync(p)) archivos.push({ p, etiqueta: s + '/index.html', texto: true });
});
['home.json', 'gana.json'].forEach(f => {
  const p = path.join(postsDir, f);
  if (fs.existsSync(p)) archivos.push({ p, etiqueta: f, json: true, slugs: SLUGS, campos: ['title', 'excerpt'] });
});

let cambios = 0;
for (const a of archivos) {
  const original = fs.readFileSync(a.p, 'utf8');
  let texto = original;

  if (a.json) {
    const arr = JSON.parse(original);
    const items = Array.isArray(arr) ? arr : (arr.usados || []);
    items.forEach(x => {
      if (!x || !a.slugs.includes(x.slug)) return;
      for (const campo of a.campos) {
        if (!x[campo] || !x[campo].includes('?')) continue;
        const limpio = aplicarFrases(x[campo]);
        const nuevo = repararPalabras(limpio, a.etiqueta + ':' + campo);
        if (nuevo !== x[campo]) {
          const crudo = JSON.stringify(x[campo]);
          if (texto.includes(crudo)) texto = texto.split(crudo).join(JSON.stringify(nuevo));
          else console.log('  !! string crudo no encontrado:', a.etiqueta, campo);
          x[campo] = nuevo;
        }
      }
    });
  } else {
    texto = repararPalabras(aplicarFrases(original), a.etiqueta);
  }

  if (texto !== original) {
    cambios++;
    if (APLICAR) {
      fs.writeFileSync(a.p + '.bak-acento', original, 'utf8');
      fs.writeFileSync(a.p, texto, 'utf8');
      console.log('  REPARADO  ' + a.etiqueta);
    } else {
      console.log('  (dry-run) repararia  ' + a.etiqueta);
    }
    // reportar todos los "?" que quedan (sin tocar URLs)
    const ranges = rangosURL(texto);
    const re = /\S*\?\S*/g;
    let m;
    while ((m = re.exec(texto))) {
      const rel = m[0].indexOf('?');
      if (dentro(ranges, m.index + rel)) continue;
      const i = m.index + rel;
      const ctx = texto.slice(Math.max(0, i - 60), Math.min(texto.length, i + 60)).replace(/\s+/g, ' ');
      restantes.push(a.etiqueta + ' :: ...' + ctx + '...');
    }
  }
}

console.log('\n=== resolucion (' + resumen.size + ' reglas) ===');
[...resumen.entries()].sort().forEach(([k, n]) => console.log('  ' + k));
console.log('\n=== pendientes sin resolver (' + pendientes.length + ') ===');
const vistos = new Set();
pendientes.forEach(x => { if (vistos.has(x.palabra)) return; vistos.add(x.palabra); console.log('  ' + JSON.stringify(x.palabra) + '  <- ' + x.origen); });
console.log('\n=== "?" que quedan (' + restantes.length + ' apariciones) ===');
restantes.forEach(r => console.log('  ' + r));
console.log('\narchivos con cambios:', cambios, '| APLICAR =', APLICAR);
