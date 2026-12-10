"""Shrink the portfolio PDF: re-encode each image once as JPEG, sized to how large it is shown.

usage: compress_pdf.py SRC OUT [--blur-pages 24,25,26]
Images on --blur-pages (other than the page background) are blurred like the site's drawings.
"""
import io
import sys

import pymupdf as fitz
from PIL import Image, ImageFilter

PX_PER_PT = 1.3  # 1440pt-wide page -> ~1870px: sharp on laptop screens
QUALITY = 74

src, out = sys.argv[1], sys.argv[2]
blur_pages = set()
if '--blur-pages' in sys.argv:
    blur_pages = {int(x) for x in sys.argv[sys.argv.index('--blur-pages') + 1].split(',')}

doc = fitz.open(src)
done = set()
for pno, page in enumerate(doc, start=1):
    for info in page.get_images(full=True):
        xref, w, h = info[0], info[2], info[3]
        if xref in done:
            continue
        done.add(xref)
        if doc.xref_get_key(xref, 'SMask')[0] != 'null':
            continue  # transparent images: leave untouched (2 small ones)
        rects = page.get_image_rects(xref)
        shown_w = max((r.width for r in rects), default=page.rect.width)
        is_background = shown_w >= page.rect.width * 0.95
        blur = pno in blur_pages and not is_background

        pix = fitz.Pixmap(doc, xref)
        if pix.n - pix.alpha >= 4:  # CMYK -> RGB
            pix = fitz.Pixmap(fitz.csRGB, pix)
        img = Image.frombytes('RGB' if pix.n >= 3 else 'L', (pix.width, pix.height), pix.samples)
        if img.mode == 'L':
            img = img.convert('RGB')

        target_w = 900 if blur else min(w, round(shown_w * PX_PER_PT))
        if target_w < img.width:
            img = img.resize((target_w, round(img.height * target_w / img.width)), Image.LANCZOS)
        if blur:
            img = img.filter(ImageFilter.GaussianBlur(7))

        buf = io.BytesIO()
        img.save(buf, 'JPEG', quality=QUALITY, optimize=True, progressive=True)
        page.replace_image(xref, stream=buf.getvalue())

doc.save(out, garbage=4, deflate=True, clean=True)
print(out)
