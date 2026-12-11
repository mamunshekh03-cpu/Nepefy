"""Subset the self-hosted Material Symbols font down to the ligatures this app uses.

The full Material Symbols Outlined static font is ~318 KB and carries ~4,300
icon ligatures. Only a few hundred are referenced by the app, and shipping the
whole file is a large part of the mobile first-load budget (it is preloaded on
every page view).

This script scans `src/` for identifiers that match an icon ligature in the font
and writes a subset to `public/fonts/material-symbols-outlined.woff2`
(~20 KB instead of ~318 KB).

Run after adding new icons:

    python scripts/subset-icon-font.py

Requirements:
    pip install fonttools brotli

Keep the upstream full font at `scripts/material-symbols-outlined.full.woff2`
(it is committed so anyone can regenerate the subset).
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
FULL_FONT = ROOT / "scripts" / "material-symbols-outlined.full.woff2"
OUT_FONT = ROOT / "public" / "fonts" / "material-symbols-outlined.woff2"

IDENT_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
SOURCE_GLOB = ("*.ts", "*.tsx", "*.js", "*.jsx")

# Names assembled at runtime (template literals, spread maps, ...) are listed
# explicitly so a refactor can never drop them silently.
EXTRA = {
    "arrow_drop_up",
    "arrow_drop_down",
    "arrow_upward",
    "arrow_downward",
    "trending_up",
    "trending_down",
    "trending_flat",
    "chevron_left",
    "chevron_right",
    "keyboard_arrow_up",
    "keyboard_arrow_down",
}


def ligature_map(font: TTFont) -> dict[str, str]:
    """Return {ligature text ("arrow_drop_down"): glyph name} for the font."""
    gsub = font["GSUB"].table
    mapping: dict[str, str] = {}
    for lookup in gsub.LookupList.Lookup:
        for subtable in lookup.SubTable:
            real = getattr(subtable, "ExtSubTable", subtable)
            for first, records in getattr(real, "ligatures", {}).items():
                for record in records:
                    raw = "".join([first] + list(record.Component))
                    text = raw.replace("underscore", "_").replace("digit_", "")
                    mapping[text] = record.LigGlyph
    return mapping


def collect_icon_names(supported: set[str]) -> set[str]:
    found: set[str] = set(EXTRA)
    for pattern in SOURCE_GLOB:
        for path in SRC.rglob(pattern):
            text = path.read_text(encoding="utf-8", errors="ignore")
            for token in IDENT_RE.findall(text):
                plain = token[1:] if token.startswith("_") else token
                if plain in supported:
                    found.add(plain)
                if token in supported:
                    found.add(token)
    return {name for name in found if name in supported}


def prune_icon_ligatures(font: TTFont, keep: set[str]) -> int:
    """Drop every icon ligature whose glyph is not in `keep`.

    pyftsubset keeps a ligature glyph whenever all of its component glyphs
    survive (the letters a-z, "_" and digits are always kept so ligature strings
    stay typeable). That would retain all ~4,300 icons, so unused rules are
    removed from GSUB before subsetting.
    """
    gsub = font["GSUB"].table
    dropped = 0
    for lookup in gsub.LookupList.Lookup:
        for subtable in lookup.SubTable:
            real = getattr(subtable, "ExtSubTable", subtable)
            ligatures = getattr(real, "ligatures", None)
            if not ligatures:
                continue
            for first, records in list(ligatures.items()):
                kept = [r for r in records if r.LigGlyph in keep]
                dropped += len(records) - len(kept)
                if kept:
                    ligatures[first] = kept
                else:
                    del ligatures[first]
    return dropped


def main() -> int:
    if not FULL_FONT.exists():
        print(f"error: full font not found at {FULL_FONT}", file=sys.stderr)
        return 1

    font = TTFont(str(FULL_FONT))
    mapping = ligature_map(font)
    supported = set(mapping)
    names = collect_icon_names(supported)
    if not names:
        print("error: no icon names detected", file=sys.stderr)
        return 1

    # Keep by glyph so aliases that share a glyph (card_giftcard -> redeem) and
    # every spelling of the same icon survive.
    keep_glyphs = {mapping[name] for name in names}
    dropped = prune_icon_ligatures(font, keep_glyphs)

    pruned_font = ROOT / "scripts" / ".material-symbols-pruned.woff2"
    font.flavor = "woff2"
    font.save(str(pruned_font))
    font.close()

    # The icon text doubles as the input for pyftsubset, which retains the
    # letters, "_" and digits needed to type a ligature name.
    text_file = ROOT / "scripts" / ".icon-subset-input.txt"
    text_file.write_text("\n".join(sorted(names)), encoding="utf-8")

    subset.main(
        [
            str(pruned_font),
            f"--output-file={OUT_FONT}",
            f"--text-file={text_file}",
            "--flavor=woff2",
            "--layout-features=rlig",
            "--no-hinting",
            "--desubroutinize",
            "--drop-tables+=DSIG",
        ]
    )

    before = FULL_FONT.stat().st_size
    after = OUT_FONT.stat().st_size
    text_file.unlink(missing_ok=True)
    pruned_font.unlink(missing_ok=True)
    print(f"icons kept: {len(names)} (dropped {dropped} unused ligatures)")
    print(f"{before / 1024:.1f} KB -> {after / 1024:.1f} KB ({(1 - after / before) * 100:.0f}% smaller)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
