"""Remove the semi-transparent four-point sparkle stamped in the bottom-right corner.

The mark is a white star blended over the image: out = a*M*255 + (1 - a*M)*orig,
where M is the star's shape (0..1) and a its strength. For each image we find the
star's position and size by template matching, estimate the background under it,
fit a, then invert the blend. A thin edge ring is inpainted to clean JPEG ringing.

usage: remove_sparkle.py [--at-predicted] STAR_MASK.npy OUT_DIR IMAGE [IMAGE ...]
Writes a report line per image; images with no confident match are left alone.
"""
import os
import sys

import cv2
import numpy as np

args = sys.argv[1:]
# --at-predicted: skip detection and fill the predicted spot (for faint white-on-white stamps).
AT_PREDICTED = '--at-predicted' in args
args = [a for a in args if a != '--at-predicted']
mask_src = np.load(args[0])
out_dir = args[1]
paths = args[2:]

# Clean binary shape from the measured map, softened to anti-aliased coverage.
shape = (mask_src > 0.18).astype(np.float32)
shape = cv2.morphologyEx(shape, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
ys, xs = np.where(shape > 0)
shape = shape[ys.min(): ys.max() + 1, xs.min(): xs.max() + 1]
BIG = cv2.resize(shape, (400, 400), interpolation=cv2.INTER_CUBIC)
BIG = cv2.GaussianBlur(BIG, (0, 0), 3)
BIG = np.clip((BIG - 0.5) * 1.6 + 0.5, 0, 1)


def star(size):
    return cv2.resize(BIG, (size, size), interpolation=cv2.INTER_AREA)


def process(path):
    img = cv2.imread(path, cv2.IMREAD_UNCHANGED)
    has_alpha = img.ndim == 3 and img.shape[2] == 4
    bgr = img[:, :, :3].astype(np.float32)
    h, w = bgr.shape[:2]
    # The stamp scales with the short side: 6.25% wide, inset 4.17% from right and bottom.
    short = min(w, h)
    s0, m0 = short * 0.0625, short * 0.0417
    reg = int(short * 0.25)
    rx, ry = w - reg, h - reg
    lum = bgr[ry:, rx:].mean(2)
    # Remove slow shading so the match keys on the star's shape, not on gradients.
    hp = lum - cv2.GaussianBlur(lum, (0, 0), max(4.0, s0))

    def search(sizes, window=None):
        best = (-1, None, None)
        for size in sizes:
            t = star(size)
            area = hp
            ox = oy = 0
            if window:
                (wx0, wy0, wx1, wy1) = window
                ox, oy = max(0, wx0), max(0, wy0)
                area = hp[oy: min(hp.shape[0], wy1 + size), ox: min(hp.shape[1], wx1 + size)]
            if area.shape[0] < size or area.shape[1] < size:
                continue
            r = cv2.matchTemplate(area, t, cv2.TM_CCOEFF_NORMED)
            _, mx, _, loc = cv2.minMaxLoc(r)
            if mx > best[0]:
                best = (mx, size, (loc[0] + ox, loc[1] + oy))
        return best

    # 1) Where an untouched stamp sits, allowing small offsets and size changes.
    px, py = int(w - m0 - s0) - rx, int(h - m0 - s0) - ry
    d = max(4, int(s0 * 0.12))
    local = search(range(int(s0 * 0.9), int(s0 * 1.1) + 1), (px - d, py - d, px + d, py + d))
    # 2) Anywhere in the corner (for images that were cropped or rescaled).
    wide = search(range(max(16, int(s0 * 0.6)), int(s0 * 1.3) + 1))
    def fit(cand):
        score, size, loc = cand
        if size is None:
            return None
        x0, y0 = rx + loc[0], ry + loc[1]
        pad = max(8, size // 4)
        X0, Y0 = max(0, x0 - pad), max(0, y0 - pad)
        X1, Y1 = min(w, x0 + size + pad), min(h, y0 + size + pad)
        patch = bgr[Y0:Y1, X0:X1].copy()
        M = np.zeros(patch.shape[:2], np.float32)
        M[y0 - Y0: y0 - Y0 + size, x0 - X0: x0 - X0 + size] = star(size)
        # Background estimate: inpaint the whole star area.
        hole = cv2.dilate((M > 0.02).astype(np.uint8), np.ones((5, 5), np.uint8)) * 255
        bg = cv2.inpaint(patch.astype(np.uint8), hole, 5, cv2.INPAINT_TELEA).astype(np.float32)
        # Strength of the mark, fitted on the star's solid core.
        core = M > 0.8
        num = ((patch - bg) * (255 - bg))[core].sum()
        den = ((255 - bg) ** 2)[core].sum()
        a = float(np.clip(num / max(den, 1e-6), 0, 0.9))
        return dict(score=score, s=size, a=a, box=(X0, Y0, X1, Y1), patch=patch, M=M, bg=bg)

    # Real stamps blend at about 0.3-0.65; keep the best-matching candidate in that range.
    def residual(f):
        # How star-shaped is what remains after removing the estimated background?
        res = (f['patch'] - f['bg']).mean(2)
        return float(np.corrcoef(res.ravel(), f['M'].ravel())[0, 1])

    # The predicted spot is right for every untouched image: refine it by residual fit,
    # which ignores strong background edges (grass, paving) that confuse plain matching.
    fl = None
    step = 2 if s0 > 40 else 1
    for size in range(int(s0 * 0.88), int(s0 * 1.12) + 1, step):
        for dy in range(-d, d + 1, step):
            for dx in range(-d, d + 1, step):
                c = fit((0, size, (px + dx, py + dy)))
                if c is None or not 0.25 <= c['a'] <= 0.75:
                    continue
                c['score'] = residual(c)
                if fl is None or c['score'] > fl['score']:
                    fl = c
    fw = fit(wide)
    if fw:
        fw['score'] = residual(fw)
    ok = lambda f: f is not None and f['score'] >= 0.6 and 0.25 <= f['a'] <= 0.75
    # White-on-white stamps can't be measured; on a flat background, fill the
    # predicted spot (only safe because we run on images known to carry the mark).
    fp = fit((0, int(round(s0)), (px, py)))
    gp = fp['patch'].mean(2)
    flat = float((gp - cv2.GaussianBlur(gp, (0, 0), 3))[fp['M'] < 0.02].std()) < 8.0
    fp['a'], fp['score'] = 0.48, 0.0
    strong = ok(fw) and fw['score'] >= 0.7
    f = fl if ok(fl) else fw if strong else fp if flat else fw if ok(fw) else None
    if AT_PREDICTED:
        f = fp
    if not f:
        return f'skip  local {local[0]:.2f}  wide {wide[0]:.2f}  {path}'
    score, s, a = f['score'], f['s'], f['a']
    X0, Y0, X1, Y1 = f['box']
    patch, M, bg = f['patch'], f['M'], f['bg']

    # The stamp is applied at a fixed strength (~0.48); low fits come from busy
    # backgrounds and leave a ghost, so don't go below it.
    a = max(a, 0.48)
    aM = (a * M)[:, :, None]
    restored = (patch - aM * 255) / np.clip(1 - aM, 0.1, 1)
    restored = np.clip(restored, 0, 255)
    # Never darken far below the surroundings (guards against a slightly misplaced fit).
    restored = np.where(restored < bg - 25, bg, restored)

    # Inpaint the soft edge ring, where JPEG ringing leaves a faint outline.
    ring = ((M > 0.03) & (M < 0.97)).astype(np.uint8)
    k = 3 if s < 60 else 5
    ring = cv2.dilate(ring, np.ones((k, k), np.uint8)) * 255
    restored = cv2.inpaint(restored.astype(np.uint8), ring, 3, cv2.INPAINT_TELEA)

    # If a star-shaped trace survives (busy or flat backgrounds), fall back to a plain
    # fill from the surroundings, which is invisible on paper, plaster and paving.
    # Background busyness around the star (fine detail only).
    g = patch.mean(2)
    detail = g - cv2.GaussianBlur(g, (0, 0), 3)
    texture = float(detail[M < 0.02].std())
    method = 'unblend'
    if texture < 8.0 or AT_PREDICTED:
        # Fill a little wider than the star so faint edge outlines go too.
        kk = max(7, s // 5)
        hole = cv2.dilate((M > 0.02).astype(np.uint8), np.ones((kk, kk), np.uint8)) * 255
        restored = cv2.inpaint(patch.astype(np.uint8), hole, 5, cv2.INPAINT_TELEA)
        method = 'fill'
    trace = texture

    out = img.copy()
    out[Y0:Y1, X0:X1, :3] = restored
    dst = os.path.join(out_dir, path.replace('/', '__'))
    if dst.lower().endswith(('.jpg', '.jpeg')):
        cv2.imwrite(dst, out, [cv2.IMWRITE_JPEG_QUALITY, 95])
    else:
        cv2.imwrite(dst, out)
    return f'fixed {score:.2f}  size {s:3d}  a {a:.2f}  {method:7s} texture {trace:4.1f}  {path}'


os.makedirs(out_dir, exist_ok=True)
for p in paths:
    print(process(p))
