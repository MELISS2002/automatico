# -*- coding: utf-8 -*-
"""Chequeo estructural rapido de los posts enriquecidos (uso interno)."""
import sys
from html.parser import HTMLParser
from pathlib import Path

VOID = {'meta', 'link', 'img', 'br', 'hr', 'input', 'source', 'area',
        'base', 'col', 'embed', 'param', 'track', 'wbr'}


class P(HTMLParser):
    def __init__(self):
        super().__init__()
        self.stack = []
        self.err = []

    def handle_starttag(self, tag, attrs):
        if tag not in VOID:
            self.stack.append(tag)

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        if self.stack and self.stack[-1] == tag:
            self.stack.pop()
        elif tag in self.stack:
            while self.stack and self.stack[-1] != tag:
                self.stack.pop()
            if self.stack:
                self.stack.pop()
        else:
            self.err.append(('cierre huerfano', tag))


def main(slugs):
    fallos = 0
    for s in slugs:
        f = Path(__file__).resolve().parent / "posts" / s / "index.html"
        if not f.is_file():
            print(f"{s}: FALTA")
            fallos += 1
            continue
        t = f.read_text(encoding='utf-8')
        p = P()
        p.feed(t)
        mal = bool(p.stack) or bool(p.err)
        fallos += 1 if mal else 0
        print(f"{s}: bytes={len(t)} pendientes={p.stack[:5]} errores={p.err[:3]} "
              f"marcas={t.count('ul-monetizacion-v2')} ads={t.count('adsbygoogle.js')}")
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
