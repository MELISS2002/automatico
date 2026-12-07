# Estrategia de rentabilidad y tráfico — UltimoLive

Fecha: 2026-12-07 · Sitio: https://automatico.pages.dev · Repo: `automatico-main`

## 1. Qué existe ya (activos)

| Activo | Estado | Dónde |
|---|---|---|
| 5 notas reales/día (Perú) con imágenes propias | ✅ funcionando | `public/posts/` + `_correr_diario.bat` |
| Catálogo `/pelis/` con 7.207 películas y 404 series | ✅ online | `public/pelis/` |
| Cuenta AdSense (pub-5634091835281348) | ✅ declarada en `ads.txt` + script en `/pelis/` | `public/ads.txt` |
| Página de Facebook conectada (VitalNatur, id 622950457559033) | ✅ token Graph API válido | `C:\Users\dza\AppData\Local\Cline\fb_token.txt` |
| Bot de distribución diaria (FB + Telegram + IndexNow) | ✅ nuevo | `scripts/bot_distribucion.ps1` |
| Monetización + enlazado interno en cada nota | ✅ nuevo | `public/monetizacion.py` + `public/monetizacion.json` |
| Sitemap, robots, OG, JSON-LD, barra de compartir | ✅ | `public/sitemap.xml`, `inject-share-meta.py` |
| IndexNow (Bing/Yandex) | ✅ clave publicada | `public/640c4de2706a5923bebb6cf7547ebff6.txt` |
| Lote diario automático desde RSS Perú | ✅ nuevo | `scripts/preparar_lote_hoy.cjs` |
| Tarea programada diaria 07:00 | ✅ registrada | Programador: `UltimoLive_Diario_Auto` |

El embudo queda así:

```
Facebook / Telegram / Bing / Google
        ↓
Nota del día (contenido propio, indexable)
        ↓  (bloque "Más en UltimoLive" + "Sigue leyendo")
Catálogo /pelis/  ← páginas con más RPM y más navegación
        ↓
AdSense + afiliados
```

## 2. Palanca 1 — AdSense (ingreso base)

Hoy el script de AdSense se carga en `/pelis/` pero **no hay unidades `<ins>`**, así que no se muestra publicidad (los `div-gpt-ad-*` no tienen GPT configurado). El blog de noticias tampoco tenía AdSense hasta hoy.

Pasos (10 minutos, en la cuenta de AdSense):

1. **Auto ads**: AdSense → *Sitios* → `automatico.pages.dev` → activar *Anuncios automáticos*. El script ya está en todas las notas nuevas (`monetizacion.py` lo inyecta en el `<head>`).
2. **Unidad manual** (mejor RPM y control): AdSense → *Anuncios* → *Por unidad* → **Anuncio de display** → copiar el `data-ad-slot`.
3. Pegarlo en `public/monetizacion.json`:
   ```json
   "slots": { "articulo": "1234567890", "final": "" }
   ```
4. Correr `python public\monetizacion.py --lote` (o esperar el bot diario) y hacer commit.

Reglas para no ser baneado:
- Contenido propio y sustancial: las notas ya son redactadas, con fuentes y 3 imágenes locales.
- No poner anuncios encima del titular ni simular clicks; 1 unidad por artículo + 1 al final es suficiente.
- No comprar tráfico ni usar bots de clics: AdSense lo detecta y cierra la cuenta.

## 3. Palanca 2 — Afiliados (ingreso variable)

`monetizacion.json` → `afiliados` ya soporta el bloque completo con `rel="sponsored nofollow"` y aviso legal automático:

```json
"afiliados": {
  "enabled": true,
  "items": [
    { "titulo": "Curso de minería formal", "url": "https://hotmart.com/...?ref=XXXX", "descripcion": "..." }
  ]
}
```

Dónde encaja mejor:
- **Hotmart / Amazon Afiliados**: notas de salud, tecnología, minería/formalización, turismo.
- **AliExpress Portals**: notas de consumo/tecnología (el repo ya tiene la skill `landing-afiliado` para landings).
- Regla de oro: solo productos que la nota menciona o resuelve; el afiliado no debe romper la lectura.

## 4. Palanca 3 — Tráfico (sin bots falsos)

### 4.1 Facebook (ya automatizado)
- El bot publica **solo el lote del día** (antes intentaba publicar 140+ notas de golpe: eso quema la página).
- Cadencia recomendada: **5/día** en franjas 07:00, 11:00, 14:00, 18:00, 21:00 (Perú).
- Formato: enlace con resumen (lo hace el script) + 1 de cada 5 como *foto + pregunta* para forzar comentarios.
- Responder comentarios en la primera hora: Meta premia la conversación temprana.
- Grupos peruanos de noticias: 2 publicaciones/día **solo donde las reglas permitan enlaces**; si no, publicar el texto y el enlace en el primer comentario.

### 4.2 Telegram / WhatsApp (canal propio)
1. Crear canal `UltimoLive Perú` (público).
2. Configurar variables de entorno en la máquina:
   ```
   TELEGRAM_BOT_TOKEN=123456:ABC...
   TELEGRAM_CHAT_ID=-100...
   ```
3. El bot ya manda un mensaje diario con las 5 notas; a partir de ahí, crece el canal con el mismo contenido (cero costo).
4. Crear también un **Canal de WhatsApp** y pegar el enlace en el pie de las notas (`monetizacion.json` → `redes`).

### 4.3 Buscadores
- **IndexNow**: implementado; avisa a Bing/Yandex en segundos tras cada publicación (Bing alimenta también ChatGPT/Copilot).
- **Google Search Console**: sitemap `https://automatico.pages.dev/sitemap.xml` ya enviado; revisar *Páginas > Indexación* 1 vez por semana.
- Títulos con intención: "qué es / cuándo / horario / precio / dónde ver" (ya se usa).

### 4.4 Cross-promo interno (nuevo)
Cada nota ahora empuja a `/pelis/` y a la portada, y enlaza 3 notas relacionadas con miniatura → menos rebote, más páginas/sesión, mejor RPM del catálogo.

### 4.5 Video corto (opcional, alto retorno)
Reutilizar la nota del día en un Short/Reel de 25-40 s (imagen + 3 frases + CTA al link en bio). Se puede generar con `fal-ai` (voz + imágenes) y publicar en YouTube Shorts, TikTok y Reels. Empezar con 1/día solo si hay tiempo; no antes de estabilizar FB.

## 5. Automatización (bot diario, sin intervención)

Programador de tareas de Windows → **UltimoLive_Diario_Auto**, todos los días 07:00
(`Solo interactivo`: necesita la sesión abierta por Chrome/DeepSeek).

```
scripts\rutina_diaria_auto.ps1
  ├─ deepseek-stack.ps1                 (levanta Chrome :9222 + API :8765 si está caído)
  ├─ preparar_lote_hoy.cjs              (RSS Perú → 5 notas reales + imágenes JPEG)   ← NUEVO
  │     · descarta temas ya publicados (slug/parafraseo) y notas de otros países
  │     · descarga og:image/cuerpo, valida dimensiones con ffprobe y convierte a JPEG
  │     · si no logra 3+ notas válidas NO escribe lote y aborta (nunca repite)
  └─ public\publicar_diario.ps1
        ├─ crear_lote_v2.py             (redacción con DeepSeek local)
        ├─ chequear_lote.py             (control de calidad: 0 pollinations, imgs locales)
        ├─ inject-share-meta.py         (OG + barra compartir)
        ├─ monetizacion.py --lote       (promos + relacionadas + AdSense)           ← NUEVO
        ├─ commit quirúrgico + push
        └─ scripts\bot_distribucion.ps1 (Facebook + Telegram + IndexNow)            ← NUEVO
```

Comandos útiles:

```powershell
# ejecutar el ciclo completo ahora (prueba)
powershell -ExecutionPolicy Bypass -File scripts\rutina_diaria_auto.ps1

# solo armar el lote del día y ver qué notas saldrían
node scripts\preparar_lote_hoy.cjs --dry-run

# desactivar el bot diario
schtasks /delete /tn "UltimoLive_Diario_Auto" /f

# distribuir un lote ya publicado (sin volver a redactar)
powershell -ExecutionPolicy Bypass -File scripts\bot_distribucion.ps1
```

Logs: `%LOCALAPPDATA%\Temp\opencode\rutina_auto.log`, `publicar_diario.log` y `bot_distribucion.log`.

## 6. Métricas y metas (30 / 60 / 90 días)

| Métrica | Hoy (base) | 30 días | 60 días | 90 días |
|---|---|---|---|---|
| Sesiones/mes (Cloudflare Analytics) | medir | +40 % | +120 % | +250 % |
| Seguidores Facebook | medir | +300 | +1.000 | +3.000 |
| Páginas/sesión | ~1,1 | 1,4 | 1,6 | 1,8 |
| RPM (AdSense, USD) | ~0 | 0,30 | 0,60 | 1,00 |
| Ingreso mensual (USD) | ~0 | 5-15 | 20-50 | 60-150 |

Cómo medir: Cloudflare → *Analytics*; AdSense → *Rendimiento* por URL; Facebook → *Insights* de la página; Search Console → *Consultas*.

## 7. Qué NO hacer (riesgo de ban)

- Comprar seguidores, likes, views o tráfico bot.
- Granjas de clics / "PTC" / popunders agresivos.
- Copiar notas de otros medios sin reescribir (contenido duplicado → AdSense rechaza el sitio).
- Publicar 140 notas de golpe en Facebook (parece spam; por eso el bot ahora limita al lote del día).

## 8. Orden de ejecución recomendado

1. **Hoy**: revisar que las 5 notas con el nuevo bloque carguen bien (hecho), activar Auto ads en AdSense.
2. **Semana 1**: crear la unidad de display y pegar el `data-ad-slot`; crear canal de Telegram y poner las variables.
3. **Semana 2**: 2 grupos de Facebook/día + canal de WhatsApp; revisar Search Console.
4. **Semana 3**: activar afiliados en 2-3 notas de salud/tecnología y medir CTR.
5. **Semana 4**: decidir si se suma video corto según tiempo y resultados.
