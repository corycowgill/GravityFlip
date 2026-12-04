#!/usr/bin/env python3
"""Builds the UI font assets for the in-engine (three.js) interface.

  assets/ui/font.png   single-channel signed-distance-field atlas (two faces)
  assets/ui/font.json  glyph metrics for the atlas, plus vector outlines of the
                       display face for extruded 3D lettering

Needs: pip install pillow numpy scipy fonttools
Usage: python3 tools/fonts/build_font.py
"""
import json, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage
from fontTools.ttLib import TTFont
from fontTools.pens.basePen import BasePen

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "assets", "ui")
ASCII = "".join(chr(c) for c in range(32, 127))
FACES = [
    # name, file, em size in the atlas (px), characters
    ("display", "Orbitron-Black.ttf", 60, ASCII),
    ("text", "Oxanium-SemiBold.ttf", 50, ASCII + "·—…’×"),
]
SS = 4            # supersampling used to measure distances
SPREAD = 7        # distance range stored either side of the outline, atlas px
ATLAS = 1024
OUTLINE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?-"


def sdf_glyph(font, ch, em):
    """Returns (uint8 image or None, x offset, y offset from baseline top, advance) in atlas px."""
    adv = font.getlength(ch) / SS
    box = font.getbbox(ch)                       # relative to the drawing origin (ascender line)
    if box is None or box[2] <= box[0] or box[3] <= box[1]:
        return None, 0, 0, adv
    pad = (SPREAD + 1) * SS
    w, h = box[2] - box[0] + 2 * pad, box[3] - box[1] + 2 * pad
    w += -w % SS; h += -h % SS
    im = Image.new("L", (w, h), 0)
    ImageDraw.Draw(im).text((pad - box[0], pad - box[1]), ch, font=font, fill=255)
    a = np.asarray(im, dtype=np.float32) / 255.0
    inside = a > 0.5
    d = ndimage.distance_transform_edt(inside) - ndimage.distance_transform_edt(~inside)
    d = d / SS                                   # atlas px, positive inside
    d = d.reshape(h // SS, SS, w // SS, SS).mean(axis=(1, 3))
    img = np.clip(0.5 + d / (2 * SPREAD), 0, 1)
    return (img * 255 + 0.5).astype(np.uint8), (box[0] - pad) / SS, (box[1] - pad) / SS, adv


class OutlinePen(BasePen):
    """Records a glyph as M/L/Q/C/Z commands in font units."""
    def __init__(self, glyphset):
        super().__init__(glyphset); self.cmds = []
    def _moveTo(self, p): self.cmds.append(["M", *p])
    def _lineTo(self, p): self.cmds.append(["L", *p])
    def _qCurveToOne(self, c, p): self.cmds.append(["Q", *c, *p])
    def _curveToOne(self, c1, c2, p): self.cmds.append(["C", *c1, *c2, *p])
    def _closePath(self): self.cmds.append(["Z"])
    def _endPath(self): self.cmds.append(["Z"])


def main():
    atlas = np.zeros((ATLAS, ATLAS), dtype=np.uint8)
    x = y = row = 0
    meta = {"atlas": ATLAS, "spread": SPREAD, "faces": {}}
    for name, file, em, chars in FACES:
        path = os.path.join(HERE, file)
        font = ImageFont.truetype(path, em * SS)
        asc, desc = font.getmetrics()
        face = {"em": em, "ascent": asc / SS / em, "descent": desc / SS / em, "glyphs": {}}
        for ch in chars:
            img, ox, oy, adv = sdf_glyph(font, ch, em)
            if img is None:
                face["glyphs"][ch] = [0, 0, 0, 0, 0, 0, round(adv / em, 4)]
                continue
            h, w = img.shape
            if x + w + 1 > ATLAS: x, y, row = 0, y + row + 1, 0
            if y + h > ATLAS: raise SystemExit("atlas is full")
            atlas[y:y + h, x:x + w] = img
            # [atlas x, y, w, h, x offset, y offset below the ascender line, advance]; offsets and advance in em
            face["glyphs"][ch] = [x, y, w, h, round(ox / em, 4), round(oy / em, 4), round(adv / em, 4)]
            x += w + 1; row = max(row, h)
        meta["faces"][name] = face
        x, y, row = 0, y + row + 1, 0

    tt = TTFont(os.path.join(HERE, FACES[0][1]))
    gs, cmap, upm = tt.getGlyphSet(), tt.getBestCmap(), tt["head"].unitsPerEm
    outlines = {}
    for ch in OUTLINE_CHARS:
        g = cmap.get(ord(ch))
        if not g: continue
        pen = OutlinePen(gs); gs[g].draw(pen)
        cmds = [[c[0], *[round(v / upm, 4) for v in c[1:]]] for c in pen.cmds]
        outlines[ch] = {"a": round(gs[g].width / upm, 4), "p": cmds}
    meta["outlines"] = {"cw": "glyf" in tt, "glyphs": outlines}

    os.makedirs(OUT, exist_ok=True)
    used = y if y else ATLAS
    Image.fromarray(atlas).save(os.path.join(OUT, "font.png"), optimize=True)
    with open(os.path.join(OUT, "font.json"), "w") as f:
        json.dump(meta, f, separators=(",", ":"), ensure_ascii=False)
    print(f"atlas rows used: {used}/{ATLAS}; faces: {', '.join(meta['faces'])}; outlines: {len(outlines)}")


if __name__ == "__main__":
    main()
