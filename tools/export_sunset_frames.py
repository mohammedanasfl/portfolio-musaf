"""Build the "after dusk" hero film from the cleaned, stabilised clips (tools/clean_sunset_clips.py).

Desktop (16:9): clip 1 was made golden -> morning, so it plays reversed (morning -> golden); clip 2
was made morning -> blue hour, so it is joined where it passes closest to golden light (JOIN_2),
with a crossfade; then clip 3 (blue hour -> night). Phones (9:16): clips 1, 2, 3 in order, with
Veo's own dissolve cut out of clip 2 (CUT_2_TALL) and replaced by a crossfade of aligned frames.

1. Crop every frame of a shape to the area that holds real picture in all of them (stabilising
   leaves empty edges where the camera drifted; phone clip 2 also pushes in ~8%), back to full size.
2. Measure how much the picture changes per frame and pick N frames at even steps of change; each
   frame's place on that even timeline goes to hero-film.json, and the page maps scroll through it.
3. Clean each keyframe by averaging it with its stabilised neighbours (only the light moves, so
   this removes Veo's compression noise without blurring the house), then sharpen.
4. Write WebP tiers: x 2560x1440 (large and retina screens; Lanczos upscale of the cleaned frame),
   h 1920x1080, d 1280x720, p 1080x1920 (phones and tablets held upright), plus
   src/data/hero-film.json with the timing, where each still sits (keys, for the clock) and the
   house's box in the frame (subject, so phones can frame it around the title strip).

Run with a Python that has opencv-python and numpy: python -I tools/export_sunset_frames.py
Only one shape: SHAPE=9x16 python -I tools/export_sunset_frames.py (the other keeps its frames).
"""
import cv2, numpy as np, os, glob, json

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # the repo
C = f'{ROOT}/flow-kit/clean-sunset'
P = f'{ROOT}/public/hero'
N = 48        # keyframes per shape: the camera is locked, so the page's blend between neighbours
              # reads as continuous light; fewer frames keep the whole film decoded, so scrolling never waits
DENOISE = 2   # average each keyframe with this many stabilised neighbours either side (Veo's noise)
FADE = 10     # crossfade at a join, in source frames
JOIN_2 = 28   # desktop clip 2 frame closest to golden hour (measured: Lab distance 8.0 vs 12.4)
FLOOR = 0.35  # share of the timeline every frame keeps
# Phone clip 2: frames 36-45 are Veo dissolving between two differently framed houses, a double
# image no stabiliser can line up (edge correlation with both ends falls to 0.56). Keep 1-35 and
# 47-, and let join() crossfade the two aligned stretches instead.
CUT_2_TALL = (36, 47)
# The house in each exported frame, as fractions (x0, y0, x1, y1), measured on the golden frame
# after the common crop. Phones fit this box into the space above the title strip.
SUBJECT = {'16x9': (0.30, 0.06, 0.84, 0.93), '9x16': (0.25, 0.33, 0.905, 0.655)}


def frames(shape, clip):
    return sorted(glob.glob(f'{C}/{shape}/{clip}/*.png'))


def warps(shape, clip):
    return list(np.load(f'{C}/{shape}/{clip}/warps.npy'))


def join(parts):
    """parts: lists of (path, warp). Crossfade FADE frames at each join."""
    seq, joins = list(parts[0]), []
    for p in parts[1:]:
        tail, seq = seq[-FADE:], seq[:-FADE]
        joins.append(len(seq) + FADE // 2)
        seq += [('mix', tail[i], p[i], (i + 1) / (FADE + 1)) for i in range(FADE)]
        seq += p[FADE:]
    return seq, joins


def build(shape):
    z = lambda c, sl=slice(None): list(zip(frames(shape, c), warps(shape, c)))[sl]
    if shape == '16x9':
        parts = [z(1)[::-1], z(2, slice(JOIN_2 - FADE // 2, None)), z(3)]
        stills = [0, 1]
    else:
        a, b = CUT_2_TALL
        parts = [z(1), z(2, slice(1, a)), z(2, slice(b, None)), z(3, slice(1, None))]
        stills = [0, 2]  # join 1 is the splice inside clip 2, not a still
    seq, joins = join(parts)
    return seq, [joins[i] for i in stills]


def leaves(x):
    return [x] if not (isinstance(x, tuple) and x[0] == 'mix') else leaves(x[1]) + leaves(x[2])


def load(x):
    if isinstance(x, tuple) and x[0] == 'mix':
        _, a, b, t = x
        return cv2.addWeighted(load(a), 1 - t, load(b), t, 0)
    return cv2.imread(x[0])


def common_crop(seq, w, h):
    """Largest centred box of the frame's aspect that every warped frame fully covers."""
    ok = np.ones((h // 4, w // 4), np.uint8)
    S_ = np.diag([0.25, 0.25, 1]).astype(np.float32)
    seen = set()
    for x in seq:
        for p, W in leaves(x):
            if p in seen:
                continue
            seen.add(p)
            Ws = S_ @ W @ np.linalg.inv(S_)
            ok &= cv2.warpPerspective(np.ones_like(ok), Ws.astype(np.float32), ok.shape[::-1], flags=cv2.WARP_INVERSE_MAP | cv2.INTER_NEAREST)
    ok = cv2.erode(ok, np.ones((3, 3), np.uint8))
    hh, ww = ok.shape
    for m in range(0, hh // 3):
        mx = int(np.ceil(m * ww / hh))
        if ok[m:hh - m, mx:ww - mx].min() == 1:
            break
    my, mx = (m + 1) * 4, int(np.ceil((m + 1) * 4 * w / h))
    return mx, my


def sharpen(im, amount):
    soft = cv2.GaussianBlur(im, (0, 0), 1.1)
    return cv2.addWeighted(im, 1 + amount, soft, -amount, 0)


ONLY = os.environ.get('SHAPE')
SHAPES = [ONLY] if ONLY else ['16x9', '9x16']
DIRS = {'16x9': ('x', 'h', 'd'), '9x16': ('p',)}
for shape in SHAPES:
    for d in DIRS[shape]:
        os.makedirs(f'{P}/{d}', exist_ok=True)
        for f in glob.glob(f'{P}/{d}/*.webp'):
            os.remove(f)

JSON = f'{ROOT}/src/data/hero-film.json'
old = json.load(open(JSON)) if ONLY and os.path.exists(JSON) else {}
film = {'16x9': old.get('wide'), '9x16': old.get('tall')}
for shape in SHAPES:
    seq, joins = build(shape)
    h0, w0 = cv2.imread(frames(shape, 1)[0]).shape[:2]
    mx, my = common_crop(seq, w0, h0)
    crop = lambda im: cv2.resize(im[my:h0 - my, mx:w0 - mx], (w0, h0), interpolation=cv2.INTER_CUBIC)

    small = [cv2.cvtColor(cv2.resize(load(x), (w0 // 8, h0 // 8), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2Lab).astype(np.float32) for x in seq]
    diff = np.array([0.0] + [float(np.abs(b - a).mean()) for a, b in zip(small, small[1:])])
    w = FLOOR + (1 - FLOOR) * diff / diff[1:].mean()
    w[0] = 0
    Cm = np.cumsum(w)
    pick = sorted(set(int(np.argmin(np.abs(Cm - t))) for t in np.linspace(0, Cm[-1], N)) | {0, len(seq) - 1})
    timing = [round(float(Cm[j] / Cm[-1]), 5) for j in pick]

    # Where each still (morning, golden, blue hour, night) sits on the even timeline: the clock on
    # the page runs between these.
    keys = [round(float(Cm[j] / Cm[-1]), 4) for j in [0] + joins + [len(seq) - 1]]
    film[shape] = {'frames': len(pick), 'keys': keys, 'subject': list(SUBJECT[shape]), 'timing': timing}

    for k, j in enumerate(pick):
        nb = range(max(0, j - DENOISE), min(len(seq), j + DENOISE + 1))
        im = crop(np.mean([load(seq[i]).astype(np.float32) for i in nb], 0).round().astype(np.uint8))
        if shape == '16x9':
            cv2.imwrite(f'{P}/x/{k:03d}.webp', sharpen(cv2.resize(im, (2560, 1440), interpolation=cv2.INTER_LANCZOS4), 0.55), [cv2.IMWRITE_WEBP_QUALITY, 80])
            cv2.imwrite(f'{P}/h/{k:03d}.webp', sharpen(im, 0.4), [cv2.IMWRITE_WEBP_QUALITY, 82])
            cv2.imwrite(f'{P}/d/{k:03d}.webp', sharpen(cv2.resize(im, (1280, 720), interpolation=cv2.INTER_AREA), 0.25), [cv2.IMWRITE_WEBP_QUALITY, 78])
        else:
            cv2.imwrite(f'{P}/p/{k:03d}.webp', sharpen(im, 0.4), [cv2.IMWRITE_WEBP_QUALITY, 78])
    steps = np.diff([Cm[j] for j in pick])
    print(shape, 'source', len(seq), 'exported', len(pick), 'crop', (mx, my), 'keys', keys,
          'step median %.2f max %.2f' % (np.median(steps), steps.max()), flush=True)

json.dump({'wide': film['16x9'], 'tall': film['9x16']}, open(JSON, 'w'), separators=(',', ':'))
