/**
 * The breath driver — one rAF clock for the whole site. It publishes four CSS
 * variables on <html>: --breath (0→1, one 8s cycle), --scroll (page progress),
 * --px/--py (lagged pointer, fine pointers only). The same breath feeds the
 * audio engine, so sight and sound share one clock. Pauses when the tab is
 * hidden; under reduced motion it writes static mid-breath values instead.
 * CSS only ever reads these as transform/opacity.
 */

import { setBreath as audioSetBreath } from '@/audio/breathAudio';

const BREATH_PERIOD_MS = 8000;

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isFinePointer(): boolean {
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

export function startDriver(): () => void {
  const root = document.documentElement;

  if (prefersReducedMotion()) {
    root.style.setProperty('--breath', '0.5');
    root.style.setProperty('--scroll', '0');
    root.style.setProperty('--px', '0');
    root.style.setProperty('--py', '0');
    return () => {};
  }

  const finePointer = isFinePointer();
  const start = performance.now();

  let raf = 0;
  let running = false;
  let lastBreath = '';
  let lastScroll = '';
  let lastPx = '';
  let lastPy = '';
  let lastY = window.scrollY;
  let velocity = 0;
  const target = { x: 0, y: 0 };
  const current = { x: 0, y: 0 };

  const apply = (now: number) => {
    const phase = ((now - start) % BREATH_PERIOD_MS) / BREATH_PERIOD_MS;
    const breath = (Math.sin(phase * Math.PI * 2 - Math.PI / 2) + 1) / 2;

    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const scroll = Math.min(Math.max(window.scrollY / max, 0), 1);
    const dy = window.scrollY - lastY;
    lastY = window.scrollY;
    velocity = velocity * 0.85 + Math.min(Math.abs(dy) / 24, 1) * 0.15;

    current.x += (target.x - current.x) * 0.08;
    current.y += (target.y - current.y) * 0.08;

    const b = breath.toFixed(3);
    const s = scroll.toFixed(3);
    const px = current.x.toFixed(3);
    const py = current.y.toFixed(3);
    if (b !== lastBreath) {
      root.style.setProperty('--breath', b);
      lastBreath = b;
    }
    if (s !== lastScroll) {
      root.style.setProperty('--scroll', s);
      lastScroll = s;
    }
    if (px !== lastPx) {
      root.style.setProperty('--px', px);
      lastPx = px;
    }
    if (py !== lastPy) {
      root.style.setProperty('--py', py);
      lastPy = py;
    }

    audioSetBreath(breath, velocity);
  };

  const loop = (now: number) => {
    apply(now);
    raf = requestAnimationFrame(loop);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!finePointer) return;
    target.x = e.clientX / window.innerWidth - 0.5;
    target.y = e.clientY / window.innerHeight - 0.5;
  };

  const onVisibility = () => {
    if (document.hidden) {
      running = false;
      cancelAnimationFrame(raf);
    } else if (!running) {
      running = true;
      lastY = window.scrollY;
      raf = requestAnimationFrame(loop);
    }
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);
  running = true;
  apply(start);
  raf = requestAnimationFrame(loop);

  return () => {
    running = false;
    cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
