"""
JAVY — značka pro internet: ikony, náhledové obrázky při sdílení odkazu, manifest.

Generuje se z texty v site.json (název, kicker, EST, tagline), takže při změně textu v administraci
se obrázky samy přegenerují (build.py to zavolá). Potřebuje Pillow; bez něj se přeskočí
a zůstanou už vygenerované soubory v brand/.

Vyrobí do složky brand/:
  favicon.ico, favicon.svg, favicon-32.png, apple-touch-icon.png (180),
  icon-192.png, icon-512.png, icon-maskable-512.png,
  og-home.png, og-fotomat.png (1200×630 — Facebook, WhatsApp, iMessage, Slack, LinkedIn, X …)
"""
import os, hashlib

OUT = "brand"
PAPER = (243, 241, 234)
INK = (12, 11, 9)
FONT_BOLD = ["/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/Library/Fonts/Arial Bold.ttf",
             "C:/Windows/Fonts/arialbd.ttf", "/usr/share/fonts/truetype/msttcorefonts/Arial_Bold.ttf",
             "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]
FONT_BLACK = ["/System/Library/Fonts/Supplemental/Arial Black.ttf", "C:/Windows/Fonts/ariblk.ttf"] + FONT_BOLD


def _font(paths, size):
    from PIL import ImageFont
    for p in paths:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def _fit_text(img, text, box, fill, paths=FONT_BOLD):
    """Natáhne/stlačí text přesně do obdélníku (fit-to-width jako na webu)."""
    from PIL import Image, ImageDraw
    x0, y0, x1, y1 = box
    f = _font(paths, 400)
    l, t, r, b = f.getbbox(text)
    layer = Image.new("L", (r - l, b - t), 0)
    ImageDraw.Draw(layer).text((-l, -t), text, font=f, fill=255)
    layer = layer.resize((x1 - x0, y1 - y0), Image.LANCZOS)
    img.paste(fill, (x0, y0), layer)


def _spaced(draw, text, x, y, size, spacing, fill, anchor="l", paths=FONT_BOLD):
    f = _font(paths, size)
    widths = [draw.textlength(c, font=f) for c in text]
    total = sum(widths) + spacing * (len(text) - 1)
    cx = x - total if anchor == "r" else x
    for c, w in zip(text, widths):
        draw.text((cx, y), c, font=f, fill=fill)
        cx += w + spacing
    return total


def _mark(draw, x, y, h, fill, ring=3):
    """Značka ℗ — P v oválu (jako v logu na webu)."""
    w = int(h * 1.45)
    draw.ellipse((x, y, x + w, y + h), outline=fill, width=ring)
    f = _font(FONT_BLACK, int(h * 0.7))
    draw.text((x + w / 2, y + h / 2 + 1), "P", font=f, fill=fill, anchor="mm")
    return w


def _icon(size, safe=1.0):
    from PIL import Image, ImageDraw
    S = size * 4                                              # kreslí se 4× a zmenšuje → hladké hrany
    img = Image.new("RGB", (S, S), INK)
    d = ImageDraw.Draw(img)
    rx = int(S * 0.355 * safe)
    ry = int(rx * 0.78)
    cx = cy = S // 2
    d.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), outline=PAPER, width=max(4, int(S * 0.05 * safe)))
    f = _font(FONT_BLACK, int(S * 0.36 * safe))
    d.text((cx, cy + int(S * 0.012)), "P", font=f, fill=PAPER, anchor="mm")
    return img.resize((size, size), Image.LANCZOS)


def _og_home(site):
    from PIL import Image, ImageDraw
    W, H, M = 1200, 630, 64
    img = Image.new("RGB", (W, H), PAPER)
    d = ImageDraw.Draw(img)
    mw = _mark(d, M, 46, 38, INK)
    _spaced(d, str(site.get("kicker", "STUDIO · ARCHIVE")).upper(), M + mw + 18, 55, 21, 3.2, INK)
    _spaced(d, str(site.get("est", "EST. 2026")).upper(), W - M, 55, 21, 3.2, INK, anchor="r")
    _fit_text(img, str(site.get("name", "JAVY")).upper(), (M, 116, W - M, 352), INK)
    _fit_text(img, "PORTFOLIO", (M, 372, W - M, 524), INK)
    _spaced(d, str(site.get("tagline", "PHOTOGRAPHY & PROJECTS")).upper(), M, 562, 21, 3.2, INK)
    _spaced(d, "JAVYARC.COM", W - M, 562, 21, 3.2, INK, anchor="r")
    return img


def _og_fotomat(site):
    from PIL import Image, ImageDraw
    W, H, M = 1200, 630, 64
    img = Image.new("RGB", (W, H), INK)
    d = ImageDraw.Draw(img)
    mw = _mark(d, M, 46, 38, PAPER)
    _spaced(d, (str(site.get("name", "JAVY")).upper() + " · PHOTO BOOTH"), M + mw + 18, 55, 21, 3.2, PAPER)
    _spaced(d, "BLACK & WHITE · IN YOUR BROWSER", W - M, 55, 21, 3.2, PAPER, anchor="r")
    _fit_text(img, "FOTOMAT", (M, 130, W - M, 430), PAPER)
    _spaced(d, "PULL THE CORD · DROP A COIN · SMILE", M, 480, 26, 4, PAPER)
    _spaced(d, "NOTHING IS STORED ANYWHERE", M, 562, 21, 3.2, PAPER)
    _spaced(d, "JAVYARC.COM/FOTOMAT", W - M, 562, 21, 3.2, PAPER, anchor="r")
    return img


SVG = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0c0b09"/>'
       '<ellipse cx="32" cy="32" rx="22.5" ry="17.5" fill="none" stroke="#f3f1ea" stroke-width="3.4"/>'
       '<text x="32" y="41.3" text-anchor="middle" font-family="Arial Black,Arial,Helvetica,sans-serif" font-weight="900" font-size="23" fill="#f3f1ea">P</text></svg>\n')

MANIFEST = '''{
  "name": "%(title)s",
  "short_name": "%(short)s",
  "description": "%(desc)s",
  "start_url": "/",
  "scope": "/",
  "display": "standalone",
  "background_color": "#f3f1ea",
  "theme_color": "#f3f1ea",
  "icons": [
    { "src": "/brand/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "/brand/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
    { "src": "/brand/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" },
    { "src": "/brand/favicon.svg", "sizes": "any", "type": "image/svg+xml", "purpose": "any" }
  ]
}
'''


def generate(site, title, desc, force=False):
    """Vrátí True, když se něco vygenerovalo."""
    try:
        from PIL import Image  # noqa: F401
    except Exception:
        print("⚠️  ikony a náhledy pro sdílení přeskočeny (chybí Pillow)")
        return False
    os.makedirs(OUT, exist_ok=True)
    here = os.path.abspath(__file__)
    with open(here, "rb") as f:
        code = f.read()
    key = hashlib.md5(code + repr([site.get(k) for k in ("name", "kicker", "est", "tagline")]).encode()).hexdigest()
    stamp = os.path.join(OUT, ".stamp")
    needed = ["favicon.ico", "favicon.svg", "favicon-32.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png",
              "icon-maskable-512.png", "og-home.png", "og-fotomat.png"]
    old = open(stamp).read().strip() if os.path.exists(stamp) else ""
    if not force and old == key and all(os.path.exists(os.path.join(OUT, n)) for n in needed):
        _manifest(site, title, desc)
        return False
    big = _icon(256)
    big.save(os.path.join(OUT, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)])
    _icon(32).save(os.path.join(OUT, "favicon-32.png"), optimize=True)
    _icon(180).save(os.path.join(OUT, "apple-touch-icon.png"), optimize=True)
    _icon(192).save(os.path.join(OUT, "icon-192.png"), optimize=True)
    _icon(512).save(os.path.join(OUT, "icon-512.png"), optimize=True)
    _icon(512, safe=0.8).save(os.path.join(OUT, "icon-maskable-512.png"), optimize=True)   # maskable: obsah ve středních 80 %
    _og_home(site).save(os.path.join(OUT, "og-home.png"), optimize=True)
    _og_fotomat(site).save(os.path.join(OUT, "og-fotomat.png"), optimize=True)
    with open(os.path.join(OUT, "favicon.svg"), "w", encoding="utf-8") as f:
        f.write(SVG)
    _manifest(site, title, desc)
    with open(stamp, "w") as f:
        f.write(key)
    return True


def _manifest(site, title, desc):
    esc = lambda s: str(s).replace("\\", "\\\\").replace('"', '\\"')
    with open("manifest.webmanifest", "w", encoding="utf-8") as f:
        f.write(MANIFEST % {"title": esc(title), "short": esc(site.get("name", "JAVY"))[:12], "desc": esc(desc)})
