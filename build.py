#!/usr/bin/env python3
# Vyrobí photos/manifest.json ze složek v /photos.
#
# Složky:
#   - photos/<NN název>/ = jeden shoot; fotky přímo uvnitř
#   - když složka místo fotek obsahuje PODSLOŽKY (NN název) = SKUPINA (projekt),
#     každá podsložka = jeden shoot uvnitř skupiny (např. kapela "the creaks").
#   - číslo na začátku = pořadí; zbytek = titulek (na webu velkými).
#
# Manifest je AUTOGENEROVANÝ — needituj ho ručně.

import os, sys, re, json, shutil, subprocess, html, hashlib
from urllib.parse import quote, unquote

PHOTOS = "photos"
IMG_EXT = (".jpg", ".jpeg", ".png", ".webp")

# ═══════════════════════════════════════════════════════════════
#  NÁHLEDOVÉ (COVER) FOTKY  ─ tady si zvolíš, co se ukáže jako náhled
# ═══════════════════════════════════════════════════════════════
# Klíč   = název složky (přesně jak se jmenuje ve photos/)
# Hodnota= ČÍSLO fotky v pořadí (1 = první, 2 = druhá …)  NEBO  část názvu souboru
#
# • Když složku nevyplníš, použije se automaticky 3. fotka.
# • U SKUPINY (víc shootů) piš klíč "skupina/shoot".
#   Volitelně "skupina" (jen název skupiny) = náhled celé skupiny ve WORK.
#
# Příklady (odmaž # a uprav):
COVERS = {
    # "05 elektra": 4,                    # 4. fotka jako náhled
    # "06 reina": "reina-12",             # fotka, jejíž název obsahuje "reina-12"
    # "01 the creaks": "rebrand_tojevpici-104",   # náhled celé skupiny ve WORK
    # "01 the creaks/01 rebrand": 2,      # náhled shootu "rebrand" uvnitř skupiny
    # "01 the creaks/02 live": "live-3",
}

# Volby z klikacího UI (photos/covers.json) mají přednost před ručním COVERS výše.
def _load_json_covers():
    try:
        with open(os.path.join(PHOTOS, "covers.json"), encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except Exception:
        return {}
COVERS = {**COVERS, **_load_json_covers()}
# ═══════════════════════════════════════════════════════════════

def resolve_cover(key, images):
    """Vrátí URL náhledové fotky pro daný klíč (dle COVERS), jinak 3. fotku."""
    if not images:
        return None
    sel = COVERS.get(key)
    default = images[min(2, len(images) - 1)]
    if sel is None:
        return default
    if isinstance(sel, bool):            # jistota (True/False není platná volba)
        return default
    if isinstance(sel, int):
        return images[max(1, min(sel, len(images))) - 1]
    needle = str(sel).lower()
    for u in images:
        if needle in unquote(u).lower():
            return u
    print(f"     ⚠️  cover pro '{key}': nenašel jsem fotku obsahující '{sel}' → beru 3. fotku")
    return default

def natkey(s):
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", s)]

def slug(s):
    s = re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
    return s or "set"

def parse_name(name):
    m = re.match(r"^\s*(\d+)\s*[-_.\s]*\s*(.+?)\s*$", name)
    return (int(m.group(1)), m.group(2).strip()) if m else (9999, name.strip())

def images_in(folder):
    out = []
    for root, _, files in os.walk(folder):
        for f in files:
            if f.lower().endswith(IMG_EXT) and not f.startswith("."):
                out.append(os.path.relpath(os.path.join(root, f), ".").replace("\\", "/"))
    out.sort(key=natkey)
    return [quote(p, safe="/") for p in out]

def has_images_direct(folder):
    return any(f.lower().endswith(IMG_EXT) and not f.startswith(".") for f in os.listdir(folder))

# Shoot ve skupině se může jmenovat s datem: "2026-11-14 Název" (nebo "2026-11 Název").
# Datované shooty se řadí od NEJNOVĚJŠÍHO, takže nový shoot stačí přidat a je první.
# Starší bez data ("01 Název") jdou až za nimi, podle čísla.
DATE_RE = re.compile(r"^\s*(\d{4})-(\d{2})(?:-(\d{2}))?\s*[-_.\s]\s*(.+?)\s*$")

def parse_shoot_name(name):
    m = DATE_RE.match(name)
    if m:
        return "-".join(g for g in m.groups()[:3] if g), m.group(4)
    return None, parse_name(name)[1]

def subshoots(folder, parent):
    dated, plain = [], []
    for name in sorted(os.listdir(folder)):
        sub = os.path.join(folder, name)
        if os.path.isdir(sub) and not name.startswith(".") and images_in(sub):
            date, title = parse_shoot_name(name)
            imgs = images_in(sub)
            shoot = {"id": slug(title), "title": title, "images": imgs,
                     "cover": resolve_cover(f"{parent}/{name}", imgs)}
            if date:
                shoot["date"] = date
                dated.append(shoot)
            else:
                plain.append((parse_name(name)[0], shoot))
    dated.sort(key=lambda sh: (sh["date"], sh["title"]), reverse=True)
    plain.sort(key=lambda x: (x[0], x[1]["title"]))
    return dated + [sh for _, sh in plain]

# ═══════════════════════════════════════════════════════════════
#  NÁHLEDY (photos/_thumbs/…webp, delší strana 720 px)
#  Mřížka ve WORKu tahá tyhle malé WebP místo plných JPG. Generují se
#  automaticky (jen chybějící/zastaralé); když chybí PIL i ImageMagick,
#  přeskočí se a web si prostě vezme plnou fotku.
# ═══════════════════════════════════════════════════════════════
THUMBS = os.path.join(PHOTOS, "_thumbs")
THUMB_MAX = 720
MEDIUM = os.path.join(PHOTOS, "_m")          # střední velikost (1280 px) pro pás fotek a pozadí — plná jen v lightboxu
MEDIUM_MAX = 1280

def make_variant(dirname, max_side, quality, label, method=4):
    try:
        from PIL import Image, ImageOps
    except Exception:
        Image = None
    magick = shutil.which("magick") or shutil.which("convert")
    if Image is None and not magick:
        print(f"⚠️  {label} přeskočeny (chybí Pillow i ImageMagick)")
        return
    made = 0
    wanted = set()
    for root, dirs, files in os.walk(PHOTOS):
        dirs[:] = [d for d in dirs if not d.startswith((".", "_"))]
        for f in files:
            if not f.lower().endswith(IMG_EXT) or f.startswith("."):
                continue
            src = os.path.join(root, f)
            rel = os.path.splitext(os.path.relpath(src, PHOTOS))[0] + ".webp"
            dst = os.path.join(dirname, rel)
            wanted.add(os.path.abspath(dst))
            if os.path.exists(dst) and os.path.getmtime(dst) >= os.path.getmtime(src):
                continue
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            try:
                if Image is not None:
                    with Image.open(src) as im:
                        im = ImageOps.exif_transpose(im).convert("RGB")
                        im.thumbnail((max_side, max_side))
                        im.save(dst, "WEBP", quality=quality, method=method)
                else:
                    subprocess.run([magick, src, "-auto-orient", "-resize", f"{max_side}x{max_side}>",
                                    "-strip", "-quality", str(quality), dst], check=True, capture_output=True)
                made += 1
            except Exception as e:
                print(f"  ⚠️  {label} se nepovedl: {src} ({e})")
    removed = 0                                    # smazané fotky → smazat i odvozené verze
    for root, _, files in os.walk(dirname):
        for f in files:
            p = os.path.abspath(os.path.join(root, f))
            if p not in wanted:
                os.remove(p); removed += 1
    if made or removed:
        print(f"{label}: +{made} / -{removed}")

make_variant(THUMBS, THUMB_MAX, 72, "náhledy")
# q90: změřeno na tmavých i zrnitých fotkách (PSNR 40–44 dB) = bez viditelné ztráty, a přitom ~45 % menší než originál
make_variant(MEDIUM, MEDIUM_MAX, 90, "střední velikost", method=5)


# ═══════════════════════════════════════════════════════════════
#  TEXTY WEBU (site.json → HTML)
#  Prvky s data-site="klíč" dostanou text ze site.json; seznam kontaktů
#  se vygeneruje mezi <!--site:contacts--> a <!--/site:contacts-->.
#  Do HTML se to zapisuje napevno (web zůstává statický, nic se
#  nedoplňuje za běhu). Bez site.json se nic nemění.
# ═══════════════════════════════════════════════════════════════
SITE_FILES = ["index.html"]

def bake_site():
    try:
        with open("site.json", encoding="utf-8") as f:
            site = json.load(f)
    except FileNotFoundError:
        return
    except Exception as e:
        print(f"⚠️  site.json se nedá přečíst ({e}) — texty webu nechávám beze změny")
        return
    el = re.compile(r'(<(\w+)\b[^>]*\bdata-site="(\w+)"[^>]*>)(.*?)(</\2>)', re.S)
    changed = []
    for fn in SITE_FILES:
        if not os.path.exists(fn):
            continue
        with open(fn, encoding="utf-8") as f:
            src = f.read()
        def put(m):
            key = m.group(3)
            val = site.get(key)
            if not isinstance(val, str):
                return m.group(0)
            return m.group(1) + html.escape(val, quote=False) + m.group(5)
        out = el.sub(put, src)
        rows = []
        for c in site.get("contacts", []):
            label, text, href = (str(c.get(k, "")).strip() for k in ("label", "text", "href"))
            if not (label and text):
                continue
            ext = ' target="_blank" rel="noopener"' if href.lower().startswith("http") else ""
            link = (f'<a href="{html.escape(href, quote=True)}"{ext}>{html.escape(text, quote=False)}</a>'
                    if href else html.escape(text, quote=False))
            rows.append(f'          <li><span>{html.escape(label, quote=False)}</span>{link}</li>\n')
        out = re.sub(r'(<!--site:contacts-->\n).*?(          <!--/site:contacts-->)',
                     lambda m: m.group(1) + "".join(rows) + m.group(2), out, flags=re.S)
        if out != src:
            with open(fn, "w", encoding="utf-8") as f:
                f.write(out)
            changed.append(fn)
    if changed:
        print("texty webu zapsány do: " + ", ".join(changed))

bake_site()


# ═══════════════════════════════════════════════════════════════
#  FOTOMAT: výchozí grading pro všechny návštěvníky (site.json → "fotomat")
#  Zapíše se do lab/fotomat.js mezi /*site:grade*/ a /*/site:grade*/.
#  Admin ho do site.json vloží z tlačítka KOPÍROVAT v tajném panelu (klávesa G).
# ═══════════════════════════════════════════════════════════════
def bake_grade():
    fn = os.path.join("lab", "fotomat.js")
    try:
        with open("site.json", encoding="utf-8") as f:
            grade = json.load(f).get("fotomat", {})
        with open(fn, encoding="utf-8") as f:
            src = f.read()
    except Exception:
        return
    if not isinstance(grade, dict):
        return
    clean = {k: v for k, v in grade.items() if re.fullmatch(r"[A-Za-z]+", str(k)) and k != "sat"
             and isinstance(v, (int, float)) and not isinstance(v, bool)}
    blob = json.dumps(dict(sorted(clean.items())), separators=(", ", ": "))
    out = re.sub(r"/\*site:grade\*/.*?/\*/site:grade\*/", lambda m: f"/*site:grade*/{blob}/*/site:grade*/", src, flags=re.S)
    if out != src:
        with open(fn, "w", encoding="utf-8") as f:
            f.write(out)
        print("výchozí grading FOTOMATU zapsán do lab/fotomat.js")

bake_grade()

# ═══════════════════════════════════════════════════════════════
#  VIZUÁLNÍ EFEKTY (site.json → "fx", "gear")  →  fx.js
#  Nastavení se prožene fxconf.sanitize() (jen čísla v rozsahu, ano/ne, hodnoty ze seznamu)
#  a vypeče se do konstant BAKED a GEAR v fx.js. Ruční úprava fx.js tam nemá co dělat.
# ═══════════════════════════════════════════════════════════════
def bake_fx():
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    try:
        import fxconf
        with open("site.json", encoding="utf-8") as f:
            site = json.load(f)
        with open("fx.js", encoding="utf-8") as f:
            src = f.read()
    except Exception:
        return
    fx = json.dumps(fxconf.sanitize(site.get("fx")), separators=(",", ":"), sort_keys=True)
    gear = json.dumps(fxconf.gear_list(site.get("gear")), ensure_ascii=False, separators=(",", ":"))
    out = re.sub(r"/\*site:fx\*/.*?/\*/site:fx\*/", lambda m: f"/*site:fx*/{fx}/*/site:fx*/", src, count=1, flags=re.S)
    out = re.sub(r"/\*site:gear\*/.*?/\*/site:gear\*/", lambda m: f"/*site:gear*/{gear}/*/site:gear*/", out, count=1, flags=re.S)
    if out != src:
        with open("fx.js", "w", encoding="utf-8") as f:
            f.write(out)
        print("vizuální efekty zapsány do fx.js")

bake_fx()

# ═══════════════════════════════════════════════════════════════
#  HLAVIČKA PRO INTERNET: titulek, popis, ikona v záložce, náhled při sdílení odkazu
#  (Open Graph / Twitter / iMessage / WhatsApp), manifest, robots.txt, sitemap.xml.
#  Všechno se skládá ze site.json, takže změna názvu / popisu v administraci stačí;
#  obrázky (brand/*.png) generuje brand.py.
# ═══════════════════════════════════════════════════════════════
def _sentence(text, site):
    t = re.sub(r"\s+", " ", str(text or "")).strip().lower()
    t = re.sub(r"(^|[.!?]\s+)([^\W\d_])", lambda m: m.group(1) + m.group(2).upper(), t, flags=re.U)
    for w in (site.get("based"), site.get("name")):
        if w:
            t = re.sub(re.escape(str(w).lower()), str(w).title() if str(w).islower() or str(w).isupper() else str(w), t)
    return t

def bake_meta():
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    try:
        import brand
        with open("site.json", encoding="utf-8") as f:
            site = json.load(f)
    except Exception:
        return
    domain = "javyarc.com"
    try:
        with open("CNAME", encoding="utf-8") as f:
            domain = f.read().strip() or domain
    except Exception:
        pass
    base = "https://" + domain
    name = str(site.get("name", "JAVY")).strip() or "JAVY"
    tag = str(site.get("tagline", "")).strip()
    home_title = f"{name} — {tag.title()}" if tag else name
    home_desc = _sentence(site.get("about", ""), site) or home_title
    fm_title = f"{name} — FOTOMAT"
    fm_desc = f"{name} photo booth. Take a black-and-white photo right in the browser — nothing is stored anywhere."
    made = brand.generate(site, home_title, home_desc)
    if made:
        print("ikony a náhledy pro sdílení vygenerovány do brand/")
    esc = lambda x: html.escape(str(x), quote=True)

    def block(title, desc, path, img, alt, ld=None):
        url = base + path
        lines = [
            f"  <title>{html.escape(title)}</title>",
            f'  <meta name="description" content="{esc(desc)}" />',
            f'  <link rel="canonical" href="{esc(url)}" />',
            '  <meta name="robots" content="index, follow, max-image-preview:large" />',
            '  <meta name="theme-color" content="#f3f1ea" />',
            f'  <meta name="application-name" content="{esc(name)}" />',
            f'  <meta name="apple-mobile-web-app-title" content="{esc(name)}" />',
            '  <meta name="format-detection" content="telephone=no" />',
            '  <link rel="icon" href="/brand/favicon.svg" type="image/svg+xml" />',
            '  <link rel="icon" href="/brand/favicon.ico" sizes="48x48" />',
            '  <link rel="icon" href="/brand/favicon-32.png" type="image/png" sizes="32x32" />',
            '  <link rel="apple-touch-icon" href="/brand/apple-touch-icon.png" />',
            '  <link rel="manifest" href="/manifest.webmanifest" />',
            '  <meta property="og:type" content="website" />',
            f'  <meta property="og:site_name" content="{esc(name)}" />',
            f'  <meta property="og:title" content="{esc(title)}" />',
            f'  <meta property="og:description" content="{esc(desc)}" />',
            f'  <meta property="og:url" content="{esc(url)}" />',
            f'  <meta property="og:image" content="{esc(base + img)}" />',
            f'  <meta property="og:image:secure_url" content="{esc(base + img)}" />',
            '  <meta property="og:image:type" content="image/png" />',
            '  <meta property="og:image:width" content="1200" />',
            '  <meta property="og:image:height" content="630" />',
            f'  <meta property="og:image:alt" content="{esc(alt)}" />',
            '  <meta property="og:locale" content="en_US" />',
            '  <meta name="twitter:card" content="summary_large_image" />',
            f'  <meta name="twitter:title" content="{esc(title)}" />',
            f'  <meta name="twitter:description" content="{esc(desc)}" />',
            f'  <meta name="twitter:image" content="{esc(base + img)}" />',
            f'  <meta name="twitter:image:alt" content="{esc(alt)}" />',
        ]
        if ld:
            lines.append('  <script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/") + "</script>")
        return "  <!--site:meta-->\n" + "\n".join(lines) + "\n  <!--/site:meta-->"

    same = [str(c.get("href", "")) for c in site.get("contacts", []) if str(c.get("href", "")).startswith("https://")]
    mail = next((str(c.get("href", ""))[7:] for c in site.get("contacts", []) if str(c.get("href", "")).startswith("mailto:")), "")
    person = {"@context": "https://schema.org", "@type": "Person", "name": name, "url": base + "/", "jobTitle": "Photographer",
              "description": home_desc, "image": base + "/brand/og-home.png"}
    if site.get("based"):
        person["homeLocation"] = {"@type": "Place", "name": str(site["based"]).title()}
    if mail:
        person["email"] = mail
    if same:
        person["sameAs"] = same
    pages = [
        ("index.html", block(home_title, home_desc, "/", "/brand/og-home.png", f"{home_title} — black-and-white poster wordmark", person)),
        ("fotomat/index.html", block(fm_title, fm_desc, "/fotomat/", "/brand/og-fotomat.png", f"{name} FOTOMAT — photo booth in your browser")),
    ]
    for fn, blk in pages:
        if not os.path.exists(fn):
            continue
        with open(fn, encoding="utf-8") as f:
            src = f.read()
        if "<!--site:meta-->" in src:
            out = re.sub(r"  <!--site:meta-->.*?<!--/site:meta-->", lambda m: blk, src, count=1, flags=re.S)
        else:
            out = re.sub(r"[ \\t]*<title>.*?</title>\n", "", src, count=1, flags=re.S)
            out = re.sub(r'[ \\t]*<meta name="description"[^>]*>\n', "", out, count=1)
            out = re.sub(r'(<meta name="viewport"[^>]*>\n)', lambda m: m.group(1) + blk + "\n", out, count=1)
        if out != src:
            with open(fn, "w", encoding="utf-8") as f:
                f.write(out)
            print("hlavička pro sdílení a vyhledávače zapsána do", fn)
    # ikony i na ostatních stránkách (arc, studio) — jen odkazy na ikonu, jejich obsah se nemění
    icons = ('  <!--site:icons-->\n  <link rel="icon" href="/brand/favicon.svg" type="image/svg+xml" />\n'
             '  <link rel="icon" href="/brand/favicon.ico" sizes="48x48" />\n  <link rel="apple-touch-icon" href="/brand/apple-touch-icon.png" />\n  <!--/site:icons-->')
    for fn in ("arc/index.html", "studio/index.html"):
        if not os.path.exists(fn):
            continue
        with open(fn, encoding="utf-8") as f:
            src = f.read()
        if "<!--site:icons-->" in src:
            continue
        out = re.sub(r'(<meta name="viewport"[^>]*>\n)', lambda m: m.group(1) + icons + "\n", src, count=1)
        if out != src:
            with open(fn, "w", encoding="utf-8") as f:
                f.write(out)
            print("ikony přidány do", fn)
    with open("robots.txt", "w", encoding="utf-8") as f:
        f.write(f"User-agent: *\nAllow: /\n\nSitemap: {base}/sitemap.xml\n")
    with open("sitemap.xml", "w", encoding="utf-8") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                f"  <url><loc>{base}/</loc></url>\n  <url><loc>{base}/fotomat/</loc></url>\n"
                f"  <url><loc>{base}/assistant/</loc></url>\n  <url><loc>{base}/assistant/privacy/</loc></url>\n</urlset>\n")

bake_meta()

# ═══════════════════════════════════════════════════════════════
#  MĚŘENÍ NÁVŠTĚVNOSTI (GoatCounter, anonymní, bez cookies)
#  Kód se nastavuje v administraci (Pokročilé → Statistiky), uloží se do site.json ("analytics").
#  Bez kódu se nenačítá žádný měřicí skript.
# ═══════════════════════════════════════════════════════════════
def bake_analytics():
    try:
        with open("site.json", encoding="utf-8") as f:
            site = json.load(f)
    except Exception:
        return
    code = str((site.get("analytics") or {}).get("goatcounter", "")).strip().lower()
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,38}[a-z0-9]", code or ""):
        code = ""
    if code:
        tag = (f'<script data-goatcounter="https://{code}.goatcounter.com/count" '
               f'data-goatcounter-settings=\'{{"allow_local":false}}\' async src="https://gc.zgo.at/count.js"></script>')
    else:
        tag = "<!-- měření vypnuto -->"
    blk = f"  <!--site:analytics-->\n  {tag}\n  <!--/site:analytics-->"
    for fn in ("index.html", "fotomat/index.html"):
        if not os.path.exists(fn):
            continue
        with open(fn, encoding="utf-8") as f:
            src = f.read()
        if "<!--site:analytics-->" in src:
            out = re.sub(r"  <!--site:analytics-->.*?<!--/site:analytics-->", lambda m: blk, src, count=1, flags=re.S)
        else:
            out = src.replace("</head>", blk + "\n</head>", 1)
        if out != src:
            with open(fn, "w", encoding="utf-8") as f:
                f.write(out)
            print("měření:", "zapnuto (" + code + ")" if code else "vypnuto", "→", fn)

bake_analytics()

# ═══════════════════════════════════════════════════════════════
#  404.html — špatná adresa = FOTOMAT (GitHub Pages ho ukáže u každé neexistující URL).
#  Generuje se z fotomat/index.html, ať se obě stránky nerozejdou; mění se jen texty a meta.
#  Absolutní cesty fungují díky <base href="/">.
# ═══════════════════════════════════════════════════════════════
def bake_404():
    src_fn = os.path.join("fotomat", "index.html")
    if not os.path.exists(src_fn):
        return
    with open(src_fn, encoding="utf-8") as f:
        t = f.read()
    t = re.sub(r"  <!--site:meta-->.*?<!--/site:meta-->", lambda m: (
        "  <title>404 — wrong place · JAVY</title>\n"
        '  <meta name="robots" content="noindex, nofollow" />\n'
        '  <meta name="theme-color" content="#f3f1ea" />\n'
        '  <link rel="icon" href="/brand/favicon.svg" type="image/svg+xml" />\n'
        '  <link rel="icon" href="/brand/favicon.ico" sizes="48x48" />\n'
        '  <link rel="apple-touch-icon" href="/brand/apple-touch-icon.png" />'), t, count=1, flags=re.S)
    t = t.replace("<span>JAVY · FOTOMAT</span>", "<span>JAVY · ERROR 404</span>", 1)
    t = t.replace("<b>Take a photo.</b>", "<b>404. Wrong place. But you can still get a photo.</b>", 1)
    t = t.replace("<span>pull the cord · drop a ℗ in the slot · your camera, nothing is stored anywhere</span>",
                  "<span>but since you are here, the booth is open · pull the cord · drop a ℗ in the slot · your camera, nothing is stored anywhere</span>", 1)
    t = t.replace('<a id="fmReveal" class="link fm-reveal" href="/" hidden>OPEN PORTFOLIO ↗</a>',
                  '<a id="fmReveal" class="link fm-reveal on e404" href="/">THE PAGE YOU WANTED DOESN\'T EXIST — TAKE ME TO THE REAL WEBSITE ↗</a>', 1)
    t = t.replace("<title>", "<title>", 1)
    with open("404.html", "w", encoding="utf-8") as f:
        f.write(t)

bake_404()

# ═══════════════════════════════════════════════════════════════
#  KONTAKTNÍ FORMULÁŘ (okno „WRITE TO ME"): tlačítko v Contact se vloží jen když je
#  v administraci zapnutý a vyplněný klíč Turnstile (site.json → "contactform").
#  Zprávy jdou na Project Control (POST /v1/contact) a končí ve Schránce.
# ═══════════════════════════════════════════════════════════════
def bake_form():
    try:
        with open("site.json", encoding="utf-8") as f:
            site = json.load(f)
        with open("index.html", encoding="utf-8") as f:
            src = f.read()
    except Exception:
        return
    cf = site.get("contactform") or {}
    key = str(cf.get("sitekey", "")).strip()
    ep = str(cf.get("endpoint", "")).strip() or "https://api.javyarc.com/v1/contact"
    ok = bool(cf.get("enabled")) and re.fullmatch(r"[0-9A-Za-z_-]{10,80}", key or "") and re.fullmatch(r"https://[A-Za-z0-9.-]+(/[A-Za-z0-9._~/-]*)?", ep)
    if ok:
        row = (f'          <li class="cf-row-li"><span>MESSAGE</span><a href="#" role="button" data-cf-endpoint="{html.escape(ep)}" '
               f'data-cf-key="{html.escape(key)}">WRITE TO ME ↗</a></li>\n')
    else:
        row = ""
    blk = "          <!--site:form-->\n" + row + "          <!--/site:form-->"
    out = re.sub(r"          <!--site:form-->.*?<!--/site:form-->", lambda m: blk, src, count=1, flags=re.S)
    if out != src:
        with open("index.html", "w", encoding="utf-8") as f:
            f.write(out)
        print("kontaktní formulář:", "zapnut" if ok else "vypnut")

bake_form()

# ═══════════════════════════════════════════════════════════════
#  CACHE-BUSTING: ?v=… u skriptů a stylesheetů v HTML = otisk obsahu souboru.
#  Změní se soubor → změní se otisk → prohlížeč si ho stáhne znovu.
#  (Nikdo už nemusí ručně zvyšovat čísla verzí.)
# ═══════════════════════════════════════════════════════════════
def bump_assets():
    pages = ["index.html", "fotomat/index.html", "404.html", "arc/index.html", "studio/index.html"]
    ref = re.compile(r'((?:src|href)=")([^"?#:]+\.(?:js|css))\?v=[^"]*(")')
    changed = []
    for fn in pages:
        if not os.path.exists(fn):
            continue
        with open(fn, encoding="utf-8") as f:
            src = f.read()
        root = "" if '<base href="/"' in src else os.path.dirname(fn)
        def fix(m):
            path = os.path.normpath(os.path.join(root, m.group(2)))
            if not os.path.isfile(path):
                return m.group(0)
            with open(path, "rb") as f:
                h = hashlib.md5(f.read()).hexdigest()[:8]
            return f"{m.group(1)}{m.group(2)}?v={h}{m.group(3)}"
        out = ref.sub(fix, src)
        if out != src:
            with open(fn, "w", encoding="utf-8") as f:
                f.write(out)
            changed.append(fn)
    if changed:
        print("verze souborů (cache) aktualizovány v: " + ", ".join(changed))

bump_assets()

sets = []
skipped = []      # prázdné složky (bez fotek) — nahlásíme je na konci
for name in sorted(os.listdir(PHOTOS)):
    folder = os.path.join(PHOTOS, name)
    if not os.path.isdir(folder) or name.startswith(".") or name.startswith("_"):
        continue
    order, title = parse_name(name)
    entry = {"order": order, "id": slug(title), "title": title, "credit": ""}

    if has_images_direct(folder):
        entry["images"] = images_in(folder)          # jeden shoot
        entry["cover"] = resolve_cover(name, entry["images"])
    else:
        shoots = subshoots(folder, name)
        if not shoots:
            skipped.append(name)                       # prázdná složka → přeskoč a nahlas
            continue
        entry["shoots"] = shoots                       # skupina víc shootů
        # náhled celé skupiny ve WORK: buď z COVERS["skupina"], jinak cover 1. shootu
        all_imgs = [u for sh in shoots for u in sh["images"]]
        entry["cover"] = resolve_cover(name, all_imgs) if name in COVERS else shoots[0]["cover"]

    sets.append(entry)

sets.sort(key=lambda s: (s["order"], s["title"]))
for s in sets:
    del s["order"]

out = {
    "_comment": "AUTOGENEROVANO build.py ze slozek v /photos. NEEDITUJ rucne.",
    "sets": sets,
}
with open(os.path.join(PHOTOS, "manifest.json"), "w") as f:
    json.dump(out, f, ensure_ascii=False, indent=2)

print(f"OK — {len(sets)} položek:")
for s in sets:
    if "shoots" in s:
        print(f"  [skupina] {s['title']}  →  " + ", ".join(f"{sh['title']}({len(sh['images'])})" for sh in s["shoots"]))
    else:
        print(f"  {s['title']}  ({len(s['images'])} fotek)")

if skipped:
    print()
    print("⚠️  PŘESKOČENO (prázdné složky — nejsou v nich žádné fotky):")
    for name in skipped:
        print(f"     • {name}   →  nahraj do ní fotky (nebo podsložky se shooty) a spusť znovu")
