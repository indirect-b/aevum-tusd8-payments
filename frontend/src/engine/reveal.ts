/**
 * Declarative reveals: elements with [data-reveal] get .is-in when they enter
 * the viewport. The motion itself lives in index.css and is gated on
 * html.motion, so content stays visible without JS or under reduced motion.
 * Call observeReveals() after each view renders; it returns a cleanup.
 */
export function observeReveals(root: ParentNode = document): () => void {
  const els = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]:not(.is-in)'));
  if (els.length === 0) return () => {};
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    els.forEach((el) => el.classList.add('is-in'));
    return () => {};
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          io.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.12, rootMargin: '0px 0px -8% 0px' },
  );
  els.forEach((el) => io.observe(el));
  return () => io.disconnect();
}
