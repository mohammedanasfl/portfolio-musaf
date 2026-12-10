import { url } from '../lib/url';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { motionEnabled } from './motion';
import { HERO_FRAMES, HERO_CHAPTERS, HERO_TIMING } from '../data/hero';

gsap.registerPlugin(ScrollTrigger);

/** Scroll progress (0–1 of the pinned hero): the film plays to FILM_END, then his name sets. */
const FILM_END = 0.84;
const NAME = { from: 0.82, to: 0.95 };
/** Share of the film over which a chapter caption fades in or out. */
const FADE = 0.035;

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
  const chapters = qa('[data-chapter]');
  const chaptersBox = q('.hero-chapters');
  const title = q('[data-hero-title]');
  const nameLines = qa('[data-name-line]');
  const meta = q('[data-hero-meta]');
  const cue = q('[data-hero-cue]');
  const ticks = qa('[data-tick]');
  const progress = q('.hero-progress');
  const load = q('[data-hero-load]');
  const nav = document.querySelector<HTMLElement>('[data-nav]');

  ScrollTrigger.config({ ignoreMobileResize: true });
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  let needsDraw = true;
  let shown = -1; // frame position currently on the canvas

  // ---------- Frames ----------
  // Portrait screens get the full-height square crop. Landscape screens get the full 1080p film
  // when they have the pixels to show it (large or high-density), else the lighter 720p set.
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  const set = window.matchMedia('(orientation: portrait)').matches
    ? 'm'
    : window.innerWidth * DPR > 1500
      ? 'h'
      : 'd';
  const [SW, SH] = set === 'h' ? [1920, 1080] : set === 'd' ? [1280, 720] : [1080, 1080];
  const src = (i: number) => url(`/hero/${set}/${String(i).padStart(3, '0')}.webp`);

  // Every frame is kept compressed (about 50-100 KB). Only the frames around the playhead are kept
  // decoded, decoded ahead of time off the main thread. Decoding all 169 would need over 1 GB, so
  // the browser would throw them away and decode again mid-scroll: that was the stutter.
  type Frame = ImageBitmap | HTMLImageElement;
  const blobs: (Blob | null)[] = new Array(HERO_FRAMES).fill(null);
  const ready = new Map<number, Frame>();
  const decoding = new Set<number>();
  const AHEAD = 20;
  const BEHIND = 8;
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
      if (k < at - BEHIND * 2 || k > at + AHEAD * 2) {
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
          if (k < now - BEHIND * 2 || k > now + AHEAD * 2) release(f);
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

  // Download order: a coarse pass (every 8th frame) so the whole film has something early,
  // then whatever is nearest the playhead, looking ahead first.
  const requested = new Uint8Array(HERO_FRAMES);
  const pickNext = (): number => {
    for (let i = 0; i < HERO_FRAMES; i += 8) if (!requested[i]) return i;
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
    for (let k = i; k >= Math.max(0, i - AHEAD * 2); k--) if (ready.has(k)) return k;
    return -1;
  };
  const above = (i: number) => {
    for (let k = i; k <= Math.min(HERO_FRAMES - 1, i + AHEAD * 2); k++) if (ready.has(k)) return k;
    return -1;
  };

  // ---------- Canvas ----------
  let cw = 0;
  let ch = 0;
  // Below 1 the frame is drawn smaller than a cover fit (phones show more of it); CSS sets it.
  let zoom = 1;
  let drawnZoom = 1;
  const resize = () => {
    zoom = parseFloat(getComputedStyle(canvas).getPropertyValue('--film-zoom')) || 1;
    // Never draw more pixels than the frames hold: on a 2x screen the canvas matches the frame's
    // own resolution and the browser scales it, which looks the same and costs a third of the work.
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    const native = 1 / (Math.max(cssW / SW, cssH / SH) * zoom);
    const scale = Math.max(0.5, Math.min(DPR, native));
    const w = Math.round(cssW * scale);
    const h = Math.round(cssH * scale);
    if (canvas.width !== w || canvas.height !== h || zoom !== drawnZoom) {
      drawnZoom = zoom;
      cw = canvas.width = w; // resizing clears the canvas …
      ch = canvas.height = h;
      ctx.imageSmoothingEnabled = true; // … and resets these
      ctx.imageSmoothingQuality = 'high';
      if (shown >= 0) draw(shown); // … so redraw in the same frame, never show it blank
    }
  };

  /** Draw a frame to fill the canvas (object-fit: cover, times zoom), a little above centre. */
  const cover = (f: Frame, alpha: number) => {
    const s = Math.max(cw / SW, ch / SH) * zoom;
    const w = SW * s;
    const h = SH * s;
    ctx.globalAlpha = alpha;
    ctx.drawImage(f, (cw - w) / 2, (ch - h) * 0.45, w, h);
  };

  // Blend the nearest decoded frames either side of the exact position. If the playhead jumps
  // past what is decoded, the last picture stays until the new frames are ready (never blank).
  const draw = (pos: number): boolean => {
    const lo = below(Math.floor(pos));
    const hi = above(Math.ceil(pos));
    if (lo < 0 && hi < 0) return false;
    if (lo < 0 || hi < 0 || lo === hi) {
      cover(ready.get(lo < 0 ? hi : lo)!, 1);
    } else {
      const f = (pos - lo) / (hi - lo);
      cover(ready.get(lo)!, 1);
      if (f > 0.01) cover(ready.get(hi)!, f);
    }
    ctx.globalAlpha = 1;
    return true;
  };

  // ---------- Overlays ----------
  const endTl = gsap
    .timeline({ paused: true, defaults: { ease: 'none' } })
    .set(title, { visibility: 'visible' }, 0.001)
    // Phones: the title block card fills in behind his name (unused elsewhere).
    .fromTo(title, { '--card': 0 }, { '--card': 1, duration: 0.3 }, 0)
    .fromTo(chaptersBox, { opacity: 1 }, { opacity: 0, duration: 0.15 }, 0)
    .fromTo(progress, { opacity: 1 }, { opacity: 0, duration: 0.2 }, 0)
    .fromTo(nameLines, { yPercent: 110 }, { yPercent: 0, duration: 0.5, stagger: 0.12, ease: 'power3.out' }, 0.15)
    .fromTo(meta, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' }, 0.6)
    .fromTo(meta, { '--meta-rule': 0 }, { '--meta-rule': 1, duration: 0.4 }, 0.6);

  const intro0 = { k: 0 }; // 0 → 1 once the first frame is up, so the first caption arrives with it

  let lastP = -1;
  let lastU = -1;
  let lastK = -1;
  const overlays = (p: number, u: number) => {
    // Skip style writes when nothing has moved: fewer style recalcs while scrolling.
    if (p === lastP && u === lastU && intro0.k === lastK) return;
    lastP = p;
    lastU = u;
    lastK = intro0.k;
    chapters.forEach((el, k) => {
      const c = HERO_CHAPTERS[k];
      const fadeIn = k === 0 ? intro0.k : clamp((u - c.from) / FADE);
      const fadeOut = k === chapters.length - 1 ? clamp((NAME.from - p) / 0.02) : clamp((c.to - u) / FADE);
      const o = Math.min(fadeIn, fadeOut);
      el.style.opacity = String(o);
      el.style.visibility = o > 0.001 ? 'visible' : 'hidden';
      el.style.transform = `translate3d(0, ${((1 - o) * 14).toFixed(1)}px, 0)`;
    });
    cue.style.opacity = String(clamp(1 - p / 0.03) * intro0.k);
    ticks.forEach((t, k) => {
      const c = HERO_CHAPTERS[k];
      t.style.transform = `scaleX(${clamp((u - c.from) / (c.to - c.from)).toFixed(3)})`;
    });
    endTl.progress(clamp((p - NAME.from) / (NAME.to - NAME.from)));
  };

  // ---------- Loop ----------
  let target = 0; // scroll progress from ScrollTrigger
  let current = 0; // eased progress actually shown

  const tick = () => {
    // Lenis already smooths wheel input; this light ease evens out touch flings and frame gaps.
    // Same feel at 60 Hz and 120 Hz: the ease is scaled by the time since the last frame.
    current += (target - current) * (1 - Math.pow(0.7, gsap.ticker.deltaRatio(60)));
    if (Math.abs(target - current) < 0.00005) current = target;
    const u = clamp(current / FILM_END);
    const pos = frameAt(u);
    if (Math.round(pos) !== Math.round(posNow)) {
      posNow = pos;
      pump();
    }
    posNow = pos;
    if (needsDraw || Math.abs(pos - shown) > 0.004) {
      if (draw(pos)) shown = pos;
      needsDraw = false;
    }
    overlays(current, u);
  };

  resize();
  overlays(0, 0);
  gsap.ticker.add(tick);
  window.addEventListener('resize', resize);

  // First frame before anything else, then the rest six at a time.
  fetchFrame(0)
    .then(() => {
      gsap.to(intro0, { k: 1, duration: 0.9, delay: 0.15, ease: 'power2.out' });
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
      end: desktop ? '+=700%' : '+=520%',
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
