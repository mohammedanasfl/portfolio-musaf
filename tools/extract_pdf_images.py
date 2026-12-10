"""Extract embedded images from the portfolio PDF at native resolution.

Usage: python extract_pdf_images.py <pdf> <out_dir>

Writes one file per placed image as p<page>-<index>.<ext>, plus index.tsv with
page, position on the page (in PDF points, page is 1440x809) and pixel size, so
the right image can be matched to what the page shows.
"""
import sys
from pathlib import Path

import pymupdf

pdf_path, out_dir = sys.argv[1], Path(sys.argv[2])
out_dir.mkdir(parents=True, exist_ok=True)

doc = pymupdf.open(pdf_path)
rows = ["file\tpage\tx0\ty0\tx1\ty1\twidth\theight"]
seen = {}
for page_no, page in enumerate(doc, start=1):
    for idx, info in enumerate(page.get_image_info(xrefs=True)):
        xref = info.get("xref")
        if not xref:
            continue
        x0, y0, x1, y1 = (round(v) for v in info["bbox"])
        if (x1 - x0) < 40 or (y1 - y0) < 40:
            continue  # icons and tiny decorations
        if xref in seen:
            name = seen[xref]
        else:
            pix = pymupdf.Pixmap(doc, xref)
            if pix.alpha or pix.n - pix.alpha > 3:
                pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
            name = f"p{page_no:02d}-{idx:02d}.png"
            pix.save(out_dir / name)
            seen[xref] = name
        rows.append(f"{name}\t{page_no}\t{x0}\t{y0}\t{x1}\t{y1}\t{info['width']}\t{info['height']}")

(out_dir / "index.tsv").write_text("\n".join(rows) + "\n")
print(f"{len(seen)} unique images from {doc.page_count} pages")
