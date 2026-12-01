"""Bundle the TOLD card app into ONE offline HTML file (no server, no network needed).

Inlines styles.css, data/workbook.js, engine.js and app.js into index.html.
  python tools/build_single.py            -> dist/C130-TOLD.html
"""
import base64
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()


def safe_script(js):
    # a literal "</script" inside inline JS would end the tag early
    return js.replace("</script", "<\\/script").replace("<!--", "<\\!--")


def main():
    html = read("index.html")
    html = html.replace('<link rel="stylesheet" href="styles.css">', "<style>\n" + read("styles.css") + "\n</style>")

    def inline(m):
        return "<script>\n" + safe_script(read(m.group(1))) + "\n</script>"

    html = re.sub(r'<script src="([^"]+)"></script>', inline, html)

    def inline_img(m):
        with open(os.path.join(ROOT, m.group(2)), "rb") as f:
            return m.group(1) + 'src="data:image/png;base64,' + base64.b64encode(f.read()).decode() + '"'

    html = re.sub(r'(<img\b[^>]*?\s)src="([^"]+\.png)"', inline_img, html)
    assert not re.search(r'<(?:script|img)\b[^>]*\ssrc="(?!data:)', html) and 'href="styles.css"' not in html, "something was not inlined"
    os.makedirs(os.path.join(ROOT, "dist"), exist_ok=True)
    out = os.path.join(ROOT, "dist", "C130-TOLD.html")
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write(html)
    print(f"{out}  {os.path.getsize(out) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
