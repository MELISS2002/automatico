# -*- coding: utf-8 -*-
"""Publicacion en Facebook via el MCP remoto de Composio (sin token de Graph API).

Se usa como respaldo cuando el token de pagina esta invalidado (code 190/460).
El cliente MCP vive en C:\\Users\\dza\\.config\\opencode\\composio-mcp\\client.py.

Uso:
    import fb_composio
    ok, pid = fb_composio.publicar_link(PAGE_ID, mensaje, url)
    ok, pid = fb_composio.publicar_foto(PAGE_ID, url_imagen, caption)
"""
import sys

CLIENT_DIR = r"C:\Users\dza\.config\opencode\composio-mcp"
if CLIENT_DIR not in sys.path:
    sys.path.insert(0, CLIENT_DIR)

try:
    from client import multi_execute as _multi_execute
    DISPONIBLE = True
except Exception as _e:  # pragma: no cover
    DISPONIBLE = False
    _ERROR_IMPORT = str(_e)


def _id_de(r):
    try:
        resp = r["data"]["results"][0]["response"]
        if resp.get("successful") is False or resp.get("error"):
            err = resp.get("error") or resp
            return None, str(err)[:300]
        d = resp.get("data") or {}
        pid = d.get("post_id") or d.get("id") or resp.get("id")
        return pid, None if pid else "sin id en la respuesta"
    except Exception:
        return None, str(r)[:300]


def publicar_link(page_id, message, link):
    """Post de texto+link (Facebook arma la tarjeta con la imagen OG)."""
    if not DISPONIBLE:
        return False, "fb_composio no disponible"
    r = _multi_execute([{"tool_slug": "FACEBOOK_CREATE_POST",
                         "arguments": {"page_id": str(page_id), "message": message,
                                       "link": link, "published": True}}])
    pid, err = _id_de(r)
    return bool(pid), pid or err


def publicar_foto(page_id, url_imagen, caption):
    """Post de foto usando una URL publica de imagen."""
    if not DISPONIBLE:
        return False, "fb_composio no disponible"
    r = _multi_execute([{"tool_slug": "FACEBOOK_CREATE_PHOTO_POST",
                         "arguments": {"page_id": str(page_id), "url": url_imagen,
                                       "caption": caption}}])
    pid, err = _id_de(r)
    return bool(pid), pid or err


if __name__ == "__main__":
    print("fb_composio disponible:", DISPONIBLE)
