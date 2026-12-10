/**
 * Motion is on only when the inline head script set data-motion="full":
 * JS is running, the visitor hasn't asked for reduced motion, and the URL
 * doesn't carry ?motion=reduce (used for testing the still version).
 */
export const motionEnabled = (): boolean => document.documentElement.dataset.motion === 'full';

/** Inline in <head> so CSS knows the mode before first paint. */
export const motionHeadScript = `(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches ||
    new URLSearchParams(location.search).get('motion') === 'reduce';
  document.documentElement.dataset.motion = reduce ? 'reduce' : 'full';
})();`;
