"""Build the app icons and the header emblems from the originals in img/src/.

  img/src/unit21.png    21st Air Unit shield  -> app icon + top-left emblem
  img/src/airforce.png  Air Force emblem      -> top-right emblem

Writes pages/icon-180.png, icon-192.png, icon-512.png, icon-maskable-512.png
and img/emblem-left.png, img/emblem-right.png. Requires Pillow.
  python tools/make_icons.py
"""
import os

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BG_TOP, BG_BOT = (28, 40, 54), (12, 17, 23)  # same dark blue as the app theme


def background(n):
    im = Image.new("RGBA", (n, n))
    for y in range(n):
        t = y / (n - 1)
        c = tuple(round(a + (b - a) * t) for a, b in zip(BG_TOP, BG_BOT)) + (255,)
        for x in range(n):
            im.putpixel((x, y), c)
    return im


def fit(src, box_w, box_h):
    """Scale src (trimmed to its visible pixels) to fit inside box_w x box_h."""
    src = src.crop(src.getchannel("A").getbbox())
    s = min(box_w / src.width, box_h / src.height)
    return src.resize((max(1, round(src.width * s)), max(1, round(src.height * s))), Image.LANCZOS)


def icon(src, n, frac):
    """Square icon: emblem centred, its height = frac of the tile."""
    im = background(n)
    e = fit(src, n * frac, n * frac)
    im.alpha_composite(e, ((n - e.width) // 2, (n - e.height) // 2))
    return im.convert("RGB")  # iOS shows transparency as black: keep the tile opaque


def main():
    unit = Image.open(os.path.join(ROOT, "img", "src", "unit21.png")).convert("RGBA")
    force = Image.open(os.path.join(ROOT, "img", "src", "airforce.png")).convert("RGBA")
    pages = os.path.join(ROOT, "pages")
    for n in (180, 192, 512):
        icon(unit, n, 0.86).save(os.path.join(pages, f"icon-{n}.png"), optimize=True)
    # maskable: Android may crop to a circle of 80 % diameter, so keep the shield well inside
    icon(unit, 512, 0.62).save(os.path.join(pages, "icon-maskable-512.png"), optimize=True)
    # header emblems: 2x of the 44 px display height, transparent background
    for name, src in (("emblem-left.png", unit), ("emblem-right.png", force)):
        fit(src, 200, 96).save(os.path.join(ROOT, "img", name), optimize=True)
    print("icons -> pages/, emblems -> img/")


if __name__ == "__main__":
    main()
