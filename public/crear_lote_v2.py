# -*- coding: utf-8 -*-
r"""crear_lote_v2.py - Generador de lote de articulos MODERNO (sin Selenium, sin pollinations).

Lee C:\Users\dza\Desktop\automatico-main\public\lote_diario.json con la estructura:
  [
    {
      "tema": "titulo periodistico del dia",
      "cat": "home|salud|gana",
      "slug": "slug-limpio",
      "nota": "datos reales de la noticia (hechos, cifras, fuentes) para que el LLM no invente",
      "imgs": ["imagen1.jpg","imagen2.jpg","imagen3.jpg"]   # archivos locales ya descargados
    }, ...
  ]

Genera cada articulo via API local DeepSeek (http://127.0.0.1:8765) pidiendo:
  - HTML periodistico serio, estilo noticia del dia (NO pollinations, NO emojis, NO backticks)
  - 3 imagenes LOCALES (imagen1.jpg/imagen2.jpg/imagen3.jpg) referenciadas en el HTML
  - thumbnail local /posts/<slug>/imagen1.jpg
Guarda el post en public/posts/<slug>/ y actualiza el JSON de su categoria.
NO hace git (el commit lo hace el orquestador publicar_diario.ps1, quirurgico).

Uso:
  python crear_lote_v2.py [--slug abc]   (opcional: solo ese slug)
  exporta/comprueba PYTHONIOENCODING=utf-8 antes de correr (ver orquestador).
"""
import sys, os, io, json, time, re, subprocess, shutil

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

_orig_stdout = sys.stdout
_orig_stderr = sys.stderr
sys.stdout = io.TextIOWrapper(_orig_stdout.buffer, encoding="utf-8", errors="replace")
sys.stderr = io.TextIOWrapper(_orig_stderr.buffer, encoding="utf-8", errors="replace")
os.environ.setdefault("PYTHONIOENCODING", "utf-8")

from auto1 import (extract_val, extract_between, extraer_bloques,
                   actualizar_json, JSON_FILES, POSTS_DIR, limpiar_texto,
                   tema_a_slug, conectar_chrome, preguntar_deepseek, DEEPSEEK_URL)

try:
    from selenium.webdriver.common.by import By
    from selenium.webdriver.support.ui import WebDriverWait
    from selenium.webdriver.support import expected_conditions as EC
    _SELENIUM_OK = True
except Exception:  # pragma: no cover
    _SELENIUM_OK = False

def _ds_api_activa(url):
    try:
        import urllib.request as _ur
        health = url.replace("/v1/chat/completions", "/health").replace("/v1/messages", "/health")
        req = _ur.Request(health, headers={"User-Agent": "Mozilla/5.0"})
        r = _ur.urlopen(req, timeout=4)
        return 200 <= r.status < 300
    except Exception:
        return False

# Backend de generacion:
# - "api": curl al proxy OpenAI-compatible (FreeDeepseekAPI 9655 o proxy 8765)
# - "selenium": directo a chat.deepseek.com via Chrome 9222 (fallback manual)
# Si no se fuerza por env, prefiere FreeDeepseekAPI (9655) si esta vivo.
BACKEND = os.environ.get("DEEPSEEK_BACKEND")
API_URL = os.environ.get("DEEPSEEK_URL")
MODEL = os.environ.get("MODEL_OVERRIDE")

if not BACKEND:
    if not API_URL and _ds_api_activa("http://127.0.0.1:9655/health"):
        BACKEND = "api"
        API_URL = "http://127.0.0.1:9655/v1/chat/completions"
        MODEL = MODEL or "deepseek-chat"
    elif not API_URL and _ds_api_activa("http://127.0.0.1:8765/health"):
        BACKEND = "api"
        API_URL = "http://127.0.0.1:8765/v1/chat/completions"
        MODEL = MODEL or "deepseek-web"
    else:
        BACKEND = "selenium"
        API_URL = API_URL or "http://127.0.0.1:8765/v1/chat/completions"
        MODEL = MODEL or "deepseek-web"
else:
    API_URL = API_URL or ("http://127.0.0.1:9655/v1/chat/completions" if BACKEND == "api" else "http://127.0.0.1:8765/v1/chat/completions")
    MODEL = MODEL or ("deepseek-chat" if "9655" in API_URL else "deepseek-web")

LOTE = os.path.join(HERE, "lote_diario.json")
_DRIVER = None
MIN_PALABRAS = int(os.environ.get("MIN_PALABRAS", "1500"))
OBJETIVO_PALABRAS = int(os.environ.get("OBJETIVO_PALABRAS", "2200"))


def contar_palabras_html(html):
    txt = re.sub(r"<script[\s\S]*?</script>|<style[\s\S]*?</style>", " ", html, flags=re.I)
    txt = re.sub(r"<[^>]+>", " ", txt)
    return len(re.findall(r"[A-Za-z\u00c0-\u024f]{3,}", txt))


def prompt_seccion(html_actual, art, titulo, palabras=850):
    txt = re.sub(r"<script[\s\S]*?</script>|<style[\s\S]*?</style>", " ", html_actual, flags=re.I)
    txt = re.sub(r"<[^>]+>", " ", txt)
    txt = re.sub(r"\s+", " ", txt).strip()[:6000]
    return f"""Eres redactor de un portal de noticias en espanol. Escribe UNA SECCION NUEVA para un articulo ya existente, sin repetir lo que ya esta escrito.

TEMA DEL ARTICULO: {art['tema']}

RESUMEN DE LO YA ESCRITO (no lo repitas): {txt}

TAREA: escribe la seccion titulada "{titulo}" con un <h2> y entre 5 y 7 parrafos desarrollados (unas {palabras} palabras). Aporta contexto, explicacion, antecedentes, cifras y perspectivas usando SOLO informacion coherente con el tema; si no tienes un dato exacto, explica sin inventar cifras.

REGLAS: responde UNICAMENTE con el HTML de la seccion, empezando por <h2>. Sin markdown, sin backticks, sin explicaciones, sin CSS, sin <html> ni <body>."""


def limpiar_seccion(resp, titulo=""):
    sec = str(resp or "").strip()
    if "&lt;" in sec:
        import html as _html
        sec = _html.unescape(sec)
    sec = re.sub(r"^```(?:html)?\s*|\s*```$", "", sec).strip()
    sec = re.sub(r"[ \t]*\[model:[^\]\r\n]*\][ \t]*", "", sec, flags=re.I)
    m = re.search(r"<h2[\s\S]*", sec, re.I)
    if m:
        sec = m.group(0)
    else:
        m2 = re.search(r"<p[\s\S]*", sec, re.I)
        if m2:
            sec = f"<h2>{titulo}</h2>\n" + m2.group(0)
        else:
            return ""
    sec = re.sub(r"</body>[\s\S]*$", "", sec, flags=re.I).strip()
    if "<p" not in sec.lower():
        return ""
    return sec


def insertar_seccion(html, sec):
    if "<footer" in html:
        return html.replace("<footer", sec + "\n<footer", 1)
    if "</body>" in html:
        return html.replace("</body>", sec + "\n</body>", 1)
    return html + "\n" + sec



def get_driver():
    global _DRIVER
    if _DRIVER is None:
        _DRIVER = conectar_chrome()
        if "deepseek" not in _DRIVER.current_url:
            from auto1 import DEEPSEEK_URL
            _DRIVER.get(DEEPSEEK_URL)
            time.sleep(5)
    return _DRIVER

def cargar_lote():
    with open(LOTE, encoding="utf-8") as f:
        d = json.load(f)
    return d.get("items", []) if isinstance(d, dict) else d

def build_prompt(tema, nota):
    return f"""IMPORTANTISIMO: NO escribas NINGUN analisis, resumen, plan, titulo propuesto, extracto, intro, ni texto de razonamiento ANTES de la respuesta. Prohibido escribir frases tipo "The user is asking", "Title:", "Excerpt:", "Body:", "Intro:", "TEMA:", listados de lo que vas a hacer, o labores de pensar en voz alta. Prohibido todo. SALTA directo a la respuesta final: escribe UNICAMENTE el marcador TITLE: ... luego EXCERPT: ... y luego el bloque ===HTML_START=== con el HTML completo ===HTML_END===. Tu PRIMERA linea debe ser exactamente "TITLE:".

Eres un redactor y disenador web experto de un portal de noticias en espanol. Crea un articulo periodistico LARGO, completo y de alta calidad en HTML sobre esta noticia real de actualidad.

LONGITUD OBLIGATORIA: minimo 1800 palabras (ideal 2200-2800). Desarrolla a fondo, no hagas un resumen corto.

TEMA: {tema}

DATOS REALES DE LA NOTICIA (usa estos datos, NO inventes cifras, fechas ni nombres):
{nota}

ESTRUCTURA Y PROFUNDIDAD (obligatoria):
- Encabezado potente y bajada clara.
- Introduccion que ubique el hecho (que paso, donde, cuando, por que importa).
- Desarrollo en varias secciones con subtitulos <h2>/<h3> (minimo 5-6 subtitulos): contexto, detalle de los hechos, datos/cifras clave, impacto o consecuencias, antecedentes, que se sabe y que falta por conocer, recomendaciones o perspectivas.
- Incluye un bloque destacado con "Datos clave" (lista) y, si aplica, una linea de tiempo o puntos importantes.
- Incluye una seccion de "Preguntas frecuentes" (FAQ) con 3-5 preguntas y respuestas basadas en los datos.
- Cierre con panorama/que viene despues.
- Parrafos bien desarrollados (no viñetas sueltas sin explicar). Profundiza cada seccion con contexto y explicacion util para el lector.

REGLAS OBLIGATORIAS:
- Estilo periodistico serio, en espanol neutro y tono informativo. NO uses clickbait. NO inventes datos; apoyate solo en los DATOS REALES provistos.
- Incluye UNA imagen destacada con ruta LOCAL: imagen1.jpg (src="imagen1.jpg") en el header. Si existen imagen2.jpg o imagen3.jpg en la carpeta del articulo, incluyelas tambien dentro del cuerpo (con <figure> y caption); si no existen, usa solo imagen1.jpg. No uses imagenes externas.
- El HTML debe tener estilos CSS atractivos y responsive (contenedor max-width, buena tipografia, espaciado, colores sobrios), header de noticia, parrafos, subtitulos, bloques de datos destacados y footer con autor y fecha.
- NO uses backticks (```). NO uses emojis. NO uses markdown. NO uses https://image.pollinations.ai ni URLs externas para imagenes.

Responde EXACTAMENTE con esta estructura (respeta los marcadores):

TITLE: (titulo periodistico)
EXCERPT: (extracto 2-3 frases)
===HTML_START===
(ESCRIBE AQUI TODO EL CODIGO HTML: <!DOCTYPE html>, <head>, <style>, <body>, con las IMAGENES LOCALES imagen1.jpg (y opcionalmente imagen2.jpg/imagen3.jpg), y <footer> con autor y fecha)
===HTML_END===
THUMBNAIL: imagen1.jpg"""

def call_api_curl(prompt):
    body = json.dumps({"model": MODEL,
                       "messages": [{"role": "user", "content": prompt}],
                       "temperature": 0.7})
    p = os.path.join(HERE, "_lote_body.json")
    with open(p, "w", encoding="utf-8") as f:
        f.write(body)
    session = f"ultimolive-{int(time.time()*1000)}-{os.getpid()}"
    r = subprocess.run(["curl.exe", "-s", "-m", "570", "-X", "POST", API_URL,
                        "-H", "Content-Type: application/json",
                        "-H", f"X-Agent-Session: {session}",
                        "--data", "@" + p],
                       capture_output=True, timeout=590)
    if r.returncode != 0:
        raise RuntimeError(f"curl rc={r.returncode}")
    try:
        data = json.loads(r.stdout.decode("utf-8", errors="replace"))
    except Exception as e:
        raise RuntimeError(f"JSON invalido del LLM: {e} | stdout={r.stdout[:300]}")
    return (data.get("content")
            or data.get("choices", [{}])[0].get("message", {}).get("content")
            or "")

def call_api(prompt):
    if BACKEND == "selenium":
        # Metodo directo a chat.deepseek.com via Chrome 9222 (el que el usuario valido).
        driver = get_driver()
        return preguntar_deepseek(prompt, driver)
    return call_api_curl(prompt)

def guardar(respuesta, art, reemplazar=False):
    slug = art["slug"]
    tema = art["tema"]
    title = extract_val(respuesta, "TITLE:") or tema[:60]
    excerpt = extract_val(respuesta, "EXCERPT:")
    html = extract_between(respuesta, "===HTML_START===", "===HTML_END===")
    if not html:
        for tipo, contenido in extraer_bloques(respuesta):
            if tipo == "html" or (tipo == "code" and ("<html" in contenido.lower() or "<!doctype" in contenido.lower())):
                html = contenido
                break
    if not html:
        m = re.search(r"(<!DOCTYPE html>.*)", respuesta, re.DOTALL | re.IGNORECASE)
        html = m.group(1).strip() if m else None
    if not html:
        return None, "sin HTML"

    html = re.sub(r"^```(?:html)?\s*\n?", "", html.strip())
    html = re.sub(r"\n?```$", "", html.strip())
    # algunos backends (toolbaz) devuelven HTML escapado (&lt;html&gt;...) o con sufijo [model:...]
    html = re.sub(r"[ \t]*\[model:[^\]\r\n]*\][ \t]*", "", html, flags=re.IGNORECASE)
    if "&lt;html" in html.lower() or "&lt;!doctype" in html.lower() or (html.count("&lt;") > 10 and "<html" not in html.lower()):
        import html as _html
        html = _html.unescape(html)
    # eliminar cualquier referencia a pollinations / URLs externas de imagen
    html = re.sub(r"https?://image\.pollinations\.ai/[^\"')\s]+", "imagen1.jpg", html)
    html = re.sub(r"https?://[^\"')\s]+\.(?:jpg|jpeg|png|webp)[^\"')\s]*", "imagen1.jpg", html)

    # normalizar link "Volver al portal/inicio" -> /inicio
    html = re.sub(r'(<a[^>]*class="back-portal"[^>]*href=")https?://(?:automatico|ultimolive)\.pages\.dev/?("[^>]*>)', r'\1https://automatico.pages.dev/inicio\2', html, flags=re.I)
    html = re.sub(r'(<a[^>]*href=")https?://(?:automatico|ultimolive)\.pages\.dev/?("[^>]*class="back-portal"[^>]*>)', r'\1https://automatico.pages.dev/inicio\2', html, flags=re.I)

    if not html.strip().startswith("<!DOCTYPE html>") and not html.strip().startswith("<html"):
        html = f"<!DOCTYPE html>\n<html lang=\"es\">\n<head><meta charset=\"UTF-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\"><title>{title}</title></head>\n<body>\n{html}\n</body>\n</html>"

    # sincronizar title: usar el mejor y forzarlo en HTML + JSON para que
    # inject-share-meta / OG / Facebook no muestren un titular distinto.
    t = re.search(r"<title>(.*?)</title>", html, re.S)
    if t:
        tn = t.group(1).strip()
        if tn and (len(tn) > len(title) or not title):
            title = tn
    if not title:
        title = tema[:60]
    # Forzar el mismo titulo en el HTML (evita JSON!=<title>!=og:title)
    if re.search(r"<title>.*?</title>", html, re.S):
        html = re.sub(r"<title>.*?</title>", f"<title>{title}</title>", html, count=1, flags=re.S)
    else:
        html = html.replace("<head>", f"<head><title>{title}</title>", 1)
    if not excerpt:
        excerpt = "Noticia: " + tema[:120]
    if "<footer>" not in html and "</body>" in html:
        html = html.replace("</body>",
            f"<footer style=\"text-align:center;padding:20px 10px;font-size:0.85em;color:#777;border-top:1px solid #ddd;margin-top:30px\"><p>Autor: ROSA EMILY | Fecha: {time.strftime('%Y-%m-%d')}</p></footer>\n</body>")

    carpeta = os.path.join(POSTS_DIR, slug)
    os.makedirs(carpeta, exist_ok=True)
    # copiar imagenes locales de art['imgs'] a imagen1/2/3.jpg
    imgs = art.get("imgs") or ["imagen1.jpg", "imagen2.jpg", "imagen3.jpg"]
    img_dir = art.get("img_dir") or os.path.join(HERE, "imgs_lote")
    n_copy = 0
    for j, imgname in enumerate(imgs[:3], 1):
        src = os.path.join(img_dir, imgname)
        dst = os.path.join(carpeta, f"imagen{j}.jpg")
        if os.path.isfile(src):
            try:
                from PIL import Image as _PILImage
                with open(src, "rb") as fh:
                    magic = fh.read(2)
                if magic == b"\xff\xd8":
                    shutil.copy2(src, dst)
                else:
                    im = _PILImage.open(src)
                    im.load()
                    if im.mode in ("RGBA", "LA", "P"):
                        im = im.convert("RGBA")
                        bg = _PILImage.new("RGB", im.size, (255, 255, 255))
                        bg.paste(im, mask=im.split()[-1])
                        im = bg
                    else:
                        im = im.convert("RGB")
                    im.save(dst, "JPEG", quality=88, optimize=True)
                n_copy += 1
            except Exception as e:
                print(f"[warn] imagen {imgname} no convertible a JPEG: {e}", flush=True)
                shutil.copy2(src, dst)
                n_copy += 1
    # limpiar referencias a imagenes que no existen (el modelo a veces cita imagen2/3
    # aunque solo se copio una): quita <figure> y <img> huerfanos.
    for j in (2, 3):
        if not os.path.isfile(os.path.join(carpeta, f"imagen{j}.jpg")):
            patron = r"<figure[^>]*>(?:(?!</figure>)[\s\S])*?imagen%d\.jpg(?:(?!</figure>)[\s\S])*?</figure>" % j
            html = re.sub(patron, "", html, flags=re.I)
            html = re.sub(r"<img[^>]+src=\"imagen%d\.jpg\"[^>]*>" % j, "", html, flags=re.I)
    # rutas absolutas: la SPA inyecta este HTML en otra ruta y "imagen1.jpg" daria 404
    html = re.sub(r'src="(?:\./)?(imagen\d+\.(?:jpg|jpeg|png|webp))"',
                  lambda m: f'src="/posts/{slug}/{m.group(1)}"', html, flags=re.I)
    p = os.path.join(carpeta, "index.html")
    with open(p, "w", encoding="utf-8") as f:
        f.write(html)

    nueva = {"slug": slug, "title": title, "author": "ROSA EMILY",
             "date": time.strftime("%Y-%m-%d"), "excerpt": excerpt,
             "thumbnail": f"/posts/{slug}/imagen1.jpg",
             "htmlPath": f"/posts/{slug}/index.html"}
    if reemplazar:
        gp = JSON_FILES[art["cat"]]
        if os.path.isfile(gp):
            data = json.load(open(gp, encoding="utf-8"))
            data = [e for e in data if e.get("slug") != slug]
            json.dump(data, open(gp, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    if not actualizar_json(JSON_FILES[art["cat"]], nueva):
        return None, "JSON duplicado (slug ya existe)"
    return {"title": title, "html_path": p, "imgs_copiadas": n_copy}, None

def nueva_conversacion(driver):
    """Abre un chat limpio en DeepSeek.

    Sin esto el modelo arrastra el articulo anterior y mezcla temas
    (visto 2026-12-07: la nota del hospital de Chincha salio titulada
    "Dengue en Chincha"). Se intenta siempre; si falla, se sigue igual.
    """
    if not _SELENIUM_OK:
        return False
    try:
        driver.get(DEEPSEEK_URL)
        WebDriverWait(driver, 25).until(EC.presence_of_element_located((By.XPATH, "//textarea")))
        time.sleep(2)
        print("[chat] conversacion nueva lista", flush=True)
        return True
    except Exception as e:
        print(f"[chat] aviso: no se pudo abrir chat nuevo ({e}); se continua", flush=True)
        return False


def main():
    solo = None
    if "--slug" in sys.argv:
        solo = sys.argv[sys.argv.index("--slug") + 1]
    lote = cargar_lote()
    resultados = []
    for i, art in enumerate(lote, 1):
        if solo and solo not in art.get("slug", ""):
            continue
        print(f"\n=== [{i}/{len(lote)}] {art.get('slug')}", flush=True)
        if art.get("cat") not in JSON_FILES:
            print(f"[{i}] FAIL: categoria invalida '{art.get('cat')}'", flush=True)
            resultados.append((art.get("slug"), False))
            continue
        ok_final = False
        for intento in (1, 2, 3):
            try:
                # Chat limpio por articulo: evita que el modelo mezcle la nota anterior.
                try:
                    if BACKEND == "selenium":
                        nueva_conversacion(get_driver())
                except Exception as e:
                    print(f"[chat] aviso: {e}", flush=True)
                print(f"[intento {intento}] preguntando a DeepSeek...", flush=True)
                resp = call_api(build_prompt(art["tema"], art.get("nota", "")))
                print(f"[intento {intento}] respuesta {len(resp)} chars", flush=True)
                guardado, err = guardar(resp, art)
                if err:
                    print(f"[intento {intento}] error guardado: {err}", flush=True)
                else:
                    p = guardado["html_path"]
                    sz = os.path.getsize(p)
                    html_actual = open(p, encoding="utf-8", errors="replace").read()
                    txt = html_actual.lower()
                    n_img = sum(txt.count(f"imagen{j}.jpg") for j in (1, 2, 3))
                    palabras = contar_palabras_html(html_actual)
                    print(f"[intento {intento}] OK: {guardado['title'][:70]} | size={sz} palabras={palabras} imgs_copiadas={guardado['imgs_copiadas']} refs_imagenes={n_img}", flush=True)
                    # Si salio corto, agregar secciones nuevas (misma base factual) antes de publicar.
                    if sz > 5000 and n_img >= 1 and guardado["imgs_copiadas"] >= 1 and palabras < MIN_PALABRAS:
                        print(f"[intento {intento}] articulo corto ({palabras} < {MIN_PALABRAS}); ampliando por secciones...", flush=True)
                        secciones = [
                            "Contexto y antecedentes",
                            "Impacto, consecuencias y perspectivas",
                            "Detalles clave, explicacion y que falta por saber",
                            "Cronologia y datos verificados",
                            "Voces expertas y posiciones en debate",
                        ]
                        for titulo in secciones:
                            if palabras >= OBJETIVO_PALABRAS:
                                break
                            try:
                                resp2 = call_api(prompt_seccion(html_actual, art, titulo))
                                sec = limpiar_seccion(resp2, titulo)
                                if not sec:
                                    print(f"[intento {intento}] seccion '{titulo}' vacia; sigo. Resp: {repr(str(resp2)[:200])}", flush=True)
                                    continue
                                html_actual = insertar_seccion(html_actual, sec)
                                with open(p, "w", encoding="utf-8") as fh:
                                    fh.write(html_actual)
                                palabras = contar_palabras_html(html_actual)
                                print(f"[intento {intento}] + seccion '{titulo}': palabras={palabras}", flush=True)
                            except Exception as e:
                                print(f"[intento {intento}] seccion '{titulo}' ERROR: {repr(e)}", flush=True)
                        sz = os.path.getsize(p)
                        n_img = sum(html_actual.lower().count(f"imagen{j}.jpg") for j in (1, 2, 3))
                    # validacion final: HTML grande + imagenes locales + longitud minima
                    if sz > 5000 and n_img >= 1 and guardado["imgs_copiadas"] >= 1 and palabras >= MIN_PALABRAS:
                        ok_final = True
                        break
                    else:
                        shutil.rmtree(os.path.dirname(p), ignore_errors=True)
                        gp = JSON_FILES.get(art["cat"])
                        if gp and os.path.isfile(gp):
                            data = json.load(open(gp, encoding="utf-8"))
                            data = [e for e in data if e.get("slug") != art.get("slug")]
                            json.dump(data, open(gp, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
                        print(f"[intento {intento}] contenido no valido (size={sz} imgs={n_img} palabras={palabras} copiadas={guardado['imgs_copiadas']}), reintentando...", flush=True)
            except Exception as e:
                print(f"[intento {intento}] ERROR: {repr(e)}", flush=True)
            time.sleep(5)
        resultados.append((art.get("slug"), ok_final))
    print("\n=== RESUMEN ===", flush=True)
    for s, ok in resultados:
        print(("OK  " if ok else "FAIL ") + s, flush=True)
    global _DRIVER
    if _DRIVER is not None:
        try:
            _DRIVER.quit()
        except Exception:
            pass
        _DRIVER = None
    print("FIN_BATCH", flush=True)

if __name__ == "__main__":
    main()