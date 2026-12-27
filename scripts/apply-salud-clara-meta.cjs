// Aplica metadatos UltimoLive (Salud Clara) al index.html raíz sin dañar UTF-8.
const fs = require('fs');
const file = 'index.html';
let s = fs.readFileSync(file, 'utf8');
const reps = [
  ['<title>UltimoLive — Noticias deportivas, resultados y transmisiones en vivo</title>', '<title>UltimoLive — Noticias, películas y series en español</title>'],
  ['content="UltimoLive: las últimas noticias deportivas, resultados en vivo, análisis y guías prácticas en español. Información actualizada para estar siempre al día."', 'content="UltimoLive: noticias de actualidad, guías prácticas, películas y series online en español. Todo en un solo lugar."'],
  ['href="https://ultimolive.pages.dev/"', 'href="https://automatico.pages.dev/inicio"'],
  ['content="UltimoLive — Noticias deportivas, resultados y transmisiones en vivo"', 'content="UltimoLive — Noticias, películas y series en español"'],
  ['content="UltimoLive: las últimas noticias deportivas, resultados en vivo, análisis y guías prácticas en español."', 'content="Noticias de actualidad, guías prácticas, películas y series online en español."'],
  ['content="https://ultimolive.pages.dev/"', 'content="https://automatico.pages.dev/inicio"'],
  ['content="https://ultimolive.pages.dev/dd.webp"', 'content="https://automatico.pages.dev/dd.webp"'],
  ['content="UltimoLive: las últimas noticias deportivas, resultados en vivo y transmisiones en directo."', 'content="Noticias de actualidad, guías prácticas, películas y series online en español."'],
  ['"description": "Noticias deportivas, resultados en vivo y guías prácticas en español."', '"description": "Noticias de actualidad, guías prácticas y catálogo de películas y series en español."'],
  ['"url": "https://ultimolive.pages.dev/"', '"url": "https://automatico.pages.dev/inicio"'],
];
let n = 0;
for (const [a, b] of reps) {
  while (s.includes(a)) { s = s.split(a).join(b); n++; }
}
fs.writeFileSync(file, s, 'utf8');
console.log('[meta] reemplazos:', n);
