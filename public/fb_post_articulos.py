"""
Publicador de artículos a Facebook (Página UltimoLive / VitalNatur)
Lee public/posts/{home,salud,gana}.json y publica enlaces en la Página.

- Token: C:/Users/dza/AppData/Local/Cline/fb_token.txt (Page token, pages_manage_posts)
- Publica como FOTO (imagen real del artículo) con el enlace en el caption,
  para que la imagen SIEMPRE sea la del artículo (no una genérica cacheada).
  Si la foto falla, cae a link-post.
- Dedup: C:/Users/dza/AppData/Local/Cline/fb_articulos_posted.txt
"""

import argparse
import datetime
import json
import os
import sys
import time
import urllib.request
import urllib.parse
import urllib.error

# consola Windows (cp1252) no puede imprimir emojis -> no romper el script
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

REPO_PATH = os.path.dirname(os.path.abspath(__file__))
POSTS_DIR = os.path.join(REPO_PATH, "posts")
JSON_FILES = {
    "salud": os.path.join(POSTS_DIR, "salud.json"),
    "home": os.path.join(POSTS_DIR, "home.json"),
    "gana": os.path.join(POSTS_DIR, "gana.json"),
}

FB_TOKEN_FILE = r"C:/Users/dza/AppData/Local/Cline/fb_token.txt"
PAGE_ID = "622950457559033"
GRAPH_VERSION = "v19.0"
BASE_URL = "https://automatico.pages.dev"

DONE_FILE = r"C:/Users/dza/AppData/Local/Cline/fb_articulos_posted.txt"
LOG_FILE = r"C:\Users\dza\AppData\Local\Cline\fb_articulos_post_log.txt"

DELAY_SEGUNDOS = 2
REINTENTOS = 2
TIMEOUT = 30
# Preferencia del usuario (2026-12-15): publicar como LINK (la tarjeta muestra la foto),
# no como foto suelta con el resumen aparte. --foto fuerza el modo foto.
FORZAR_FOTO = False
# Campaña UTM del link. Cambiarla fuerza a Facebook a scrapear de nuevo la URL
# (FB cachea la vista previa por URL exacta).
UTM_CAMPAIGN = "diario"

# CTAs y ganchos variados para no sonar robótico/repetido
CTAS = [
    "Lee la nota completa aquí:",
    "Mira todos los detalles aquí:",
    "Conoce la historia completa aquí:",
    "Entérate de todo aquí:",
    "Sigue leyendo aquí:",
    "Toda la información aquí:",
]
LEADS = {
    "home": ["📰", "🔎", "📌", "🌎"],
    "salud": ["🩺", "💡", "📌", "🧠"],
    "gana": ["💰", "📊", "📌", "💡"],
}


def _log(mensaje):
    with open(LOG_FILE, "a", encoding="utf-8") as f:
        f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {mensaje}\n")


def _cargar_token():
    with open(FB_TOKEN_FILE, encoding="utf-8") as f:
        return f.read().strip()


def _ya_publicado(url):
    if not os.path.exists(DONE_FILE):
        return False
    with open(DONE_FILE, encoding="utf-8") as f:
        return url in {line.strip() for line in f if line.strip()}


def _marcar_publicado(url):
    with open(DONE_FILE, "a", encoding="utf-8") as f:
        f.write(url + "\n")


def _resolver_imagen(entrada):
    """Devuelve URL absoluta de la imagen del artículo (la real), o None."""
    slug = entrada.get("slug", "")
    thumb = (entrada.get("thumbnail") or "").strip()
    # version anti-cache CDN: usa mtime del archivo local (evita que FB baje una copia vieja)
    nombre = thumb.lstrip("./") if thumb and not thumb.startswith(("http://", "https://", "/")) else "imagen1.jpg"
    ver = ""
    local = os.path.join(POSTS_DIR, slug, nombre)
    if os.path.isfile(local):
        ver = "?v=" + str(int(os.path.getmtime(local)))
    # 1) thumbnail absoluto http(s)
    if thumb.startswith("http://") or thumb.startswith("https://"):
        return thumb
    # 2) thumbnail relativo (ej. imagen1.jpg) dentro del post
    if thumb and not thumb.startswith("/"):
        return f"{BASE_URL}/posts/{slug}/{nombre}{ver}"
    if thumb.startswith("/"):
        return f"{BASE_URL}{thumb}{ver}"
    # 3) fallback convencional
    return f"{BASE_URL}/posts/{slug}/imagen1.jpg{ver}"


def _imagen_valida(url):
    """Comprueba que la URL sirva un JPEG real (no el PNG 1x1 placeholder)."""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=20) as r:
            head = r.read(3)
            cl = r.headers.get("Content-Length")
        if head[:2] != b"\xff\xd8":
            print(f"[warn] Imagen no es JPEG (magic {head.hex()}): {url}")
            return False
        if cl is not None and int(cl) < 10000:
            print(f"[warn] Imagen demasiado pequena ({cl} bytes): {url}")
            return False
        return True
    except Exception as e:
        print(f"[warn] No pude validar la imagen {url}: {e}")
        return False


def _limpiar_excerpt(excerpt, title=""):
    t = (excerpt or "").strip()
    for bad in ["Redacción:", "Redaccion:", "Fuente:", "Crédito:", "Credito:"]:
        if t.lower().startswith(bad.lower()):
            t = t[len(bad):].strip(" -:\n")
    # si el excerpt repite el título casi igual, recortarlo
    if title:
        tt = title.strip().lower()[:60]
        if tt and t.lower().startswith(tt):
            t = t[len(tt):].lstrip(" :-–—\n")
    t = " ".join(t.split())
    if len(t) > 320:
        t = t[:317].rstrip() + "..."
    return t


def _build_mensaje(entrada, categoria, idx=0):
    slug = entrada.get("slug", "")
    title = (entrada.get("title") or slug).strip()
    excerpt = _limpiar_excerpt(entrada.get("excerpt") or "", title)
    url_share = f"{BASE_URL}/posts/{slug}/?utm_source=facebook&utm_medium=social&utm_campaign={UTM_CAMPAIGN}"
    hashtags = {
        "home": "#Noticias #Actualidad #Peru #UltimoLive",
        "salud": "#Salud #Bienestar #VidaSana #UltimoLive",
        "gana": "#Economia #Finanzas #Dinero #UltimoLive",
    }.get(categoria, "#Noticias #UltimoLive")
    cta = CTAS[idx % len(CTAS)]
    # formato pedido: SOLO resumen + link (la tarjeta del link ya trae la foto y el titulo)
    if excerpt:
        mensaje = f"{excerpt}\n\n👉 {cta}\n{url_share}\n\n{hashtags}"
    else:
        mensaje = f"👉 {cta}\n{url_share}\n\n{hashtags}"
    return mensaje, url_share


def _post_json(endpoint, campos):
    cuerpo = urllib.parse.urlencode(campos).encode()
    req = urllib.request.Request(endpoint, data=cuerpo, method="POST")
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        return r.read().decode()


def _ruta_imagen_local(entrada):
    """Ruta local del JPEG del articulo (imagen1.jpg), si existe."""
    slug = entrada.get("slug", "")
    thumb = (entrada.get("thumbnail") or "").strip()
    nombre = os.path.basename(thumb) if thumb and not thumb.startswith(("http://", "https://", "/")) else "imagen1.jpg"
    for cand in (os.path.join(POSTS_DIR, slug, nombre), os.path.join(POSTS_DIR, slug, "imagen1.jpg")):
        if os.path.isfile(cand) and os.path.getsize(cand) > 10000:
            with open(cand, "rb") as fh:
                if fh.read(2) == b"\xff\xd8":
                    return cand
    return None


def _post_multipart(endpoint, campos, archivo_campo, ruta):
    """POST multipart/form-data (sube el archivo directo, sin depender del CDN)."""
    boundary = "----UltimoLive" + str(int(time.time() * 1000))
    partes = []
    for k, v in campos.items():
        partes.append(("--%s\r\nContent-Disposition: form-data; name=\"%s\"\r\n\r\n%s\r\n" % (boundary, k, v)).encode("utf-8"))
    nombre = os.path.basename(ruta)
    partes.append(("--%s\r\nContent-Disposition: form-data; name=\"%s\"; filename=\"%s\"\r\nContent-Type: image/jpeg\r\n\r\n" % (boundary, archivo_campo, nombre)).encode("utf-8"))
    with open(ruta, "rb") as fh:
        partes.append(fh.read())
    partes.append(("\r\n--%s--\r\n" % boundary).encode("utf-8"))
    cuerpo = b"".join(partes)
    req = urllib.request.Request(endpoint, data=cuerpo, method="POST",
                                 headers={"Content-Type": "multipart/form-data; boundary=" + boundary})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        return r.read().decode()


def _id_de_respuesta(resp):
    try:
        return (json.loads(resp) or {}).get("id")
    except Exception:
        return None


def _ahash(buf, n=8):
    import io
    from PIL import Image
    g = Image.open(io.BytesIO(buf)).convert("L").resize((n, n), Image.LANCZOS)
    px = list(g.getdata())
    m = sum(px) / len(px)
    return sum(1 << i for i, v in enumerate(px) if v > m)


def _preview_generica(post_id):
    """True si la vista previa del post es la imagen generica del sitio (dd.webp)."""
    try:
        token = _cargar_token()
        u = f"https://graph.facebook.com/{GRAPH_VERSION}/{post_id}?fields=full_picture&access_token={token}"
        with urllib.request.urlopen(u, timeout=30) as r:
            pic = json.load(r).get("full_picture")
        if not pic:
            return False
        req = urllib.request.Request(pic, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=30) as r:
            buf = r.read()
        dd = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dd.webp")
        with open(dd, "rb") as f:
            hd = _ahash(f.read())
        dist = bin(_ahash(buf) ^ hd).count("1")
        print(f"[info] preview {post_id}: distancia a generica = {dist}")
        return dist <= 3
    except Exception as e:
        print(f"[warn] no pude verificar la vista previa de {post_id}: {e}")
        return False


def _borrar_post(post_id):
    try:
        token = _cargar_token()
        req = urllib.request.Request(f"https://graph.facebook.com/{GRAPH_VERSION}/{post_id}?access_token={token}", method="DELETE")
        with urllib.request.urlopen(req, timeout=30) as r:
            r.read()
        print(f"[info] post {post_id} borrado para republicar.")
        return True
    except Exception as e:
        print(f"[warn] no pude borrar {post_id}: {e}")
        return False


def postear_articulo(entrada, categoria, programar=None, idx=0):
    token = _cargar_token()
    slug = entrada.get("slug", "")
    title = (entrada.get("title") or slug).strip()
    url = f"{BASE_URL}/posts/{slug}/"
    if _ya_publicado(url):
        print(f"[skip] Ya publicado: {url}")
        return True

    mensaje, url_share = _build_mensaje(entrada, categoria, idx)
    local_img = _ruta_imagen_local(entrada)
    imagen = _resolver_imagen(entrada)
    if not local_img and imagen and not _imagen_valida(imagen):
        print(f"[warn] Imagen invalida, se publica como link: {imagen}")
        imagen = None
    usar_foto = FORZAR_FOTO and bool(local_img or imagen)
    if usar_foto and local_img:
        print(f"[info] Foto: subida directa desde {local_img}")

    def _enviar_photo(programar_ts=None):
        campos = {
            "caption": mensaje,
            "access_token": token,
        }
        if programar_ts:
            campos["published"] = "false"
            campos["scheduled_publish_time"] = str(int(programar_ts))
        endpoint = f"https://graph.facebook.com/{GRAPH_VERSION}/{PAGE_ID}/photos"
        if local_img:
            return _post_multipart(endpoint, campos, "source", local_img)
        campos["url"] = imagen
        return _post_json(endpoint, campos)

    def _enviar_link(programar_ts=None, variante=0):
        url_link = url_share if variante == 0 else f"{url_share}&r={variante}-{int(time.time())}"
        msg = mensaje if variante == 0 else mensaje.replace(url_share, url_link)
        campos = {
            "message": msg,
            "link": url_link,
            "access_token": token,
        }
        if programar_ts:
            campos["published"] = "false"
            campos["scheduled_publish_time"] = str(int(programar_ts))
        return _post_json(f"https://graph.facebook.com/{GRAPH_VERSION}/{PAGE_ID}/feed", campos)

    def _enviar_link_verificado(programar_ts=None):
        """Publica el link y comprueba que la tarjeta NO traiga la imagen generica.

        Si Facebook cacheo una vista previa mala, borra el post y reintenta con
        una URL variante (fuerza scrape nuevo).
        """
        resp = _enviar_link(programar_ts, 0)
        for variante in (1, 2):
            pid = _id_de_respuesta(resp)
            if not pid or not _preview_generica(pid):
                return resp
            print(f"[warn] Tarjeta con imagen generica ({pid}); borro y reintento (variante {variante}).")
            if not _borrar_post(pid):
                return resp
            time.sleep(3)
            resp = _enviar_link(programar_ts, variante)
        return resp

    ultimo_error = None
    for intento in range(1, REINTENTOS + 1):
        try:
            try:
                if usar_foto:
                    _enviar_photo(programar)
                else:
                    _enviar_link_verificado(programar)
            except urllib.error.HTTPError as e:
                cuerpo = e.read().decode(errors="replace")
                # token invalido (190/460): no se puede reintentar por Graph API, se publica via Composio MCP
                if e.code == 400 and ('"code":190' in cuerpo or "code\\\":190" in cuerpo or "has been invalidated" in cuerpo):
                    _log(f"FAIL-TOKEN {url} :: {cuerpo[:200]}")
                    print("[warn] Token de Facebook invalido (190): publicando via Composio MCP.")
                    try:
                        import fb_composio
                        ok, info = fb_composio.publicar_link(PAGE_ID, mensaje, url_share)
                    except Exception as _e:
                        ok, info = False, str(_e)
                    if ok:
                        _marcar_publicado(url)
                        _log(f"OK-COMPOSIO {url} :: {info}")
                        print(f"[ok] Publicado en Facebook via Composio: {title}")
                        return True
                    _log(f"FAIL-COMPOSIO {url} :: {info}")
                    print(f"[stop] No se pudo publicar en Facebook: {info}")
                    raise SystemExit(3)
                # si programacion falla, publicar ya
                if programar:
                    print(f"[warn] Programacion rechazada ({e.code}); publicando ya. {cuerpo[:120]}")
                    try:
                        if usar_foto:
                            _enviar_photo(None)
                        else:
                            _enviar_link(None)
                    except Exception:
                        raise
                # si foto falla, fallback a link
                elif usar_foto:
                    print(f"[warn] Foto fallo ({e.code}); intento como link. {cuerpo[:120]}")
                    _enviar_link(programar)
                else:
                    raise
            _marcar_publicado(url)
            _log(f"OK {url}" + (f" (programado {programar})" if programar else ""))
            print(f"[ok] Publicado en Facebook: {title}" + (" (programado)" if programar else ""))
            return True
        except urllib.error.HTTPError as e:
            cuerpo = e.read().decode(errors="replace")
            ultimo_error = f"HTTP {e.code}: {cuerpo[:200]}"
            print(f"[err] Intento {intento} ({url}): {ultimo_error}")
            # rate limit / permisos / spam -> no martillar
            if e.code in (400, 403):
                # 368 rate limit: parar arriba
                if "368" in cuerpo or "1390008" in cuerpo:
                    _log(f"FAIL-RATELIMIT {url} :: {ultimo_error}")
                    print("[stop] Rate limit Facebook (368). Frenando lote.")
                    raise SystemExit(2)
                _log(f"FAIL-NORETRY {url} :: {ultimo_error}")
                break
            time.sleep(8)
        except SystemExit:
            raise
        except Exception as e:
            ultimo_error = str(e)
            print(f"[err] Intento {intento} ({url}): {ultimo_error}")
            time.sleep(8)

    _log(f"FAIL {url} :: {ultimo_error}")
    print(f"[fail] No se pudo publicar: {title}")
    return False


def cargar_entradas():
    entradas = []
    for categoria, path in JSON_FILES.items():
        if not os.path.isfile(path):
            continue
        try:
            with open(path, encoding="utf-8") as f:
                datos = json.load(f)
        except Exception as e:
            print(f"[warn] No se pudo leer {path}: {e}")
            continue
        for item in datos:
            item = dict(item)
            item["_categoria"] = categoria
            entradas.append(item)
    return entradas


def publicar_pendientes(solo_hoy=True, slugs=None, limite=None, dry_run=False, programar_horas=0):
    _cargar_token()
    todas = cargar_entradas()
    hoy = datetime.date.today().isoformat()
    entradas = todas

    if slugs:
        permitidos = {s.strip() for s in slugs.split(",") if s.strip()}
        entradas = [e for e in todas if e.get("slug", "") in permitidos]
    elif solo_hoy:
        entradas = [e for e in todas if str(e.get("date", "")).startswith(hoy)]
        if not entradas:
            fechas = sorted({str(e.get("date", ""))[:10] for e in todas if e.get("date")})
            if fechas:
                ultima = fechas[-1]
                entradas = [e for e in todas if str(e.get("date", "")).startswith(ultima)]
                print(f"[info] Sin notas de hoy ({hoy}); difundiendo el último lote ({ultima}).")
    if limite:
        entradas = entradas[:limite]

    print(f"Artículos a publicar: {len(entradas)} ({hoy}, slugs={slugs or 'lote del dia'}, dry_run={dry_run}).")
    publicados = fallidos = ya_estaban = 0
    base_prog = datetime.datetime.now() + datetime.timedelta(minutes=45)
    for i, entrada in enumerate(entradas):
        url = f"{BASE_URL}/posts/{entrada.get('slug', '')}/"
        ya = _ya_publicado(url)
        if ya:
            ya_estaban += 1
        programar_ts = None
        if programar_horas:
            programar_ts = (base_prog + datetime.timedelta(hours=programar_horas * (publicados if not dry_run else i))).timestamp()
        if dry_run:
            msg, _ = _build_mensaje(entrada, entrada.get("_categoria", "home"), i)
            img = _resolver_imagen(entrada)
            extra = " [YA PUBLICADO]" if ya else ""
            if programar_ts:
                extra += " [programado " + datetime.datetime.fromtimestamp(programar_ts).strftime("%H:%M") + "]"
            print(f"[dry-run]{extra} {entrada.get('title','')} -> {url}")
            print(f"          img: {img}")
            print(f"          msg: {msg[:180].replace(chr(10),' ')}...")
            continue
        if ya:
            print(f"[skip] Ya publicado: {url}")
            continue
        if postear_articulo(entrada, entrada.get("_categoria", "home"), programar=programar_ts, idx=i):
            publicados += 1
        else:
            fallidos += 1
        if DELAY_SEGUNDOS > 0:
            time.sleep(DELAY_SEGUNDOS)
    print(f"\nRESUMEN FB: publicados={publicados} fallidos={fallidos} ya_estaban={ya_estaban} total={len(entradas)}")
    _log(f"RESUMEN: publicados={publicados} fallidos={fallidos} ya_estaban={ya_estaban} total={len(entradas)}")
    return fallidos == 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Publica articulos del blog en Facebook (Pagina UltimoLive/VitalNatur)")
    ap.add_argument("--today", action="store_true", help="solo articulos de hoy (default)")
    ap.add_argument("--all", action="store_true", help="todos los articulos pendientes")
    ap.add_argument("--slugs", help="slugs especificos separados por coma")
    ap.add_argument("--limit", type=int, help="maximo de articulos a procesar")
    ap.add_argument("--dry-run", action="store_true", help="no publica, solo lista")
    ap.add_argument("--programar-horas", type=float, default=0, help="espacia N horas (Facebook scheduler); 0=inmediato")
    ap.add_argument("--foto", action="store_true", help="publicar como foto (default: link con tarjeta)")
    args = ap.parse_args()

    FORZAR_FOTO = bool(args.foto)

    print("PUBLICADOR DE ARTÍCULOS EN FACEBOOK")
    print("=" * 50)
    ok = publicar_pendientes(
        solo_hoy=not args.all,
        slugs=args.slugs,
        limite=args.limit,
        dry_run=args.dry_run,
        programar_horas=args.programar_horas,
    )
    raise SystemExit(0 if ok else 1)

