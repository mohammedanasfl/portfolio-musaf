"""Build the hero film from the cleaned clips (made by tools/clean_flow_clips.py).

1. Join clips 3-5 with crossfades at the joins.
2. Measure how much the picture changes from frame to frame (optical flow plus pixel change).
3. Pick frames so each exported frame shows about the same amount of change: slow stretches are
   thinned out, fast ones keep every frame. Each frame's place on that even timeline is recorded,
   and the page maps scroll through it, so the picture moves at a steady rate with no rushes or stalls.
4. Write WebP frames (1920x1080, 1280x720, and a 1080x1080 centre square for tall screens) and
   src/data/hero-film.json (frame timing and chapter starts).

Run with the scratchpad venv: python -I tools/export_hero_frames.py
"""
import cv2, numpy as np, os, glob, json

S = '/private/tmp/claude-503/s/699528611433/scratchpad/film'  # cleaned frames: clean/<clip>/<frame>.png
ROOT = '/Users/anas/Documents/chat/musaf'
P = f'{ROOT}/public/hero'
CLIPS = [3, 4, 5]
SKIP = 3     # clip 3's first frames still show the hand from clip 2
FADE = 10    # crossfade at each join, in source frames
LIFT = 39    # clip 3 frame where the pencil lines start to lift off the page
N = 172      # frames to export
FLOOR = 0.5  # share of the timeline every frame keeps, so near-still stretches still take some scroll
REVERSE = True  # play it backwards: the finished house first, back to the drawing it came from

clips = {n: sorted(glob.glob(f'{S}/clean/{n}/*.png')) for n in CLIPS}
seq = list(clips[CLIPS[0]][SKIP:])
joins = []
for n in CLIPS[1:]:
    fr = clips[n]
    tail, seq = seq[-FADE:], seq[:-FADE]
    joins.append(len(seq) + FADE // 2)
    seq += [('mix', tail[i], fr[i], (i + 1) / (FADE + 1)) for i in range(FADE)]
    seq += fr[FADE:]


def load(x):
    if isinstance(x, str):
        return cv2.imread(x)
    _, a, b, t = x
    return cv2.addWeighted(load(a), 1 - t, load(b), t, 0)


# --- How much changes between consecutive frames ---
small = [cv2.cvtColor(cv2.resize(load(x), (320, 180), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY) for x in seq]
flow = [0.0]
diff = [0.0]
for a, b in zip(small, small[1:]):
    f = cv2.calcOpticalFlowFarneback(a, b, None, 0.5, 3, 15, 3, 5, 1.2, 0)
    flow.append(float(np.linalg.norm(f, axis=2).mean()))
    diff.append(float(np.abs(b.astype(np.float32) - a).mean()))
flow, diff = np.array(flow), np.array(diff)
change = 0.5 * flow / flow[1:].mean() + 0.5 * diff / diff[1:].mean()
w = FLOOR + (1 - FLOOR) * change
w[0] = 0
C = np.cumsum(w)

# --- Frames at even steps of change ---
targets = np.linspace(0, C[-1], N)
pick = sorted(set(int(np.argmin(np.abs(C - t))) for t in targets) | {0, len(seq) - 1})
timing = [round(float(C[j] / C[-1]), 5) for j in pick]
if REVERSE:
    # Mirror the even timeline, so the reversed film keeps the same steady pace.
    pick = pick[::-1]
    timing = [round(1 - t, 5) for t in timing[::-1]]

for d in ('h', 'd', 'm'):
    os.makedirs(f'{P}/{d}', exist_ok=True)
for f in glob.glob(f'{P}/*/*.webp'):
    os.remove(f)
def sharpen(im, amount):
    """Unsharp mask: the generated video is soft; this restores edge crispness without halos."""
    soft = cv2.GaussianBlur(im, (0, 0), 1.1)
    return cv2.addWeighted(im, 1 + amount, soft, -amount, 0)


for k, j in enumerate(pick):
    im = load(seq[j])
    # h: full 1080p for large and high-density screens; d: 1280x720 for ordinary laptops;
    # m: the full-height centre square for portrait phones (no downscale).
    # Phones show the square enlarged to fill the screen, so it gets a little more sharpening.
    cv2.imwrite(f'{P}/h/{k:03d}.webp', sharpen(im, 0.45), [cv2.IMWRITE_WEBP_QUALITY, 82])
    cv2.imwrite(f'{P}/d/{k:03d}.webp', sharpen(cv2.resize(im, (1280, 720), interpolation=cv2.INTER_AREA), 0.3), [cv2.IMWRITE_WEBP_QUALITY, 80])
    cv2.imwrite(f'{P}/m/{k:03d}.webp', sharpen(im[:, 420:1500], 0.6), [cv2.IMWRITE_WEBP_QUALITY, 82])

# Chapter starts (drawing, 3D model, study model, house) as exported-frame indices.
starts = [0, LIFT - SKIP, joins[0], joins[1]]
fwd = sorted(pick)
chapters = [next(k for k, j in enumerate(fwd) if j >= s) for s in starts] + [len(fwd)]
if REVERSE:
    # House, study model, 3D model, drawing. Mirroring the forward starts puts each label late,
    # because the morphs between subjects run the other way; these starts sit mid-morph instead
    # (picked from contact sheets of the reversed frames). Re-check them if the clips change.
    chapters = [0, 40, 116, 152, len(fwd)]
json.dump({'frames': len(pick), 'chapters': chapters, 'timing': timing},
          open(f'{ROOT}/src/data/hero-film.json', 'w'), separators=(',', ':'))

steps = np.abs(np.diff([C[j] for j in pick]))
print('source frames', len(seq), 'exported', len(pick), 'chapters', chapters)
print('change per exported frame: median %.2f, max %.2f, min %.2f' % (np.median(steps), steps.max(), steps.min()))
print('before (every 2nd frame): median %.2f, max %.2f, min %.2f' % tuple(
    f(np.diff(C[::2])) for f in (np.median, np.max, np.min)))
