"""Cuts the desktop's Inter (the npm package's variable file) into the static
weights iOS bundles: python3 ios/scripts/inter-fonts.py (fonttools, brotli)."""
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"
OUT = ROOT / "ios/App/Fonts"

for style, weight in {"Regular": 400, "Medium": 500, "SemiBold": 600, "Bold": 700}.items():
    font = instantiateVariableFont(TTFont(SOURCE), {"wght": weight})
    font.flavor = None
    linked = style in ("Regular", "Bold")
    names = {
        1: "Inter" if linked else f"Inter {style}", 2: style if linked else "Regular",
        3: f"Inter-{style}", 4: f"Inter {style}", 6: f"Inter-{style}", 16: "Inter", 17: style,
    }
    table = font["name"]
    table.names = [n for n in table.names if n.nameID not in {*names, 25}]
    for key, value in names.items():
        table.setName(value, key, 3, 1, 0x409)
    font["OS/2"].usWeightClass = weight
    bold = style == "Bold"
    font["OS/2"].fsSelection = (font["OS/2"].fsSelection & ~0x61) | (0x20 if bold else 0x40)
    font["head"].macStyle = 1 if bold else 0
    if "STAT" in font:
        del font["STAT"]
    font.save(OUT / f"Inter-{style}.ttf")
