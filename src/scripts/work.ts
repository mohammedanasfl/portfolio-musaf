import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { motionEnabled } from './motion';

gsap.registerPlugin(ScrollTrigger);

/**
 * As the next sheet slides over, the covered one settles back:
 * it shrinks slightly and darkens, like a drawing under another.
 */
export function initWorkStack(): void {
  if (!motionEnabled()) return;
  const sheets = Array.from(document.querySelectorAll<HTMLElement>('[data-sheet]'));
  const markers = Array.from(document.querySelectorAll<HTMLElement>('[data-sheet-marker]'));

  gsap.matchMedia().add('all', () => {
    sheets.forEach((sheet, i) => {
      // Measure from the next sheet's marker: the sheet itself is sticky.
      const next = markers[i + 1];
      if (!next) return;
      const inner = sheet.querySelector('[data-sheet-inner]');
      const shade = sheet.querySelector('[data-sheet-shade]');
      const tl = gsap.timeline({
        defaults: { ease: 'none' },
        scrollTrigger: { trigger: next, start: 'top bottom', end: 'top top+=64', scrub: true },
      });
      tl.to(inner, { scale: 0.94 }, 0).to(shade, { opacity: 0.45 }, 0);
    });
  });
}
