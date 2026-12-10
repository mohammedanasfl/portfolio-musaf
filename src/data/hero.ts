import film from './hero-film.json';

/**
 * The hero film, as exported by tools/export_hero_frames.py into /public/hero/{d,m}/000.webp …
 * Frames are picked so each one shows about the same amount of change; HERO_TIMING gives each
 * frame's place (0–1) on that even timeline, and scroll is mapped through it.
 */
export const HERO_FRAMES: number = film.frames;
export const HERO_TIMING: number[] = film.timing;

// The film runs backwards: from the finished house back to the drawing it started as.
const copy = [
  { step: 'House', line: 'A finished house, ready to build.' },
  { step: 'Study model', line: 'Before it, a physical model to test mass and light.' },
  { step: '3D model', line: 'Before that, the form built precisely in 3D.' },
  { step: 'Drawing', line: 'And first, one drawing out of a hundred.' },
];

/** Each chapter with its start and end on the timeline (0–1). */
export const HERO_CHAPTERS = copy.map((c, i) => ({
  ...c,
  from: HERO_TIMING[film.chapters[i]] ?? 0,
  to: HERO_TIMING[film.chapters[i + 1]] ?? 1,
}));
