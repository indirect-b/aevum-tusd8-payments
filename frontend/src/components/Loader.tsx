import { useEffect, useRef, useState } from 'react';

/**
 * The loader — the vault waking. Progress follows real work (document.fonts.ready),
 * eased, with a 1.1s floor and a 2.6s cap. Exits as the curtain lifts; calls onDone
 * after. onProgress (0–100) drives the ocean waves' volume. Reduced motion shortens
 * the floor and makes the exit instant.
 */
export function Loader({ onDone, onProgress }: { onDone: () => void; onProgress?: (p: number) => void }) {
  const [progress, setProgress] = useState(0);
  const [exiting, setExiting] = useState(false);
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const MIN = reduced ? 0.3 : 1.1;
    const MAX = reduced ? 0.6 : 2.6;
    const start = performance.now();
    const shown = { v: 0 };
    const target = { v: 0 };
    let raf = 0;
    let timeout = 0;

    const finish = () => {
      if (doneRef.current) return;
      doneRef.current = true;
      setExiting(true);
      timeout = window.setTimeout(() => onDoneRef.current(), reduced ? 60 : 900);
    };

    const tasks = [document.fonts.ready.catch(() => {})];
    let done = 0;
    tasks.forEach((t) => t.then(() => { done++; target.v = (done / tasks.length) * 100; }));

    const tick = () => {
      const elapsed = (performance.now() - start) / 1000;
      const timeCap = Math.min(100, (elapsed / MIN) * 100);
      const goal = elapsed > MAX ? 100 : Math.min(target.v, timeCap);
      shown.v += (goal - shown.v) * 0.12;
      if (goal === 100 && shown.v > 99.5) shown.v = 100;
      const p = Math.round(shown.v);
      setProgress(p);
      onProgressRef.current?.(p);
      if (shown.v >= 100) {
        finish();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timeout);
    };
  }, []);

  return (
    <div id="loader" role="status" aria-label="Loading" className={exiting ? 'is-exiting' : undefined}>
      <div className="dust" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="relative">
        <div className="loader__inner">
          <span className="loader__word" data-loader-out>
            Allowance Wallet
          </span>
          <span className="loader__count" data-loader-out data-loader-count>
            {String(progress).padStart(3, '0')}
          </span>
        </div>
        <div className="loader__bar" data-loader-bar style={{ transform: `scaleX(${progress / 100})` }} />
        <p className="loader__hint">The vault is waking…</p>
      </div>
    </div>
  );
}
