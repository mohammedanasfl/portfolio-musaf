import Lenis from 'lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { motionEnabled } from './motion';

gsap.registerPlugin(ScrollTrigger);

/** One smooth-scroll instance per page, driven by GSAP's ticker so ScrollTrigger stays in sync. */
let lenis: Lenis | null = null;

export function getLenis(): Lenis | null {
  return lenis;
}

if (motionEnabled()) {
  // A slightly lower lerp than the default (0.1) gives a long, even glide without feeling laggy.
  lenis = new Lenis({
    autoRaf: false,
    lerp: 0.085,
    wheelMultiplier: 0.9,
    smoothWheel: true,
    anchors: { offset: -64 },
  });
  lenis.on('scroll', ScrollTrigger.update);
  if (import.meta.env.DEV) (window as unknown as { __lenis: Lenis }).__lenis = lenis; // for scroll testing
  gsap.ticker.add((time) => lenis?.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
}
