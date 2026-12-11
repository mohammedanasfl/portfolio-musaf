"""Clean and stabilise the sunset clips from Flow.

For each clip in flow-kit/clips-sunset/{16x9,9x16}/{1,2,3}.mp4:
1. Remove Flow's sparkle mark. It is a fixed white star blended over the picture:
   out = A*255 + (1-A)*bg. Its place and size are found on the clip's average high-pass image
   (the scene changes under it, the star does not); then, per pixel, a weighted linear fit of
   out against an inpainted background over all frames gives the blend, which is inverted.
2. Stabilise. Veo's "locked" camera still drifts up to ~30 px. Each frame is fitted straight to its
   clip's first frame (ECC on edge maps, which ignores the light changing; started from the previous
   frame's fit). Chaining frame-to-frame fits instead builds up error (~100 px over a clip). Each
   clip's first frame is then fitted (affine: a homography fitted on the house alone bends the long
   driveway), on the house only, to the golden-hour frame of that shape, so
   all three clips land on one house. (The clips were made from the original, unaligned stills.)
3. Write PNG frames to flow-kit/clean-sunset/<shape>/<clip>/NNN.png, plus the warps' worst offset.

Run with a Python that has opencv-python and numpy: python -I tools/clean_sunset_clips.py
"""
import cv2, numpy as np, os, sys, json

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # the repo
K = f'{ROOT}/flow-kit'
STAR = f'{ROOT}/flow-kit/star_alpha.npy'  # Flow's sparkle mark, measured once (gitignored)

# The star's shape, as tools/remove_sparkle.py builds it.
shape = (np.load(STAR) > 0.18).astype(np.float32)
shape = cv2.morphologyEx(shape, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
ys, xs = np.where(shape > 0)
shape = shape[ys.min(): ys.max() + 1, xs.min(): xs.max() + 1]
BIG = np.clip((cv2.GaussianBlur(cv2.resize(shape, (400, 400), interpolation=cv2.INTER_CUBIC), (0, 0), 3) - 0.5) * 1.6 + 0.5, 0, 1)
star = lambda s: cv2.resize(BIG, (s, s), interpolation=cv2.INTER_AREA)

# Each clip's start and end stills (the clips were made from these, unaligned originals). They have
# no mark, so they supply the picture under it.
STILLS = {
    '16x9': {'A': 'A-morning-16x9-preview.png', 'B': 'B-golden-16x9.jpg', 'C': 'C-bluehour-16x9-preview.png', 'D': 'D-night-16x9-preview.png'},
    '9x16': {k: f'{v}-9x16-original.png' for k, v in (('A', 'A-morning'), ('B', 'B-golden'), ('C', 'C-bluehour'), ('D', 'D-night'))},
}
ENDS = {'16x9': {1: 'BA', 2: 'AC', 3: 'CD'}, '9x16': {1: 'AB', 2: 'BC', 3: 'CD'}}


def fill_star(fr, rel, start, end, at, size):
    """Replace the mark with the same spot from the clean stills, moved with the camera drift
    (rel[i]: frame-0 coords -> frame-i coords), mixed start->end over the clip, and matched to each
    frame's light by a per-channel gain and offset fitted on a ring around the mark."""
    h, w = fr[0].shape[:2]
    cx, cy = at
    R = size // 2 + 26
    x0, y0, x1, y1 = cx - R, cy - R, cx + R, cy + R
    hole = np.zeros((2 * R, 2 * R), np.float32)
    hole[R - size // 2 - 6:R + size // 2 + 6, R - size // 2 - 6:R + size // 2 + 6] = 1
    M = np.zeros_like(hole)
    M[R - size // 2:R - size // 2 + size, R - size // 2:R - size // 2 + size] = star(size)
    hole = cv2.dilate((M > 0.01).astype(np.uint8), np.ones((15, 15), np.uint8)).astype(np.float32)
    ring = cv2.dilate(hole, np.ones((25, 25), np.uint8)) - hole
    alpha = cv2.GaussianBlur(hole, (0, 0), 3)[:, :, None]
    rel_end = rel[-1]
    for i, f in enumerate(fr):
        t = i / (len(fr) - 1)
        a = cv2.warpPerspective(start, rel[i], (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        b = cv2.warpPerspective(end, (rel[i] @ np.linalg.inv(rel_end)).astype(np.float32), (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        ref = ((1 - t) * a[y0:y1, x0:x1].astype(np.float32) + t * b[y0:y1, x0:x1].astype(np.float32))
        P = f[y0:y1, x0:x1].astype(np.float32)
        out = ref.copy()
        rm = ring > 0
        for ch in range(3):
            X, Y = ref[:, :, ch][rm], P[:, :, ch][rm]
            g = np.clip(np.cov(X, Y)[0, 1] / max(X.var(), 1e-3), 0.3, 3.0)
            out[:, :, ch] = g * (ref[:, :, ch] - X.mean()) + Y.mean()
        f[y0:y1, x0:x1] = np.clip(alpha * out + (1 - alpha) * P, 0, 255).astype(np.uint8)


# The golden-hour frame every clip of a shape is fitted to: (clip, frame).
GOLDEN = {'16x9': (1, 0), '9x16': (2, 0)}  # desktop clip 1 was made golden -> morning
# The house, as a share of the frame (x0, y0, x1, y1), for the anchor fit.
HOUSE = {'16x9': (0.30, 0.04, 0.83, 0.92), '9x16': (0.25, 0.34, 0.86, 0.67)}


def read(p):
    cap = cv2.VideoCapture(p)
    fr = []
    while True:
        ok, f = cap.read()
        if not ok:
            break
        fr.append(f)
    return fr


def find_star(fr):
    """Where the mark sits (it is fixed on screen): centre and size."""
    h, w = fr[0].shape[:2]
    R = 360
    x0, y0 = w - R, h - R
    hp = np.mean([(lambda g: g - cv2.GaussianBlur(g, (0, 0), 8))(f[y0:, x0:].astype(np.float32).mean(2)) for f in fr], 0)
    best = (-1, 0, (0, 0))
    for s in range(48, 96, 2):
        r = cv2.matchTemplate(hp.astype(np.float32), star(s), cv2.TM_CCOEFF_NORMED)
        _, mx, _, loc = cv2.minMaxLoc(r)
        if mx > best[0]:
            best = (mx, s, loc)
    score, s, (lx, ly) = best
    return round(float(score), 2), s, (int(x0 + lx + s // 2), int(y0 + ly + s // 2))


SC = 0.5  # fit at half size


def edges(x):
    g = cv2.createCLAHE(4, (8, 8)).apply(cv2.cvtColor(x, cv2.COLOR_BGR2GRAY)).astype(np.float32)
    g = cv2.GaussianBlur(g, (0, 0), 1.5)
    e = cv2.magnitude(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1))
    e = cv2.GaussianBlur(e, (0, 0), 2)
    return e / (e.max() + 1e-6)


def ecc(tmpl, inp, mask, mode, init):
    """Warp (template coords -> input coords) at full size, fitted at SC."""
    S_ = np.diag([SC, SC, 1]).astype(np.float32)
    Si = np.linalg.inv(S_)
    W3 = S_ @ init @ Si
    Ws = W3 if mode == cv2.MOTION_HOMOGRAPHY else W3[:2]
    _, Ws = cv2.findTransformECC(tmpl, inp, Ws.astype(np.float32), mode,
                                 (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-6), mask, 5)
    W3 = Ws if mode == cv2.MOTION_HOMOGRAPHY else np.vstack([Ws, [0, 0, 1]])
    return (Si @ W3 @ S_).astype(np.float32)


report = {}
corners = lambda w, h: np.float32([[0, 0], [w, 0], [0, h], [w, h]]).reshape(-1, 1, 2)
for shp in ('16x9', '9x16'):
    clips = {}
    for c in (1, 2, 3):
        fr = read(f'{K}/clips-sunset/{shp}/{c}.mp4')
        report[f'{shp}/{c}'] = dict(zip(('star_score', 'star_size', 'star_at'), find_star(fr)))
        clips[c] = fr
    h, w = clips[1][0].shape[:2]
    small = lambda x: cv2.resize(x, (int(w * SC), int(h * SC)), interpolation=cv2.INTER_AREA)
    # Mask for the in-clip fit: skip the sky's top (drifting clouds) and the mark's corner.
    mask = np.zeros((int(h * SC), int(w * SC)), np.uint8)
    mask[int(h * SC * (0.06 if shp == '16x9' else 0.33)):, :] = 1
    mask[-120:, -120:] = 0
    x0, y0, x1, y1 = HOUSE[shp]
    hmask = np.zeros_like(mask)
    hmask[int(h * SC * y0):int(h * SC * y1), int(w * SC * x0):int(w * SC * x1)] = 1
    gc, gi = GOLDEN[shp]
    Eg = edges(small(clips[gc][gi]))
    for c, fr in clips.items():
        E = [edges(small(f)) for f in fr]
        A = np.eye(3, dtype=np.float32) if c == gc else ecc(Eg, E[0], hmask, cv2.MOTION_AFFINE, np.eye(3, dtype=np.float32))
        W = np.eye(3, dtype=np.float32)
        rel = [W]
        for i in range(1, len(fr)):
            W = ecc(E[0], E[i], mask, cv2.MOTION_AFFINE, W)
            rel.append(W)
        warps = [(Wr @ A).astype(np.float32) for Wr in rel]
        st = report[f'{shp}/{c}']
        s0, s1 = (cv2.resize(cv2.imread(f'{K}/sunset/{STILLS[shp][k]}'), (w, h), interpolation=cv2.INTER_AREA) for k in ENDS[shp][c])
        fill_star(fr, rel, s0, s1, st['star_at'], st['star_size'])
        out = f'{K}/clean-sunset/{shp}/{c}'
        os.makedirs(out, exist_ok=True)
        worst = 0.0
        for i, (f, Wm) in enumerate(zip(fr, warps)):
            a = cv2.warpPerspective(f, Wm, (w, h), flags=cv2.WARP_INVERSE_MAP | cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)
            cv2.imwrite(f'{out}/{i:03d}.png', a)
            worst = max(worst, float(np.abs(cv2.perspectiveTransform(corners(w, h), Wm) - corners(w, h)).max()))
        np.save(f'{out}/warps.npy', np.array(warps))
        report[f'{shp}/{c}']['max_offset_px'] = round(worst, 1)
        print(shp, c, report[f'{shp}/{c}'], flush=True)
json.dump(report, open(f'{K}/clean-sunset/report.json', 'w'), indent=1)
