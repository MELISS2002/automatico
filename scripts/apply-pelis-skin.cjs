// Aplica la piel Salud Clara a /pelis/ sin tocar la lógica del reproductor.
// Añade el bloque CSS al final de style.css y el botón de tema en index.html.
const fs = require('fs');

const skin = fs.readFileSync('public/pelis/css/salud-clara-skin.css', 'utf8');
const marker = '/* === SKIN-SALUD-CLARA === */';
const cssPath = 'public/pelis/css/style.css';
let css = fs.readFileSync(cssPath, 'utf8');
const idx = css.indexOf(marker);
if (idx >= 0) css = css.slice(0, idx);
css = css.trimEnd() + '\n\n' + marker + '\n' + skin.trim() + '\n';
fs.writeFileSync(cssPath, css, 'utf8');

const htmlPath = 'public/pelis/index.html';
let html = fs.readFileSync(htmlPath, 'utf8');
if (!html.includes('data-theme-init')) {
  const themeScript = `<script data-theme-init>\n(function(){try{var t=localStorage.getItem('theme');if(t!=='light'&&t!=='dark')t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','light');}})();\n</script>\n`;
  html = html.replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" />\n' + themeScript);
}
if (!html.includes('data-theme-toggle')) {
  const btn = `<button type="button" class="theme-toggle" data-theme-toggle aria-label="Cambiar a tema oscuro">◐</button>`;
  html = html.replace('</div>\n  </header>', btn + '\n    </div>\n  </header>');
  if (!html.includes('data-theme-toggle')) {
    html = html.replace('</header>', btn + '\n  </header>');
  }
  const toggleScript = `<script data-theme-toggle-js>\ndocument.addEventListener('click',function(e){var b=e.target.closest('[data-theme-toggle]');if(!b)return;var r=document.documentElement,n=r.getAttribute('data-theme')==='dark'?'light':'dark';r.setAttribute('data-theme',n);try{localStorage.setItem('theme',n);}catch(e){}b.setAttribute('aria-label',n==='dark'?'Cambiar a tema claro':'Cambiar a tema oscuro');});\n</script>\n`;
  html = html.replace('<script src="js/app.js"></script>', '<script src="js/app.js"></script>\n' + toggleScript);
}
fs.writeFileSync(htmlPath, html, 'utf8');
console.log('[pelis-skin] CSS', css.length, 'HTML', html.length, 'toggle', html.includes('data-theme-toggle'));
