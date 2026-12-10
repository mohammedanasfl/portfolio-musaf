import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { motionEnabled } from './motion';

gsap.registerPlugin(ScrollTrigger);

/** Pin the section and turn vertical scroll into a sideways pan (phones too). */
export function initProcess(): void {
  const section = document.querySelector<HTMLElement>('[data-process]');
  if (!section || !motionEnabled()) return;
  const track = section.querySelector<HTMLElement>('[data-process-track]')!;
  const line = section.querySelector<HTMLElement>('[data-steps-line]');
  const pins = Array.from(section.querySelectorAll<HTMLElement>('[data-depth]'));

  gsap.matchMedia().add('all', () => {
    const distance = () => track.scrollWidth - window.innerWidth;

    const pan = gsap.to(track, {
      x: () => -distance(),
      ease: 'none',
      scrollTrigger: {
        trigger: section,
        start: 'top top',
        end: () => `+=${distance()}`,
        pin: true,
        scrub: 0.6,
        invalidateOnRefresh: true,
      },
    });

    // Sketches sit at different depths on the wall: nearer ones drift faster.
    pins.forEach((pin) => {
      const depth = Number(pin.dataset.depth || 1);
      gsap.fromTo(
        pin,
        { x: 60 * depth },
        {
          x: -60 * depth,
          ease: 'none',
          scrollTrigger: { trigger: pin, containerAnimation: pan, start: 'left right', end: 'right left', scrub: true },
        },
      );
    });

    // The process line draws as the steps pan into view.
    if (line) {
      gsap.to(line, {
        scaleX: 1,
        ease: 'none',
        scrollTrigger: { trigger: line.parentElement, containerAnimation: pan, start: 'left 80%', end: 'right 90%', scrub: true },
      });
    }
  });
}
