import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { motionEnabled } from './motion';

gsap.registerPlugin(ScrollTrigger);

/**
 * About, drawn as you scroll:
 * - the portrait opens through a circular aperture, the round openings of his facades;
 * - the timeline's pencil line draws downward, and each role arrives as the line reaches it;
 * - the section rules and list rules draw in from the left.
 */
export function initAbout(): void {
  const section = document.querySelector<HTMLElement>('[data-about]');
  if (!section || !motionEnabled()) return;

  const photo = section.querySelector<HTMLElement>('[data-about-photo]');
  const img = photo?.querySelector('img');
  if (photo && img) {
    const scrollTrigger = { trigger: section, start: 'top 85%', end: 'top 15%', scrub: 0.6 };
    gsap.fromTo(
      photo,
      { clipPath: 'circle(0% at 50% 42%)' },
      { clipPath: 'circle(82% at 50% 42%)', ease: 'power1.inOut', scrollTrigger },
    );
    gsap.fromTo(img, { scale: 1.3 }, { scale: 1, ease: 'none', scrollTrigger: { ...scrollTrigger } });
  }

  const timeline = section.querySelector<HTMLElement>('[data-timeline]');
  if (timeline) {
    const items = Array.from(timeline.querySelectorAll<HTMLElement>('[data-tl-item]'));
    const tl = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: { trigger: timeline, start: 'top 80%', end: 'bottom 65%', scrub: 0.5 },
    });
    tl.fromTo(timeline, { '--draw': 0 }, { '--draw': 1, duration: 1 }, 0);
    // Each entry lands when the line reaches its tick.
    const h = timeline.offsetHeight || 1;
    items.forEach((item) => {
      const at = Math.min(0.9, item.offsetTop / h);
      tl.fromTo(item, { '--tick': 0 }, { '--tick': 1, duration: 0.08 }, at).fromTo(
        item.children,
        { opacity: 0, x: -12 },
        { opacity: 1, x: 0, duration: 0.14, stagger: 0.03, ease: 'power2.out' },
        at + 0.03,
      );
    });
  }

  // Headings and list rows: the rule draws, the text settles onto it. Plays once per entry.
  const groups: HTMLElement[][] = [
    Array.from(section.querySelectorAll<HTMLElement>('.about-h3')),
    Array.from(section.querySelectorAll<HTMLElement>('.skills li')),
    Array.from(section.querySelectorAll<HTMLElement>('.software > div')),
  ];
  groups.forEach((rows) => {
    rows.forEach((row) => {
      gsap
        .timeline({ scrollTrigger: { trigger: row, start: 'top 92%', toggleActions: 'play none none reverse' } })
        .fromTo(row, { '--draw': 0 }, { '--draw': 1, duration: 0.7, ease: 'power3.inOut' }, 0)
        .fromTo(row, { y: 8, opacity: 0.25 }, { y: 0, opacity: 1, duration: 0.6, ease: 'power2.out' }, 0.1);
    });
  });
}
