import { url } from '../lib/url';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { motionEnabled } from './motion';
import { heroFilm } from '../data/hero';

// Set once the screen shape is known (wide or tall film), in initHero.
let HERO_FRAMES = 0;
let HERO_TIMING: number[] = [];
let HERO_KEYS: number[] = [0, 1 / 3, 2 / 3, 1];
let HERO_SUBJECT: [number, number, number, number] = [0, 0, 1, 1];

/** The clock beside his name: the time and light at each key still (minutes after midnight). */
const CLOCK = [
  { at: 7 * 60, label: 'Morning' },
  { at: 17 * 60 + 40, label: 'Golden hour' },
  { at: 18 * 60 + 35, label: 'Blue hour' },
  { at: 20 * 60 + 15, label: 'Night' },
];

gsap.registerPlugin(ScrollTrigger);

/*
 * Like the reel's "sunset scroll": his name stays put as the headline, and a short scroll turns the
 * whole scene from morning to night (the film runs over the full pin, no captions in the way).
 */

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/**
 * Film position (0–1 on the even timeline) → fractional frame index.
 * Frames are spaced by how much the picture changes, so equal scroll gives equal change.
 */
function frameAt(u: number): number {
  let lo = 0;
  let hi = HERO_TIMING.length - 1;
  if (u <= 0) return 0;
  if (u >= 1) return hi;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (HERO_TIMING[mid] <= u) lo = mid;
    else hi = mid;
  }
  return lo + (u - HERO_TIMING[lo]) / (HERO_TIMING[hi] - HERO_TIMING[lo]);
}

export function initHero(): void {
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  if (!hero || !motionEnabled()) return;

  const q = <T extends Element = HTMLElement>(sel: string) => hero.querySelector<T>(sel)!;
  const qa = (sel: string) => Array.from(hero.querySelectorAll<HTMLElement>(sel));

  const pin = q('[data-hero-pin]');
  const canvas = q<HTMLCanvasElement>('[data-hero-canvas]');
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const title = q('[data-hero-title]');
  const nameLines = qa('[data-name-line]');
  const meta = q('[data-hero-meta]');
  const kicker = q('[data-hero-kicker]');
  const clock = q('[data-hero-clock]');
  const clockTime = q('[data-clock-time]');
  const clockLabel = q('[data-clock-label]');
  const load = q('[data-hero-load]');
  const nav = document.querySelector<HTMLElement>('[data-nav]');

  ScrollTrigger.config({ ignoreMobileResize: true });
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  let needsDraw = true;
  let shown = -1; // frame position currently on the canvas

  // ---------- Frames ----------
  // Upright screens (phones, tablets) get the 9:16 film. Landscape screens get the set that matches
  // their pixels: 2560 for large and retina screens, 1080p, else 720p.
  const SIZES = { x: [2560, 1440], h: [1920, 1080], d: [1280, 720], p: [1080, 1920] } as const;
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  const px = window.innerWidth * DPR;
  const set: keyof typeof SIZES = window.matchMedia('(orientation: portrait)').matches
    ? 'p'
    : px > 2000
      ? 'x'
      : px > 1400
        ? 'h'
        : 'd';
  const [SW, SH] = SIZES[set];
  ({ frames: HERO_FRAMES, timing: HERO_TIMING, keys: HERO_KEYS, subject: HERO_SUBJECT } = heroFilm(set === 'p'));
  const src = (i: number) => url(`/hero/${set}/${String(i).padStart(3, '0')}.webp`);

  // Every frame is kept compressed. The frames around the playhead are kept decoded, ahead of time
  // and off the main thread, as many as fit in about 300 MB (all 48 at 720p, about 20 at 2560), so a
  // fast scroll never waits for a decode.
  type Frame = ImageBitmap | HTMLImageElement;
  const blobs: (Blob | null)[] = new Array(HERO_FRAMES).fill(null);
  const ready = new Map<number, Frame>();
  const decoding = new Set<number>();
  const KEEP = Math.min(HERO_FRAMES, Math.floor(300e6 / (SW * SH * 4)));
  const AHEAD = Math.ceil(KEEP * 0.6);
  const BEHIND = KEEP - AHEAD;
  let posNow = 0;

  const decodeBlob = (blob: Blob): Promise<Frame> =>
    'createImageBitmap' in window
      ? createImageBitmap(blob)
      : new Promise((resolve, reject) => {
          const img = new Image();
          const objectUrl = URL.createObjectURL(blob);
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = objectUrl;
        });
  const release = (f: Frame) => {
    if ('close' in f) f.close();
  };

  let busy = 0;
  /** Keep the frames around the playhead decoded, nearest first, and let go of the rest. */
  const pump = (): void => {
    const at = Math.round(posNow);
    for (const [k, f] of ready) {
      if (k < at - BEHIND - 2 || k > at + AHEAD + 2) {
        release(f);
        ready.delete(k);
      }
    }
    while (busy < 3) {
      let pick = -1;
      for (let d = 0; d <= AHEAD && pick < 0; d++) {
        const a = at + d;
        const b = at - d;
        if (a < HERO_FRAMES && blobs[a] && !ready.has(a) && !decoding.has(a)) pick = a;
        else if (d <= BEHIND && b >= 0 && blobs[b] && !ready.has(b) && !decoding.has(b)) pick = b;
      }
      if (pick < 0) return;
      const k = pick;
      busy += 1;
      decoding.add(k);
      decodeBlob(blobs[k]!)
        .then((f) => {
          const now = Math.round(posNow);
          if (k < now - BEHIND - 2 || k > now + AHEAD + 2) release(f);
          else {
            ready.set(k, f);
            if (Math.abs(k - posNow) < 2 || shown < 0) needsDraw = true;
          }
        })
        .catch(() => undefined)
        .finally(() => {
          busy -= 1;
          decoding.delete(k);
          pump();
        });
    }
  };

  // Download order: a coarse pass (every 4th frame) so the whole film has something early,
  // then whatever is nearest the playhead, looking ahead first.
  const requested = new Uint8Array(HERO_FRAMES);
  const pickNext = (): number => {
    for (let i = 0; i < HERO_FRAMES; i += 4) if (!requested[i]) return i;
    if (!requested[HERO_FRAMES - 1]) return HERO_FRAMES - 1;
    const at = Math.round(posNow);
    for (let d = 0; d < HERO_FRAMES; d++) {
      if (at + d < HERO_FRAMES && !requested[at + d]) return at + d;
      if (at - d >= 0 && !requested[at - d] && d % 2 === 0) return at - d; // behind: half as eager
    }
    for (let i = 0; i < HERO_FRAMES; i++) if (!requested[i]) return i;
    return -1;
  };

  let loadedCount = 0;
  const fetchFrame = (i: number): Promise<void> => {
    requested[i] = 1;
    return fetch(src(i))
      .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
      .then((blob) => {
        blobs[i] = blob;
        loadedCount += 1;
        load.style.setProperty('--loaded', String(loadedCount / HERO_FRAMES));
        if (loadedCount === HERO_FRAMES) load.setAttribute('data-done', '');
        if (Math.abs(i - posNow) <= AHEAD) pump();
      });
  };
  const loadOne = (): void => {
    const i = pickNext();
    if (i < 0) return;
    fetchFrame(i)
      .catch(() => undefined)
      .then(loadOne);
  };

  /** Nearest decoded frame at or before i, and at or after i (within the decoded window). */
  const below = (i: number) => {
    for (let k = i; k >= Math.max(0, i - AHEAD - 2); k--) if (ready.has(k)) return k;
    return -1;
  };
  const above = (i: number) => {
    for (let k = i; k <= Math.min(HERO_FRAMES - 1, i + AHEAD + 2); k++) if (ready.has(k)) return k;
    return -1;
  };

  // ---------- Canvas ----------
  let cw = 0;
  let ch = 0;
  // Where the frame goes on the canvas: its scale and top-left corner, in canvas pixels.
  let place = { s: 1, x: 0, y: 0 };

  /**
   * Where the frame goes, in CSS pixels of a W x H canvas.
   * Wide screens: a cover fit, a little above centre (the text sits over the foot).
   * Upright screens: fit the house into the open picture between the nav and the title, centred
   * on the house itself (it stands right of the frame's middle, so a centred crop cut its right
   * side). The frame always spans the width; if it ends above the canvas foot, the strip under
   * the title is filled with its mirror image (see paint), which the title's glass hides.
   */
  const frameBox = (W: number, H: number) => {
    const cover = Math.max(W / SW, H / SH);
    if (W >= H) return { s: cover, x: (W - SW * cover) / 2, y: (H - SH * cover) * 0.45 };
    const [x0, y0, x1, y1] = HERO_SUBJECT;
    const navH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h')) || 72;
    const top = navH;
    const bottom = Math.min(H, title.getBoundingClientRect().top - canvas.getBoundingClientRect().top);
    const free = Math.max(H * 0.3, bottom - top);
    // The house fills about 86% of the width, with air above and below it in the open picture …
    let s = Math.min((0.86 * W) / ((x1 - x0) * SW), (0.8 * free) / ((y1 - y0) * SH));
    // … but the frame must span the width and reach well under the title, and never zoom far.
    s = clamp(s, Math.max(W / SW, (bottom + 40) / SH), cover * 1.3);
    const x = clamp(W / 2 - ((x0 + x1) / 2) * SW * s, W - SW * s, 0);
    const y = clamp(top + free * 0.5 - ((y0 + y1) / 2) * SH * s, bottom + 40 - SH * s, 0);
    return { s, x, y };
  };

  const resize = () => {
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (!cssW || !cssH) return;
    const box = frameBox(cssW, cssH);
    // Never draw more pixels than the frames hold: on a 2x screen the canvas matches the frame's
    // own resolution and the browser scales it, which looks the same and costs a third of the work.
    const k = Math.max(0.5, Math.min(DPR, 1 / box.s));
    const w = Math.round(cssW * k);
    const h = Math.round(cssH * k);
    const next = { s: box.s * k, x: Math.round(box.x * k), y: Math.round(box.y * k) };
    const moved = next.s !== place.s || next.x !== place.x || next.y !== place.y;
    place = next;
    const sized = canvas.width !== w || canvas.height !== h;
    if (sized) {
      cw = canvas.width = w; // resizing clears the canvas …
      ch = canvas.height = h;
      ctx.imageSmoothingEnabled = true; // … and resets these
      ctx.imageSmoothingQuality = 'high';
    }
    if ((sized || moved) && shown >= 0) draw(shown); // … so redraw in the same frame, never blank
  };

  /** Paint a frame at its place; below its foot, if the canvas runs on, its mirror image. */
  const paint = (f: Frame, alpha: number) => {
    const { s, x, y } = place;
    const w = SW * s;
    const h = SH * s;
    ctx.globalAlpha = alpha;
    ctx.drawImage(f, x, y, w, h);
    const foot = y + h;
    const band = Math.ceil(ch - foot);
    if (band > 0) {
      const rows = Math.min(SH, band / s);
      ctx.setTransform(1, 0, 0, -1, 0, 2 * foot);
      ctx.drawImage(f, 0, SH - rows, SW, rows, x, foot - band, w, band);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  };

  // Blend the nearest decoded frames either side of the exact position. If the playhead jumps
  // past what is decoded, the last picture stays until the new frames are ready (never blank).
  const draw = (pos: number): boolean => {
    const lo = below(Math.floor(pos));
    const hi = above(Math.ceil(pos));
    if (lo < 0 && hi < 0) return false;
    if (lo < 0 || hi < 0 || lo === hi) {
      paint(ready.get(lo < 0 ? hi : lo)!, 1);
    } else {
      const f = (pos - lo) / (hi - lo);
      paint(ready.get(lo)!, 1);
      if (f > 0.01) paint(ready.get(hi)!, f);
    }
    ctx.globalAlpha = 1;
    return true;
  };

  // ---------- Overlays ----------
  // His name rises once, as the first frame arrives (on phones its glass strip fills in behind it),
  // then stays as the headline while the light changes.
  const intro = gsap
    .timeline({ paused: true, defaults: { ease: 'none' } })
    .set(title, { visibility: 'visible' }, 0.001)
    .fromTo(title, { '--card': 0 }, { '--card': 1, duration: 0.3 }, 0)
    .fromTo(kicker, { opacity: 0, x: -10 }, { opacity: 1, x: 0, duration: 0.35, ease: 'power2.out' }, 0.05)
    .fromTo(nameLines, { yPercent: 110 }, { yPercent: 0, duration: 0.5, stagger: 0.12, ease: 'power3.out' }, 0.1)
    .fromTo(clock, { opacity: 0 }, { opacity: 1, duration: 0.35 }, 0.5)
    .fromTo(meta, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' }, 0.45)
    .fromTo(meta, { '--meta-rule': 0 }, { '--meta-rule': 1, duration: 0.4 }, 0.45);

  const intro0 = { k: 0 }; // 0 → 1 once the first frame is up
  let lastK = -1;
  let lastTime = '';
  let lastLabel = '';
  const overlays = (u: number) => {
    // The clock: time runs between the key stills; the light's name is the nearest still's.
    let k = 0;
    while (k < HERO_KEYS.length - 2 && u > HERO_KEYS[k + 1]) k++;
    const f = clamp((u - HERO_KEYS[k]) / (HERO_KEYS[k + 1] - HERO_KEYS[k] || 1));
    const mins = Math.round((CLOCK[k].at + f * (CLOCK[k + 1].at - CLOCK[k].at)) / 5) * 5;
    const h24 = Math.floor(mins / 60) % 24;
    const time = `${((h24 + 11) % 12) + 1}:${String(mins % 60).padStart(2, '0')} ${h24 < 12 ? 'am' : 'pm'}`;
    const label = CLOCK[f < 0.5 ? k : k + 1].label;
    if (time !== lastTime) clockTime.textContent = lastTime = time;
    if (label !== lastLabel) clockLabel.textContent = lastLabel = label;
    if (intro0.k === lastK) return;
    lastK = intro0.k;
    intro.progress(intro0.k);
  };

  // ---------- Loop ----------
  let target = 0; // scroll progress from ScrollTrigger
  let current = 0; // eased progress actually shown

  const tick = () => {
    // Lenis already smooths wheel input; this ease glides the light between scroll steps, so the
    // change reads as one continuous move. Scaled by frame time: same feel at 60 Hz and 120 Hz.
    current += (target - current) * (1 - Math.pow(0.8, gsap.ticker.deltaRatio(60)));
    if (Math.abs(target - current) < 0.00002) current = target;
    const pos = frameAt(clamp(current));
    if (Math.round(pos) !== Math.round(posNow)) {
      posNow = pos;
      pump();
    }
    posNow = pos;
    if (needsDraw || Math.abs(pos - shown) > 0.004) {
      if (draw(pos)) shown = pos;
      needsDraw = false;
    }
    overlays(clamp(current));
  };

  resize();
  overlays(0);
  gsap.ticker.add(tick);
  window.addEventListener('resize', resize);
  // The title strip settles once the fonts arrive; the house is framed above wherever it ends up.
  new ResizeObserver(() => resize()).observe(title);

  // First frame before anything else, then the rest six at a time.
  fetchFrame(0)
    .then(() => {
      gsap.to(intro0, { k: 1, duration: 1.4, delay: 0.1, ease: 'power1.inOut' });
    })
    .catch(() => (intro0.k = 1))
    .finally(() => {
      for (let k = 0; k < 6; k++) loadOne();
    });

  // The nav is solid at the very top and after the film; while the film plays it goes clear.
  const overFilm = (p: number) => nav?.toggleAttribute('data-over-film', p > 0.004 && p < 1);

  // ---------- Scroll ----------
  const navEntry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const returning = navEntry?.type === 'back_forward';
  const hashTarget = location.hash ? document.querySelector<HTMLElement>(decodeURIComponent(location.hash)) : null;
  window.addEventListener('pagehide', () => sessionStorage.setItem('home-scroll', String(window.scrollY)));

  const mm = gsap.matchMedia();
  mm.add({ desktop: '(min-width: 768px)', mobile: '(max-width: 767px)' }, (c) => {
    const { desktop } = c.conditions as { desktop: boolean };
    ScrollTrigger.create({
      trigger: pin,
      start: 'top top',
      // Short, like the reel: morning to night in about two screens of scroll.
      end: desktop ? '+=220%' : '+=190%',
      pin: true,
      anticipatePin: 1,
      onUpdate: (self) => {
        target = self.progress;
        overFilm(self.progress);
      },
      // After a fast fling past either end, show the end state at once rather than easing into it off screen.
      onLeave: () => {
        target = current = 1;
      },
      onLeaveBack: () => {
        target = current = 0;
      },
      onRefresh: (self) => {
        resize();
        target = self.progress;
        overFilm(self.progress);
      },
    });
  });

  // The pin adds scroll length above everything else: re-sort and re-measure later triggers.
  ScrollTrigger.sort();
  ScrollTrigger.refresh();

  if (returning || hashTarget) {
    const y = returning ? Number(sessionStorage.getItem('home-scroll') || 0) : null;
    requestAnimationFrame(() => {
      if (y !== null) window.scrollTo(0, y);
      else if (hashTarget) scrollToTarget(hashTarget);
      ScrollTrigger.update();
      current = target;
      intro0.k = 1;
    });
    // Images above can load after this and move the target; land on it again once layout settles.
    if (y === null && hashTarget) {
      ScrollTrigger.addEventListener('refresh', function once() {
        ScrollTrigger.removeEventListener('refresh', once);
        scrollToTarget(hashTarget);
      });
    }
  } else {
    window.scrollTo(0, 0);
  }
}

/** Scroll to a section; a pinned one is measured by its spacer and lands flush at the top. */
function scrollToTarget(el: HTMLElement): void {
  const pinned = el.querySelector(':scope > .pin-spacer');
  const top = el.getBoundingClientRect().top + window.scrollY;
  window.scrollTo(0, pinned ? top : top - 64);
}
