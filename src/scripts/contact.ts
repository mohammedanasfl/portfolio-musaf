import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { motionEnabled } from './motion';

gsap.registerPlugin(ScrollTrigger);

/**
 * Contact, built up like a massing study:
 * - "Let's collaborate" starts narrow and light and widens to its full, heavy cut as you scroll in;
 * - the sheet rules draw outward from the centre;
 * - then the email is underlined and the contact rows are ruled in.
 */
export function initContact(): void {
  const section = document.querySelector<HTMLElement>('[data-contact]');
  if (!section || !motionEnabled()) return;

  const lines = Array.from(section.querySelectorAll<HTMLElement>('[data-ct-line]'));
  const rules = Array.from(section.querySelectorAll<HTMLElement>('[data-rule]'));
  const email = section.querySelector<HTMLElement>('[data-ct-email]');
  const rows = Array.from(section.querySelectorAll<HTMLElement>('[data-ct-rows] > div'));

  // Scrubbed: the headline grows as the section comes up the screen.
  const build = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: { trigger: section, start: 'top 95%', end: 'top 20%', scrub: 0.6 },
  });
  if (rules[0]) build.fromTo(rules[0], { scaleX: 0 }, { scaleX: 1, duration: 0.4, ease: 'power2.out' }, 0);
  lines.forEach((line, i) => {
    build.fromTo(
      line,
      { '--w': 62, '--wg': 200, opacity: 0.35 },
      { '--w': 125, '--wg': 650, opacity: 1, duration: 0.7, ease: 'power1.out' },
      0.1 + i * 0.2,
    );
  });

  // Played once the headline is in: underline the email, rule the rows, close the sheet.
  const finish = gsap.timeline({
    scrollTrigger: { trigger: email ?? section, start: 'top 80%', toggleActions: 'play none none reverse' },
  });
  if (email) finish.fromTo(email, { '--u': 0 }, { '--u': 1, duration: 0.8, ease: 'power3.inOut' }, 0);
  rows.forEach((row, i) => {
    finish
      .fromTo(row, { '--draw': 0 }, { '--draw': 1, duration: 0.7, ease: 'power3.inOut' }, 0.15 + i * 0.1)
      .fromTo(row.children, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out' }, 0.3 + i * 0.1);
  });
  if (rules[1]) {
    gsap.fromTo(
      rules[1],
      { scaleX: 0 },
      {
        scaleX: 1,
        duration: 1,
        ease: 'power3.inOut',
        scrollTrigger: { trigger: rules[1], start: 'top 95%', toggleActions: 'play none none reverse' },
      },
    );
  }
}
