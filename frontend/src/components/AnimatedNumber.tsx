import { useEffect, useRef, useState } from 'react';

/** Tween a number toward its target (~450ms ease-out; jumps straight there under reduced motion). Used for the vault balance and remaining allowance, so on-chain updates read as a smooth change. */
export function useTweenedNumber(target: number, duration = 450): number {
  const [display, setDisplay] = useState(target);
  const prevRef = useRef(target);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    const from = prevRef.current;
    const to = target;
    prevRef.current = to;
    if (from === to) return;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      setDisplay(to);
      return;
    }

    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(from + (to - from) * eased);
      if (t < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [target, duration]);

  return display;
}

type AnimatedNumberProps = {
  value: number;
  decimals?: number;
  className?: string;
};

export function AnimatedNumber({ value, decimals = 2, className }: AnimatedNumberProps) {
  const display = useTweenedNumber(value);
  return (
    <span className={className} style={{ fontVariantNumeric: 'tabular-nums' }}>
      {display.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}
    </span>
  );
}
