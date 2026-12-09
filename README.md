# UltimoLive

Sitio web de noticias deportivas, resultados y transmisiones en vivo, desplegado en **Cloudflare Pages** en [automatico.pages.dev](https://automatico.pages.dev/).

## 🚀 Tecnologías

- **Frontend**: React 19 + Vite 6 (SPA)
- **Enrutado**: React Router
- **Estilos**: CSS + Tailwind
- **Deploy**: Cloudflare Pages (GitHub integrado, auto-build en cada `push` a `main`)

## 📁 Estructura del proyecto

```
├── public/
│   ├── posts/              # Artículos en HTML estático (SEO-friendly)
│   │   ├── home.json       # Noticias del inicio
│   │   ├── gana.json       # Artículos de "Gana"
│   │   ├── salud.json      # Artículos de "Salud"
│   │   └── <slug>/index.html
│   ├── auto.py             # Publicador automático (Selenium + DeepSeek)
│   ├── auto1.py            # Versión batch del publicador
│   ├── fb_post_articulos.py # Publicador de artículos en Facebook (Graph API)
│   ├── agenda.html         # Calendario deportivo (iframe en el home)
│   ├── sitemap.xml         # Generado por scripts/generate_sitemap.py
│   └── robots.txt
├── src/
│   ├── App.jsx             # Página de inicio
│   ├── components/         # Header, Footer, NewsGrid, etc.
│   └── pages/              # About, Contact, Gana, Salud, Canales, Terms, PrivacyPolicy
├── scripts/
│   ├── generate_sitemap.py # Regenera sitemap.xml + robots.txt
│   └── cleanup_content.py  # Elimina/renombra artículos (uso puntual)
└── .github/workflows/
    └── sitemap.yml         # Regenera el sitemap en cada push a main
```

## ✍️ Publicar un artículo

El flujo de publicación usa `public/auto.py` (requiere **Chrome abierto en el puerto 9222** con la sesión de DeepSeek iniciada):

```bash
# Artículo individual
python public/auto.py

# Varios artículos por lotes (categorías: home, salud, gana)
python public/auto1.py "Título 1::home" "Título 2::salud"
python public/auto1.py --file titulos.txt
```

El script genera el HTML del artículo con DeepSeek, lo guarda en `public/posts/<slug>/`, actualiza el JSON correspondiente, **regenera el sitemap** y hace `git push`. Cloudflare Pages despliega automáticamente.

## 📘 Publicar en Facebook

Cada vez que `auto.py` o `auto1.py` crea un artículo nuevo y lo sube a GitHub, también intenta publicarlo en la **Página de Facebook de UltimoLive** (`PAGE_ID = 622950457559033`) mediante Facebook Graph API (`/v19.0/{page_id}/feed`).

También puedes publicar solo los artículos que aún no estén en Facebook:

```bash
# Publica todos los artículos nuevos de home.json, salud.json y gana.json
python public/fb_post_articulos.py
```

### Cómo funciona
- Lee los artículos de `public/posts/{home,salud,gana}.json`.
- Construye el enlace `https://automatico.pages.dev/posts/<slug>/` y lo publica con el extracto + título.
- Evita duplicados: lleva un registro de los enlaces ya publicados en `C:/Users/dza/AppData/Local/Cline/fb_articulos_posted.txt` y deja un registro en `fb_articulos_post_log.txt`.
- Reintenta automáticamente ante fallos temporales (rate-limit, red).

### Requisitos
Necesitas un **token de acceso de Página** de Facebook con el permiso `pages_manage_posts`, guardado en:
```
C:/Users/dza/AppData/Local/Cline/fb_token.txt
```
Es el mismo token y misma Página que usan los scripts existentes `fb_post_all.py` / `fb_post_2026.py` (fuera del repo). Si el token expira, renuévalo desde las herramientas de desarrollador de Facebook y reemplaza el contenido de `fb_token.txt`.

> ⚠️ El enlace del artículo debe estar ya desplegado en Cloudflare Pages (después del `git push`) para que Facebook pueda abrirlo al compartirlo.

## 🔧 Desarrollo local

```bash
npm install
npm run dev        # servidor de desarrollo
npm run build      # build de producción en dist/
npm run lint       # ESLint
```

## 🔍 SEO y mantenimiento

- `scripts/generate_sitemap.py` genera `public/sitemap.xml` (todas las URLs) y `public/robots.txt`. Se ejecuta automáticamente en cada push vía GitHub Actions.
- El `index.html` raíz incluye metadatos Open Graph, Twitter Card y JSON-LD en español.
- Al crear artículos nuevos, `auto.py` regenera el sitemap antes del commit para que Google pueda indexarlos.

## ⚠️ Notas

- `config_geniptv.json` y las listas `.m3u` son archivos de trabajo locales del scraper de canales; no se usan en la app.
- Antes de publicar contenido de salud, evita titulares tipo "cura milagrosa" para no incumplir las políticas de Google AdSense.
