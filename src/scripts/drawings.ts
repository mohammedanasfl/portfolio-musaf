import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { motionEnabled } from './motion';

gsap.registerPlugin(ScrollTrigger);

/**
 * Working drawings come off the plotter: the heading rises out of a mask, then each sheet prints
 * from top to bottom under a moving plotter head, a column at a time, and the "Confidential"
 * stamp lands on it like a rubber stamp. Plays when the sheets come into view, rewinds above.
 */
export function initDrawings(): void {
  const section = document.querySelector<HTMLElement>('[data-drawings]');
  if (!section || !motionEnabled()) return;

  const title = section.querySelector<HTMLElement>('[data-dr-title]');
  const text = section.querySelector<HTMLElement>('[data-dr-text]');
  if (title) {
    gsap
      .timeline({ scrollTrigger: { trigger: section, start: 'top 75%', toggleActions: 'play none none reverse' } })
      .fromTo(title, { yPercent: 110 }, { yPercent: 0, duration: 0.9, ease: 'power4.out' })
      .fromTo(text, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.7, ease: 'power2.out' }, 0.25);
  }

  const sheets = Array.from(section.querySelectorAll<HTMLElement>('[data-dr-sheet]'));
  const cols = () => (window.matchMedia('(max-width: 767px)').matches ? 2 : 3);

  sheets.forEach((li, i) => {
    const paper = li.querySelector<HTMLElement>('.drawing-blur, .zoom');
    const head = li.querySelector<HTMLElement>('[data-dr-head]');
    const stamp = li.querySelector<HTMLElement>('.stamp');
    const label = li.querySelector<HTMLElement>('.drawing-label');
    if (!paper) return;

    const delay = (i % cols()) * 0.14;
    const tl = gsap.timeline({
      delay,
      scrollTrigger: { trigger: li, start: 'top 88%', toggleActions: 'play none none reverse' },
    });

    tl.fromTo(
      paper,
      { clipPath: 'inset(0% 0% 100% 0%)' },
      { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.15, ease: 'power1.inOut' },
      0,
    );
    if (head) {
      tl.set(head, { opacity: 1 }, 0)
        .fromTo(head, { y: 0 }, { y: () => paper.offsetHeight, duration: 1.15, ease: 'power1.inOut' }, 0)
        .to(head, { opacity: 0, duration: 0.25 }, 1.0);
    }
    if (stamp) {
      // Keep the stamp's own centring and tilt; GSAP owns the transform from here.
      gsap.set(stamp, { x: 0, y: 0, xPercent: -50, yPercent: -50, rotation: -6 });
      tl.fromTo(
        stamp,
        { scale: 1.9, opacity: 0, rotation: -14 },
        { scale: 1, opacity: 1, rotation: -6, duration: 0.45, ease: 'back.out(2.2)' },
        1.05,
      );
    }
    if (label) tl.fromTo(label, { opacity: 0, x: -8 }, { opacity: 1, x: 0, duration: 0.5, ease: 'power2.out' }, 0.7);
  });

  // The sheets lift a little under the pointer, like picking one up off the table.
  sheets.forEach((li) => {
    const paper = li.querySelector<HTMLElement>('.drawing-blur, .zoom');
    if (!paper) return;
    li.addEventListener('pointerenter', () => gsap.to(paper, { y: -6, boxShadow: '0 18px 30px -18px rgb(0 0 0 / 0.6)', duration: 0.35, ease: 'power2.out' }));
    li.addEventListener('pointerleave', () => gsap.to(paper, { y: 0, boxShadow: '0 0 0 0 rgb(0 0 0 / 0)', duration: 0.4, ease: 'power2.out' }));
  });
}
