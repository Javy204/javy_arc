"""
Sdílená konfigurace VIZUÁLNÍCH EFEKTŮ webu (vlna v textu, kurzor, sklo, poletující prvky, zrno…).

Používá ji build.py (zapíše nastavení do fx.js) i cover_admin.py (záložka „Vzhled“ s živým náhledem).
Jediný zdroj pravdy o tom, co jde nastavit, v jakém rozsahu a co je výchozí.
Cokoli, co přijde zvenku (site.json, administrace), se vždy prožene sanitize() —
do JavaScriptu se tak dostanou jen čísla v rozsahu, ano/ne a hodnoty ze seznamu.
"""
import re

# (typ, výchozí, [min, max] | [hodnoty])
SCHEMA = {
    "text": {                                   # velké nadpisy reagují na myš / prst
        "on":       ("bool", True),
        "mode":     ("enum", "wave", ["wave", "lift", "repel"]),
        "strength": ("num", 55, 0, 100),
        "radius":   ("num", 22, 6, 60),         # dosah v % šířky okna
        "tail":     ("num", 60, 0, 100),        # jak dlouho písmena doznívají
        "scroll":   ("num", 35, 0, 100),        # vlnění při scrollování
        "outline":  ("bool", False),            # písmena pod kurzorem se změní na obrys
        "titles":   ("bool", True),             # úvodní / About / Contact nadpisy
        "work":     ("bool", True),             # názvy shootů ve WORK
    },
    "cursor": {
        "style": ("enum", "system", ["system", "dot", "ring", "cross", "finder", "blend", "label"]),
        "size":  ("num", 34, 12, 90),
        "lag":   ("num", 35, 0, 90),            # setrvačnost = plynulost
    },
    "glass": {                                  # „mražené sklo“ pod menu a panely
        "on":       ("bool", False),
        "tone":     ("enum", "dark", ["dark", "light"]),
        "blur":     ("num", 16, 0, 40),
        "tint":     ("num", 38, 0, 90),
        "saturate": ("num", 150, 100, 220),
        "hud":      ("bool", True),             # horní lišta
        "panels":   ("bool", True),             # výsuvný panel, lightbox
    },
    "float": {                                  # věci, které poletují po webu
        "kind":   ("enum", "none", ["none", "marks", "crosses", "gear", "frames", "dust", "mix"]),
        "amount": ("num", 12, 1, 40),
        "speed":  ("num", 30, 0, 100),
        "scroll": ("num", 60, 0, 100),          # jak moc je rozhýbe scroll
        "react":  ("bool", True),               # couvají před kurzorem
    },
    "grain": {
        "amount": ("num", 0, 0, 100),
        "move":   ("bool", True),
    },
    "magnet": {                                 # tlačítka a odkazy se přitahují ke kurzoru
        "on":       ("bool", False),
        "strength": ("num", 40, 0, 100),
    },
    "snow": {                                   # sníh s fyzikou: padá, usazuje se, dá se s ním hrát
        "on":      ("bool", True),
        "season":  ("enum", "winter", ["winter", "always"]),   # winter = 20. 11. – 15. 3., pak se vypne sám
        "amount":  ("num", 45, 5, 100),
        "size":    ("num", 50, 10, 100),
        "wind":    ("num", 12, -100, 100),      # záporné = zleva doprava opačně
        "gust":    ("num", 35, 0, 100),         # náhodné poryvy
        "pile":    ("num", 60, 0, 100),         # kolik se ho nasype (0 = nic se neusazuje)
        "react":   ("num", 65, 0, 100),         # jak moc ho odfoukne myš / prst
        "tone":    ("enum", "white", ["white", "ice", "ink"]),
        "floor":   ("bool", True),              # na spodu obrazovky
        "text":    ("bool", True),              # na písmenech velkých nadpisů
        "photos":  ("bool", True),              # na horních hranách fotek
        "ui":      ("bool", True),              # na panelech, kartách a lištách
        "play":    ("bool", True),              # klik = závan, držení = shrabování
        "plow":    ("bool", True),              # sněžný pluh odhrne sníh ze dna, když se naplní
        "plowAt":  ("num", 70, 30, 95),         # při kolika % zaplnění dna pluh přijede
    },
}

# Rychlé styly: jen to, co se mění oproti výchozímu stavu
PRESETS = {
    "off": {
        "label": "Vypnuto", "note": "Čistý web bez efektů",
        "fx": {"text": {"on": False}, "cursor": {"style": "system"}, "glass": {"on": False},
               "float": {"kind": "none"}, "grain": {"amount": 0}, "magnet": {"on": False}, "snow": {"on": False}},
    },
    "winter": {
        "label": "Zima", "note": "Sníh, který se usazuje a hraje si s tebou",
        "fx": {"text": {"on": True, "mode": "lift", "strength": 42, "radius": 22, "tail": 68, "scroll": 25, "outline": False},
               "cursor": {"style": "ring", "size": 36, "lag": 40},
               "glass": {"on": True, "tone": "light", "blur": 20, "tint": 42, "saturate": 140, "hud": True, "panels": True},
               "float": {"kind": "none"}, "grain": {"amount": 10, "move": True}, "magnet": {"on": False},
               "snow": {"on": True, "season": "winter", "amount": 55, "size": 55, "wind": 14, "gust": 40, "pile": 70, "react": 70, "tone": "white"}},
    },
    "calm": {
        "label": "Klid", "note": "Jemná vlna a tečka",
        "fx": {"text": {"on": True, "mode": "lift", "strength": 38, "radius": 20, "tail": 70, "scroll": 20, "outline": False},
               "cursor": {"style": "dot", "size": 22, "lag": 45}, "glass": {"on": False},
               "float": {"kind": "none"}, "grain": {"amount": 0}, "magnet": {"on": False}},
    },
    "kinetic": {
        "label": "Kinetic", "note": "Vlna, hledáček a štítky foťáků",
        "fx": {"text": {"on": True, "mode": "wave", "strength": 78, "radius": 28, "tail": 62, "scroll": 70, "outline": True},
               "cursor": {"style": "finder", "size": 46, "lag": 30}, "glass": {"on": False},
               "float": {"kind": "mix", "amount": 16, "speed": 34, "scroll": 80, "react": True},
               "grain": {"amount": 16, "move": True}, "magnet": {"on": True, "strength": 45}},
    },
    "glass": {
        "label": "Sklo", "note": "Mražené sklo jako v Apple",
        "fx": {"text": {"on": True, "mode": "lift", "strength": 50, "radius": 24, "tail": 66, "scroll": 30, "outline": False},
               "cursor": {"style": "ring", "size": 38, "lag": 40},
               "glass": {"on": True, "tone": "dark", "blur": 22, "tint": 34, "saturate": 170, "hud": True, "panels": True},
               "float": {"kind": "none"}, "grain": {"amount": 0}, "magnet": {"on": True, "strength": 30}},
    },
    "darkroom": {
        "label": "Komora", "note": "Zrno, mířidla a prach",
        "fx": {"text": {"on": True, "mode": "repel", "strength": 60, "radius": 22, "tail": 55, "scroll": 25, "outline": False},
               "cursor": {"style": "cross", "size": 56, "lag": 25}, "glass": {"on": False},
               "float": {"kind": "dust", "amount": 28, "speed": 22, "scroll": 70, "react": True},
               "grain": {"amount": 42, "move": True}, "magnet": {"on": False}},
    },
}

MAX_GEAR = 8


def defaults():
    out = {}
    for sec, fields in SCHEMA.items():
        out[sec] = {k: spec[1] for k, spec in fields.items()}
    return out


def _clean_value(spec, v):
    kind = spec[0]
    if kind == "bool":
        return v if isinstance(v, bool) else spec[1]
    if kind == "enum":
        return v if isinstance(v, str) and v in spec[2] else spec[1]
    if kind == "num":
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            return spec[1]
        lo, hi = spec[2], spec[3]
        v = max(lo, min(hi, v))
        return int(round(v))
    return spec[1]


def sanitize(fx):
    """Vrátí VŽDY úplný, bezpečný slovník (chybějící/špatné hodnoty = výchozí)."""
    fx = fx if isinstance(fx, dict) else {}
    out = {}
    for sec, fields in SCHEMA.items():
        src = fx.get(sec) if isinstance(fx.get(sec), dict) else {}
        out[sec] = {k: _clean_value(spec, src.get(k, spec[1])) for k, spec in fields.items()}
    return out


def gear_list(text):
    """'SONY A7 IV · LEICA M3, FUJIFILM X-T20' → ['SONY A7 IV', 'LEICA M3', 'FUJIFILM X-T20']"""
    parts = re.split(r"\s*[·•|/,;]\s*", str(text or ""))
    out = []
    for p in parts:
        p = re.sub(r"[^\w\s.\-+/α]", "", p, flags=re.U).strip().upper()
        if p and len(p) <= 40 and p not in out:
            out.append(p)
    return out[:MAX_GEAR]


def schema_for_ui():
    """Rozsahy pro administraci (stejná čísla, jaká vynucuje sanitize)."""
    ui = {}
    for sec, fields in SCHEMA.items():
        ui[sec] = {}
        for k, spec in fields.items():
            if spec[0] == "num":
                ui[sec][k] = {"type": "num", "def": spec[1], "min": spec[2], "max": spec[3]}
            elif spec[0] == "enum":
                ui[sec][k] = {"type": "enum", "def": spec[1], "values": spec[2]}
            else:
                ui[sec][k] = {"type": "bool", "def": spec[1]}
    return ui
