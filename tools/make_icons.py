"""Draw the app icons (pages/icon-180.png, -192, -512): a four-engine high-wing
transport seen from above over the word TOLD. Requires Pillow.
  python tools/make_icons.py
"""
import os

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 1024  # draw large, then downsample
BG_TOP, BG_BOT = (28, 40, 54), (12, 17, 23)
PLANE = (226, 232, 238)
ACCENT = (122, 178, 230)


def font(size):
    for name in ("arialbd.ttf", "seguisb.ttf", "DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def draw():
    im = Image.new("RGB", (S, S))
    d = ImageDraw.Draw(im)
    for y in range(S):  # vertical gradient
        t = y / (S - 1)
        d.line([(0, y), (S, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(BG_TOP, BG_BOT)))
    cx, top = S // 2, 150
    # fuselage
    d.rounded_rectangle([cx - 38, top, cx + 38, top + 560], radius=38, fill=PLANE)
    # straight high wing, slight taper
    wy = top + 170
    d.polygon([(cx - 400, wy + 10), (cx + 400, wy + 10), (cx + 400, wy + 62), (cx - 400, wy + 62)], fill=PLANE)
    d.polygon([(cx - 60, wy - 6), (cx + 60, wy - 6), (cx + 60, wy + 90), (cx - 60, wy + 90)], fill=PLANE)
    # four engine nacelles + propeller discs
    for x in (-290, -150, 150, 290):
        d.rounded_rectangle([cx + x - 20, wy - 52, cx + x + 20, wy + 92], radius=16, fill=PLANE)
        d.line([(cx + x - 62, wy - 60), (cx + x + 62, wy - 60)], fill=ACCENT, width=10)
    # tailplane and fin
    ty = top + 480
    d.polygon([(cx - 165, ty + 20), (cx + 165, ty + 20), (cx + 150, ty + 70), (cx - 150, ty + 70)], fill=PLANE)
    d.rounded_rectangle([cx - 14, ty - 40, cx + 14, ty + 100], radius=12, fill=ACCENT)
    # runway line + label
    d.line([(160, 790), (S - 160, 790)], fill=ACCENT, width=8)
    f = font(150)
    w = d.textlength("TOLD", font=f)
    d.text(((S - w) / 2, 810), "TOLD", font=f, fill=PLANE)
    return im


def main():
    big = draw()
    out = os.path.join(ROOT, "pages")
    for n in (180, 192, 512):
        big.resize((n, n), Image.LANCZOS).save(os.path.join(out, f"icon-{n}.png"), optimize=True)
    print("icons written to", out)


if __name__ == "__main__":
    main()
