"""
Publica peliculas del catalogo en la Pagina de Facebook (Graph API).

Formato del mensaje (igual al que usa Ibra a mano):

    Titulo de la pelicula:
    Sinopsis completa... https://automatico.pages.dev/detalle/movie/<slug>/

- Elige las peliculas mejor valoradas que aun NO esten en fb_posted.txt.
- Marca cada URL publicada para no repetirla nunca.
- Log en fb_pelis_log.txt.

Uso:
    python fb_post_pelis.py                 # 10 peliculas (por defecto)
    python fb_post_pelis.py --limit 20      # 20 peliculas
    python fb_post_pelis.py --limit 5 --dry-run   # solo muestra, no publica
"""

import argparse
import html
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

CATALOG_CANDIDATES = [
    r"C:\Users\dza\Documents\automatico-main\public\pelis\data\catalog.json",
    r"C:\Users\dza\Desktop\automatico-main\public\pelis\data\catalog.json",
]
TOKEN_FILE = r"C:\Users\dza\AppData\Local\Cline\fb_token.txt"
PAGE_ID = "622950457559033"
GRAPH_VERSION = "v19.0"
BASE_URL = "https://automatico.pages.dev"
DONE_FILE = r"C:\Users\dza\AppData\Local\Cline\fb_posted.txt"
LOG_FILE = r"C:\Users\dza\AppData\Local\Cline\fb_pelis_log.txt"
DELAY = 8
TIMEOUT = 40


def catalog_path():
    for p in CATALOG_CANDIDATES:
        if os.path.exists(p):
            return p
    raise SystemExit("No encuentro catalog.json")


def log(msg):
    line = "%s %s" % (time.strftime("%Y-%m-%d %H:%M:%S"), msg)
    with open(LOG_FILE, "a", encoding="utf-8") as f:
        f.write(line + "\n")
    print(line)


def cargar_publicadas():
    if not os.path.exists(DONE_FILE):
        return set()
    with open(DONE_FILE, encoding="utf-8") as f:
        return {line.strip() for line in f if line.strip()}


def marcar_publicada(url):
    with open(DONE_FILE, "a", encoding="utf-8") as f:
        f.write(url + "\n")


def _clave_peli(title, year):
    import re
    import unicodedata
    t = unicodedata.normalize("NFD", str(title or "").lower())
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    t = re.sub(r"[^a-z0-9]+", " ", t).strip()
    return (t, str(year or ""))


def seleccionar(limit, recientes=False):
    with open(catalog_path(), encoding="utf-8") as f:
        cat = json.load(f)

    # mapa id -> nombre de genero (el catalogo guarda IDs numericos en movies[].genres)
    gen_map = {}
    for g in cat.get("genresList") or []:
        try:
            gen_map[str(g.get("id"))] = str(g.get("name") or "").strip()
        except Exception:
            pass

    done = cargar_publicadas()
    # claves (titulo normalizado, año) ya publicadas: evita repetir la MISMA peli
    # con otro slug del catalogo (ej. toy-story, toy-story-2, toy-story-3...)
    ya_por_titulo = set()
    for m in cat.get("movies", []):
        url = "%s/detalle/movie/%s/" % (BASE_URL, (m.get("slug") or "").strip())
        if url in done:
            ya_por_titulo.add(_clave_peli(html.unescape(m.get("title") or ""), m.get("year")))
    pendientes = []
    vistos_tanda = set()
    for m in cat.get("movies", []):
        slug = (m.get("slug") or "").strip()
        synopsis = html.unescape(m.get("synopsis") or "").strip()
        title = html.unescape(m.get("title") or "").strip()
        if not slug or not title or not synopsis:
            continue
        url = "%s/detalle/movie/%s/" % (BASE_URL, slug)
        if url in done:
            continue
        clave = _clave_peli(title, m.get("year"))
        if clave in ya_por_titulo or clave in vistos_tanda:
            continue
        vistos_tanda.add(clave)
        generos = m.get("genres") or m.get("genre") or []
        if isinstance(generos, str):
            generos = [generos]
        nombres = []
        for g in generos:
            key = str(g).strip()
            if not key:
                continue
            nombre = gen_map.get(key, key)
            # si viene como lista separada por comas de ids, se traduce cada uno
            if "," in key and key not in gen_map:
                partes = [gen_map.get(p.strip(), p.strip()) for p in key.split(",")]
                nombres.extend([p for p in partes if p])
            else:
                nombres.append(nombre)
        pendientes.append({
            "title": title,
            "synopsis": synopsis,
            "url": url,
            "rating": m.get("rating") or 0,
            "votes": m.get("imdbVotes") or 0,
            "year": m.get("year") or 0,
            "genres": nombres[:3],
        })

    if recientes:
        # Estrenos primero (año), y dentro del año lo que ya tenga nota/votos.
        pendientes.sort(
            key=lambda x: (x["year"], 1 if x["rating"] else 0, x["rating"], x["votes"]),
            reverse=True,
        )
    else:
        # Calidad primero: las mejor valoradas (solo titulos con nota real), luego votos.
        pendientes.sort(
            key=lambda x: (1 if x["rating"] else 0, x["rating"], x["votes"], x["year"]),
            reverse=True,
        )
    return pendientes[:limit]


def postear(token, peli):
    # El enlace del texto lleva utm (asi Facebook NO lo borra del mensaje y ademas
    # genera la tarjeta con el poster); el parametro link va limpio.
    url_fb = peli["url"] + "?utm_source=facebook&utm_medium=social"
    year = peli.get("year") or ""
    rating = peli.get("rating") or 0
    genres = peli.get("genres") or []
    meta = []
    if year:
        meta.append(str(year))
    if rating:
        meta.append("⭐ %s/10" % rating)
    if genres:
        meta.append(" · ".join(genres))
    meta_line = (" (%s)" % " | ".join(meta)) if meta else ""
    synopsis = (peli.get("synopsis") or "").strip()
    # Mensaje largo y con CTA para atraer clicks/comentarios/compartidos.
    mensaje = (
        "🎬 %s%s\n\n"
        "%s\n\n"
        "▶️ Mírala completa aquí: %s\n\n"
        "💬 ¿Ya la viste? Cuéntanos qué te pareció y compártela con alguien que ame el cine.\n"
        "👉 Síguenos para más películas recomendadas todos los días.\n\n"
        "#Peliculas #Cine #Recomendadas #PeliculasOnline #UltimoLive #CineEnCasa"
        % (peli["title"], meta_line, synopsis, url_fb)
    )
    data = urllib.parse.urlencode({
        "message": mensaje,
        "link": peli["url"],
        "access_token": token,
    }).encode("utf-8")

    for intento in (1, 2):
        req = urllib.request.Request(
            "https://graph.facebook.com/%s/%s/feed" % (GRAPH_VERSION, PAGE_ID),
            data=data, method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
                r.read()
            return True, None
        except urllib.error.HTTPError as e:
            cuerpo = e.read().decode("utf-8", errors="replace")
            # 368 = rate limit/spam block -> parar para no quemar la cuenta.
            if "368" in cuerpo or "rate limit" in cuerpo.lower() or "Limitamos la frecuencia" in cuerpo:
                return False, "RATE_LIMIT_368 " + cuerpo[:300]
            # token invalidado (190/460): publicar via Composio MCP en vez de fallar
            if '"code":190' in cuerpo or '"code": 190' in cuerpo or "has been invalidated" in cuerpo:
                try:
                    import fb_composio
                    ok, info = fb_composio.publicar_link(PAGE_ID, mensaje, peli["url"])
                except Exception as _e:
                    ok, info = False, str(_e)
                if ok:
                    return True, None
                return False, "TOKEN_190 composio: " + str(info)[:300]
            if e.code in (400, 403):
                return False, "HTTP %d %s" % (e.code, cuerpo[:300])
            time.sleep(10)
            ultimo = "HTTP %d %s" % (e.code, cuerpo[:300])
        except Exception as e:  # red, timeout
            time.sleep(10)
            ultimo = str(e)
    return False, ultimo


def _lock_path():
    return os.path.join(os.path.dirname(DONE_FILE), "fb_post_pelis.lock")


def adquirir_lock(espera_max=0):
    """Evita dos tandas a la vez (duplicaria posts). Lock viejo (>2 h) se ignora."""
    lp = _lock_path()
    fin = time.time() + espera_max
    while True:
        try:
            fd = os.open(lp, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, str(os.getpid()).encode())
            os.close(fd)
            return True
        except FileExistsError:
            try:
                edad = time.time() - os.path.getmtime(lp)
            except OSError:
                edad = 0
            if edad > 7200:
                try:
                    os.remove(lp)
                except OSError:
                    pass
                continue
            if time.time() >= fin:
                return False
            time.sleep(10)


def liberar_lock():
    try:
        os.remove(_lock_path())
    except OSError:
        pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=10)
    ap.add_argument("--recent", action="store_true", help="priorizar estrenos (año) en vez de mejor valoradas")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    if not args.dry_run and not adquirir_lock():
        print("Otra tanda de pelis esta en curso (lock activo). Se omite esta.")
        return

    try:
        _publicar(args)
    finally:
        if not args.dry_run:
            liberar_lock()


def _publicar(args):
    token = open(TOKEN_FILE, encoding="utf-8").read().strip()
    items = seleccionar(args.limit, recientes=args.recent)

    if not items:
        print("No hay peliculas pendientes.")
        return

    print("Pendientes elegidas (%d):" % len(items))
    for i, p in enumerate(items, 1):
        print("  %2d. [%s] %s  (rating=%s)" % (i, p["year"], p["title"][:58], p["rating"]))

    if args.dry_run:
        print("\n--- vista previa del mensaje (1ra) ---")
        p = items[0]
        url_fb = p["url"] + "?utm_source=facebook&utm_medium=social"
        meta = []
        if p.get("year"): meta.append(str(p["year"]))
        if p.get("rating"): meta.append("⭐ %s/10" % p["rating"])
        if p.get("genres"): meta.append(" · ".join(p["genres"]))
        meta_line = (" (%s)" % " | ".join(meta)) if meta else ""
        print("🎬 %s%s\n\n%s\n\n▶️ Mírala completa aquí: %s\n\n💬 ¿Ya la viste? Cuéntanos qué te pareció y compártela con alguien que ame el cine.\n👉 Síguenos para más películas recomendadas todos los días.\n\n#Peliculas #Cine #Recomendadas #PeliculasOnline #UltimoLive #CineEnCasa" % (p["title"], meta_line, p["synopsis"][:500], url_fb))
        print("\n--dry-run: no se publico nada.")
        return

    ok = 0
    fail = 0
    for i, p in enumerate(items, 1):
        exito, error = postear(token, p)
        if exito:
            ok += 1
            marcar_publicada(p["url"])
            log("OK %d/%d %s -> %s" % (i, len(items), p["title"], p["url"]))
        else:
            fail += 1
            log("FAIL %d/%d %s :: %s" % (i, len(items), p["title"], error))
            if error and "RATE_LIMIT_368" in str(error):
                log("RATE LIMIT 368: detengo la tanda para proteger la cuenta. Reanuda mas tarde.")
                break
        time.sleep(DELAY)

    log("RESUMEN: publicados=%d fallidos=%d" % (ok, fail))


if __name__ == "__main__":
    main()
