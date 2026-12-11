import film from './hero-film.json';

/**
 * The hero film, exported into /public/hero/{x,h,d,p}/000.webp …
 * Frames are picked so each one shows about the same amount of change; HERO_TIMING gives each
 * frame's place (0–1) on that even timeline, and scroll is mapped through it.
 */

// "After dusk": one view of the Arun Residence as the day passes, morning to night.
// The frames come from the user's Flow clips via tools/clean_sunset_clips.py and
// tools/export_sunset_frames.py, which also write hero-film.json.

type Box = [number, number, number, number];
type Film = { frames: number; timing: number[]; keys: number[]; subject: Box };

/**
 * The film for a screen shape: 'wide' (16:9) or 'tall' (9:16, screens held upright).
 * keys: where the morning, golden-hour, blue-hour and night stills sit on the timeline (0–1).
 * subject: the house's box in the frame (x0, y0, x1, y1 as fractions), for framing it on phones.
 */
export function heroFilm(tall: boolean): Film {
  const f = tall ? film.tall : film.wide;
  return { frames: f.frames, timing: f.timing, keys: f.keys, subject: f.subject as Box };
}
