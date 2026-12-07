# -*- coding: utf-8 -*-
r"""monetizacion.py - Enriquecimiento de cada artículo con trafico y monetizacion.

Inserta en el HTML de cada post (idempotente, marcador `ul-monetizacion-v2`):

  1. Loader de AdSense (solo si hay data-ad-slot configurado en monetizacion.json).
     Con Auto ads activo en la cuenta basta el script; por eso se agrega el
     script + meta google-adsense-account, que es lo que Google pide.
  2. Promos internas (pelis catalogo, portada): trafico cruzado hacia las
     paginas con mas RPM y mas paginas por sesion.
  3. Bloque "Sigue leyendo": 3 notas relacionadas con miniatura (SEO interno,
     reduce rebote, sube paginas/sesion).
  4. Bloque de afiliados (desactivado por defecto; se activa en el JSON con
     rel="sponsored nofollow" y aviso legal automatico).
  5. CTA de Facebook (pagina que publica el bot) para captar seguidores.

Uso:
  python monetizacion.py --lote                  (slugs de lote_diario.json)
  python monetizacion.py --slugs a,b,c
  python monetizacion.py --recientes 10          (ultimos N posts de home/salud/gana)
  python monetizacion.py --lote --dry-run

No hace git: el commit quirurgico lo hace publicar_diario.ps1.
"""
import argparse
import html as htmllib
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
POSTS_DIR = os.path.join(HERE, "posts")
CFG_PATH = os.path.join(HERE, "monetizacion.json")
LOTE = os.path.join(HERE, "lote_diario.json")

CATS = ("home", "salud", "gana")
MARCA = "<!-- ul-monetizacion-v2 -->"

ESTILOS = """<style id="ul-mon-v2">
.ul-promo,.ul-relacionadas,.ul-afiliados,.ul-siguenos{font-family:Arial,Helvetica,sans-serif;margin:34px 0 0;padding:0}
.ul-promo{border:1px solid #e1e4e8;border-left:5px solid #b3121b;border-radius:10px;padding:16px 18px;background:#fbfbfc}
.ul-promo .ul-kicker{font-size:12px;letter-spacing:1.4px;text-transform:uppercase;color:#b3121b;font-weight:bold;margin:0 0 10px}
.ul-promo a.ul-card{display:block;text-decoration:none;color:#1c1f23;padding:10px 0;border-top:1px solid #eceef1}
.ul-promo a.ul-card:first-of-type{border-top:0}
.ul-promo a.ul-card strong{display:block;font-size:17px;color:#7d0c13;margin-bottom:3px}
.ul-promo a.ul-card span{display:block;font-size:14px;color:#4a5058;line-height:1.5}
.ul-promo a.ul-card em{display:inline-block;margin-top:6px;font-style:normal;font-size:13px;font-weight:bold;color:#b3121b}
.ul-relacionadas h2,.ul-afiliados h2{font-size:20px;color:#1c1f23;border-bottom:3px solid #b3121b;padding-bottom:8px;margin:26px 0 14px}
.ul-relacionadas ul{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.ul-relacionadas li a{display:flex;gap:12px;text-decoration:none;color:#1c1f23;align-items:flex-start}
.ul-relacionadas li img{width:104px;height:70px;object-fit:cover;border-radius:8px;flex:0 0 auto;background:#eceef1}
.ul-relacionadas li b{display:block;font-size:16px;line-height:1.35;color:#7d0c13}
.ul-relacionadas li small{display:block;color:#4a5058;font-size:13px;line-height:1.45;margin-top:4px}
.ul-afiliados .ul-aviso{font-size:12px;color:#6b7280;background:#f4f5f7;border-radius:8px;padding:8px 12px;margin:0 0 12px}
.ul-afiliados a{display:block;border:1px solid #e1e4e8;border-radius:8px;padding:10px 12px;margin-bottom:10px;text-decoration:none;color:#1c1f23}
.ul-afiliados a strong{color:#7d0c13}
.ul-siguenos{background:#7d0c13;color:#fff;border-radius:10px;padding:16px 18px;text-align:center}
.ul-siguenos p{margin:0 0 10px;font-size:15px}
.ul-siguenos a{display:inline-block;background:#fff;color:#7d0c13;font-weight:bold;padding:10px 18px;border-radius:999px;text-decoration:none;font-size:14px}
.ul-ad{margin:26px 0 0;text-align:center;min-height:0}
@media(max-width:520px){.ul-relacionadas li img{width:86px;height:60px}}
</style>"""

ADSENSE_SCRIPT = (
    '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'
    '?client={client}" crossorigin="anonymous"></script>'
)
ADSENSE_META = '<meta name="google-adsense-account" content="{client}">'


def cargar_cfg():
    with open(CFG_PATH, encoding="utf-8") as f:
        return json.load(f)


def cargar_catalogo():
    """Devuelve {slug: entrada} con la categoria en _cat."""
    catalogo = {}
    for cat in CATS:
        ruta = os.path.join(POSTS_DIR, f"{cat}.json")
        if not os.path.isfile(ruta):
            continue
        try:
            with open(ruta, encoding="utf-8") as f:
                for item in json.load(f):
                    if isinstance(item, dict) and item.get("slug"):
                        item = dict(item)
                        item["_cat"] = cat
                        catalogo[item["slug"]] = item
        except Exception as e:
            print(f"[aviso] no se pudo leer {ruta}: {e}")
    return catalogo


def _url_post(slug):
    return f"/posts/{slug}/"


def _esc(txt, limite=None):
    txt = re.sub(r"\s+", " ", (txt or "").strip())
    if limite and len(txt) > limite:
        txt = txt[: limite - 1].rstrip() + "…"
    return htmllib.escape(txt)


def bloque_promos(cfg):
    promos = [p for p in cfg.get("promos", []) if p.get("enabled") and p.get("url")]
    if not promos:
        return ""
    partes = ['<aside class="ul-promo" aria-label="Contenido recomendado">',
              '<p class="ul-kicker">Más en UltimoLive</p>']
    for p in promos:
        partes.append(
            f'<a class="ul-card" href="{htmllib.escape(p["url"])}">'
            f'<strong>{_esc(p.get("titulo"))}</strong>'
            f'<span>{_esc(p.get("texto"))}</span>'
            f'<em>{_esc(p.get("cta", "Ver más"))} →</em></a>'
        )
    partes.append("</aside>")
    return "".join(partes)


def bloque_adsense(cfg):
    ads = cfg.get("adsense", {})
    client = ads.get("client", "")
    slot = (ads.get("slots") or {}).get("articulo", "")
    if not ads.get("enabled") or not client or not slot:
        return ""
    return (
        '<div class="ul-ad">'
        f'<ins class="adsbygoogle" style="display:block" data-ad-client="{htmllib.escape(client)}"'
        f' data-ad-slot="{htmllib.escape(slot)}" data-ad-format="auto"'
        ' data-full-width-responsive="true"></ins>'
        "<script>(adsbygoogle=window.adsbygoogle||[]).push({});</script>"
        "</div>"
    )


def bloque_relacionadas(slug, cat, cfg, catalogo):
    maximo = int((cfg.get("relacionadas") or {}).get("max", 3) or 3)
    candidatos = [e for s, e in catalogo.items() if s != slug and e.get("_cat") == cat]
    candidatos.sort(key=lambda e: str(e.get("date", "")), reverse=True)
    resto = [e for s, e in catalogo.items() if s != slug and e.get("_cat") != cat]
    resto.sort(key=lambda e: str(e.get("date", "")), reverse=True)
    elegidos = (candidatos + resto)[:maximo]
    if not elegidos:
        return ""
    items = []
    for e in elegidos:
        thumb = e.get("thumbnail") or ""
        img = (f'<img src="{htmllib.escape(thumb)}" alt="" loading="lazy" width="104" height="70">'
               if thumb else "")
        items.append(
            f'<li><a href="{_url_post(e["slug"])}">{img}<span>'
            f'<b>{_esc(e.get("title") or e["slug"], 110)}</b>'
            f'<small>{_esc(e.get("excerpt"), 120)}</small></span></a></li>'
        )
    return ('<section class="ul-relacionadas" aria-label="Notas relacionadas">'
            "<h2>Sigue leyendo</h2><ul>" + "".join(items) + "</ul></section>")


def bloque_afiliados(cfg):
    af = cfg.get("afiliados") or {}
    if not af.get("enabled"):
        return ""
    items = [i for i in af.get("items", []) if i.get("url")]
    if not items:
        return ""
    partes = ['<section class="ul-afiliados" aria-label="Recomendados">',
              "<h2>Recomendados</h2>"]
    if af.get("aviso"):
        partes.append(f'<p class="ul-aviso">{_esc(af["aviso"])}</p>')
    for i in items:
        partes.append(
            f'<a href="{htmllib.escape(i["url"])}" target="_blank" rel="sponsored nofollow noopener">'
            f'<strong>{_esc(i.get("titulo"))}</strong> — {_esc(i.get("descripcion"))}</a>'
        )
    partes.append("</section>")
    return "".join(partes)


def bloque_siguenos(cfg):
    redes = cfg.get("redes") or {}
    fb = redes.get("facebook")
    tg = redes.get("telegram")
    enlaces = []
    if fb:
        enlaces.append(f'<a href="{htmllib.escape(fb)}" target="_blank" rel="noopener">Seguir en Facebook</a>')
    if tg:
        enlaces.append(f'<a href="{htmllib.escape(tg)}" target="_blank" rel="noopener">Unirse en Telegram</a>')
    if not enlaces:
        return ""
    return ('<section class="ul-siguenos"><p>Recibe las noticias del día antes que nadie.</p>'
            + " ".join(enlaces) + "</section>")


def construir_bloque(slug, cat, cfg, catalogo):
    return (MARCA + ESTILOS + bloque_promos(cfg) + bloque_adsense(cfg)
            + bloque_relacionadas(slug, cat, cfg, catalogo)
            + bloque_afiliados(cfg) + bloque_siguenos(cfg))


def _insertar_adsense_head(html, cfg):
    ads = cfg.get("adsense") or {}
    client = ads.get("client", "")
    if not ads.get("enabled") or not client or "adsbygoogle.js" in html:
        return html
    extra = ADSENSE_META.format(client=htmllib.escape(client, quote=True)) + \
        ADSENSE_SCRIPT.format(client=htmllib.escape(client, quote=True))
    if "</head>" in html:
        return html.replace("</head>", extra + "</head>", 1)
    return html


# Puntos donde puede terminar el cuerpo de la nota. Los posts nuevos que genera
# DeepSeek cierran con </main> en lugar de </article> (visto 2026-12-07).
FINES = ("</article>", "</main>", "<footer", "</body>")


def _fin_contenido(html):
    """Devuelve (marca, posicion) del cierre del cuerpo del articulo."""
    for marca in FINES:
        i = html.find(marca)
        if i != -1:
            return marca, i
    return None, -1


def enriquecer(slug, cat, cfg, catalogo, dry_run=False):
    ruta = os.path.join(POSTS_DIR, slug, "index.html")
    if not os.path.isfile(ruta):
        return f"falta {slug}/index.html"
    with open(ruta, encoding="utf-8") as f:
        html = f.read()

    bloque = construir_bloque(slug, cat, cfg, catalogo)
    marca_fin, i_fin = _fin_contenido(html)
    if i_fin == -1:
        return f"sin punto de insercion {slug}"

    if MARCA in html:
        # Ya enriquecido: refrescar bloque si cambio la config o las relacionadas.
        i_ini = html.find(MARCA)
        if i_ini > i_fin:
            # bloque perdido al final: limpiarlo y volver a insertar
            html = html[:i_ini]
            i_fin = _fin_contenido(html)[1]
        nuevo = html[:i_ini] + bloque + html[i_fin:] if i_ini <= i_fin else html
        if nuevo == html:
            return f"sin cambios {slug}"
        if dry_run:
            return f"DRY-RUN actualizaria {slug}"
        with open(ruta, "w", encoding="utf-8") as f:
            f.write(nuevo)
        return f"actualizado {slug}"

    html = html[:i_fin] + bloque + html[i_fin:]
    html = _insertar_adsense_head(html, cfg)
    if dry_run:
        return f"DRY-RUN agregaria {slug} (+{len(bloque)} bytes, cierre {marca_fin})"
    with open(ruta, "w", encoding="utf-8") as f:
        f.write(html)
    return f"ok {slug} (+{len(bloque)} bytes, cierre {marca_fin})"


def slugs_del_lote():
    if not os.path.isfile(LOTE):
        return []
    try:
        with open(LOTE, encoding="utf-8") as f:
            datos = json.load(f)
        return [d.get("slug") for d in datos if isinstance(d, dict) and d.get("slug")]
    except Exception as e:
        print(f"[aviso] lote_diario.json invalido: {e}")
        return []


def main():
    ap = argparse.ArgumentParser(description="Inyecta monetizacion y enlazado interno en los posts")
    ap.add_argument("--lote", action="store_true", help="usar slugs de lote_diario.json")
    ap.add_argument("--slugs", help="lista separada por coma")
    ap.add_argument("--recientes", type=int, help="ultimos N posts de cada categoria")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    cfg = cargar_cfg()
    catalogo = cargar_catalogo()
    pendientes = []

    if args.slugs:
        pendientes = [s.strip() for s in args.slugs.split(",") if s.strip()]
    elif args.lote:
        pendientes = slugs_del_lote()
    elif args.recientes:
        for cat in CATS:
            ruta = os.path.join(POSTS_DIR, f"{cat}.json")
            if not os.path.isfile(ruta):
                continue
            with open(ruta, encoding="utf-8") as f:
                datos = json.load(f)
            pendientes += [d["slug"] for d in datos[: args.recientes] if d.get("slug")]

    if not pendientes:
        print("Nada que enriquecer (usa --lote, --slugs o --recientes).")
        return 0

    vistos = set()
    errores = 0
    for slug in pendientes:
        if slug in vistos:
            continue
        vistos.add(slug)
        entrada = catalogo.get(slug)
        if not entrada:
            print(f"[aviso] slug desconocido en los JSON: {slug}")
            continue
        resultado = enriquecer(slug, entrada["_cat"], cfg, catalogo, args.dry_run)
        print(f"  {resultado}")
        if resultado.startswith("falta") or resultado.startswith("sin punto"):
            errores += 1
    print(f"\nResumen: {len(vistos)} posts procesados, {errores} con problemas.")
    return 0 if errores == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
