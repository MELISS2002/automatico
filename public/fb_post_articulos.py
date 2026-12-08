"""
Publicador de artículos a Facebook (Página de UltimoLive)
=========================================================
Lee los artículos nuevos de public/posts/{home,salud,gana}.json y los publica
en la Página de Facebook mediante Graph API.

Requisitos:
  - Un token de acceso de Página con permiso pages_manage_posts en:
      C:/Users/dza/AppData/Local/Cline/fb_token.txt
  - El artículo ya desplegado en Cloudflare Pages (el enlace debe estar online).

Reusa las mismas credenciales que los scripts existentes
(C:/Users/dza/AppData/Local/Cline/fb_post_all.py / fb_post_2026.py).

No se requieren librerías externas nuevas (usa solo la librería estándar).
"""

import argparse
import datetime
import json
import os
import time
import urllib.request
import urllib.parse
import urllib.error

# Ruta del repo (ajustada automáticamente a la ubicación de este archivo)
REPO_PATH = os.path.dirname(os.path.abspath(__file__))          # .../automatico-main/public
POSTS_DIR = os.path.join(REPO_PATH, "posts")

JSON_FILES = {
    "salud": os.path.join(POSTS_DIR, "salud.json"),
    "home": os.path.join(POSTS_DIR, "home.json"),
    "gana": os.path.join(POSTS_DIR, "gana.json"),
}

# Credenciales Facebook (mismas que los scripts fb_post_*.py existentes)
FB_TOKEN_FILE = r"C:\Users\dza\AppData\Local\Cline\fb_token.txt"
PAGE_ID = "622950457559033"
GRAPH_VERSION = "v19.0"
BASE_URL = "https://automatico.pages.dev"

# Control de duplicados y logs (fuera del repo para no commitear tokens/estado)
DONE_FILE = r"C:\Users\dza\AppData\Local\Cline\fb_articulos_posted.txt"
LOG_FILE = r"C:\Users\dza\AppData\Local\Cline\fb_articulos_post_log.txt"

DELAY_SEGUNDOS = 2          # pausa entre publicaciones (respeta rate-limit de Facebook)
REINTENTOS = 2
TIMEOUT = 30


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


def postear_articulo(entrada, categoria, programar=None):
    """
    Publica un artículo en la Página de Facebook.

    entrada: dict con slug, title, excerpt, thumbnail, htmlPath, author, date.
    categoria: 'home' | 'salud' | 'gana'.

    Devuelve True si se publicó (o ya estaba publicado), False si falló.
    """
    token = _cargar_token()
    slug = entrada.get("slug", "")
    title = entrada.get("title", "") or slug
    excerpt = (entrada.get("excerpt") or "").strip()
    url = f"{BASE_URL}/posts/{slug}/"
    url_share = url + "?utm_source=facebook&utm_medium=social&utm_campaign=diario"

    if _ya_publicado(url):
        print(f"⏭️  Ya publicado en Facebook: {url}")
        return True

    # Texto del post: resumen + titular + enlace + CTA + hashtags de categoria.
    # El CTA y los hashtags buscan trafico real (comentarios/ compartidos), no bots.
    if len(excerpt) > 260:
        excerpt = excerpt[:257].rstrip() + "…"
    hashtags = {
        "home": "#NoticiasDelPeru #UltimoLive",
        "salud": "#Salud #UltimoLive",
        "gana": "#Economia #UltimoLive",
    }.get(categoria, "#NoticiasDelPeru #UltimoLive")
    if excerpt:
        mensaje = f"{excerpt}\n\n{title}\n{url_share}\n\nLee la nota completa y compartela. Siguenos para mas noticias del Peru.\n{hashtags}"
    else:
        mensaje = f"{title}\n{url_share}\n\nSiguenos para mas noticias del Peru.\n{hashtags}"

    # programar = timestamp unix para publicacion diferida (Facebook scheduler).
    # Publicar 5 notas seguidas baja el alcance; espaciarlas mejora el reparto.
    def _enviar(programar_ts=None):
        campos = {
            "message": mensaje,
            "link": url_share,
            "access_token": token,
        }
        if programar_ts:
            campos["published"] = "false"
            campos["scheduled_publish_time"] = str(int(programar_ts))
        cuerpo = urllib.parse.urlencode(campos).encode()
        req = urllib.request.Request(
            f"https://graph.facebook.com/{GRAPH_VERSION}/{PAGE_ID}/feed",
            data=cuerpo, method="POST",
        )
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            r.read().decode()

    ultimo_error = None
    for intento in range(1, REINTENTOS + 1):
        try:
            try:
                _enviar(programar)
            except urllib.error.HTTPError as e:
                # Si la pagina no permite programar, publicar ya mismo (no perder la nota).
                if programar:
                    cuerpo = e.read().decode(errors="replace")
                    print(f"⚠️  Programacion rechazada ({e.code}); publicando de inmediato. {cuerpo[:120]}")
                    _enviar(None)
                else:
                    raise
            _marcar_publicado(url)
            _log(f"OK {url}" + (f" (programado {programar})" if programar else ""))
            print(f"✅ Publicado en Facebook: {title}" + (" (programado)" if programar else ""))
            return True
        except urllib.error.HTTPError as e:
            cuerpo = e.read().decode(errors="replace")
            ultimo_error = f"HTTP {e.code}: {cuerpo[:200]}"
            print(f"⚠️  Intento {intento} falló ({url}): {ultimo_error}")
            if e.code in (400, 403):
                _log(f"FAIL-NORETRY {url} :: {ultimo_error}")
                break
            time.sleep(8)
        except Exception as e:
            ultimo_error = str(e)
            print(f"⚠️  Intento {intento} falló ({url}): {ultimo_error}")
            time.sleep(8)

    _log(f"FAIL {url} :: {ultimo_error}")
    print(f"❌ No se pudo publicar en Facebook: {title}")
    return False


def cargar_entradas():
    """Lee todas las entradas de los JSON de categorías."""
    entradas = []
    for categoria, path in JSON_FILES.items():
        if not os.path.isfile(path):
            continue
        try:
            with open(path, encoding="utf-8") as f:
                datos = json.load(f)
        except Exception as e:
            print(f"⚠️  No se pudo leer {path}: {e}")
            continue
        for item in datos:
            item = dict(item)
            item["_categoria"] = categoria
            entradas.append(item)
    return entradas


def publicar_pendientes(solo_hoy=True, slugs=None, limite=None, dry_run=False, programar_horas=0):
    """Publica en Facebook los artículos pendientes del dia (por defecto solo HOY).

    Antes publicaba TODOS los articulos de los JSON (140+) de una: eso
    saturaba el muro yFacebook. Ahora el default es el lote del dia.
    """
    _cargar_token()  # valida que exista el token antes de listar nada
    todas = cargar_entradas()
    hoy = datetime.date.today().isoformat()
    entradas = todas

    if slugs:
        permitidos = {s.strip() for s in slugs.split(",") if s.strip()}
        entradas = [e for e in todas if e.get("slug", "") in permitidos]
    elif solo_hoy:
        entradas = [e for e in todas if str(e.get("date", "")).startswith(hoy)]
        if not entradas:
            # Si aun no hay lote de hoy, usar el ultimo lote publicado para no
            # dejar las notas del dia anterior sin difundir.
            fechas = sorted({str(e.get("date", ""))[:10] for e in todas if e.get("date")})
            if fechas:
                ultima = fechas[-1]
                entradas = [e for e in todas if str(e.get("date", "")).startswith(ultima)]
                print(f"ℹ️  Sin notas de hoy ({hoy}); difundiendo el último lote ({ultima}).")
    if limite:
        entradas = entradas[:limite]

    print(f"📋 {len(entradas)} artículo(s) a publicar "
          f"({hoy}, slugs={slugs or 'todos del dia'}, dry_run={dry_run}).")
    publicados = fallidos = ya_estaban = 0
    base_prog = datetime.datetime.now() + datetime.timedelta(minutes=45)
    for entrada in entradas:
        url = f"{BASE_URL}/posts/{entrada.get('slug', '')}/"
        if _ya_publicado(url):
            ya_estaban += 1
            print(f"⏭️  Ya publicado: {url}")
            continue
        programar_ts = None
        if programar_horas:
            programar_ts = (base_prog + datetime.timedelta(hours=programar_horas * publicados)).timestamp()
        if dry_run:
            extra = ""
            if programar_ts:
                extra = " [programado " + datetime.datetime.fromtimestamp(programar_ts).strftime("%H:%M") + "]"
            print(f"🧪 DRY-RUN: {entrada.get('title', '')} -> {url}{extra}")
            continue
        if postear_articulo(entrada, entrada.get("_categoria", "home"), programar=programar_ts):
            publicados += 1
        else:
            fallidos += 1
        if DELAY_SEGUNDOS > 0:
            time.sleep(DELAY_SEGUNDOS)
    print(f"\n📊 RESUMEN FB: publicados={publicados} fallidos={fallidos} "
          f"ya_estaban={ya_estaban} total={len(entradas)}")
    _log(f"RESUMEN: publicados={publicados} fallidos={fallidos} "
         f"ya_estaban={ya_estaban} total={len(entradas)}")
    return fallidos == 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Publica articulos del blog en Facebook (Pagina UltimoLive/VitalNatur)")
    ap.add_argument("--today", action="store_true", help="solo articulos de hoy (default)")
    ap.add_argument("--all", action="store_true", help="todos los articulos pendientes de los JSON")
    ap.add_argument("--slugs", help="slugs especificos separados por coma")
    ap.add_argument("--limit", type=int, help="maximo de articulos a procesar")
    ap.add_argument("--dry-run", action="store_true", help="no publica, solo lista")
    ap.add_argument("--programar-horas", type=float, default=0,
                    help="espacia las publicaciones N horas (Facebook scheduler); 0 = inmediato")
    args = ap.parse_args()

    print("🤖 PUBLICADOR DE ARTÍCULOS EN FACEBOOK")
    print("=" * 50)
    ok = publicar_pendientes(
        solo_hoy=not args.all,
        slugs=args.slugs,
        limite=args.limit,
        dry_run=args.dry_run,
        programar_horas=args.programar_horas,
    )
    raise SystemExit(0 if ok else 1)
