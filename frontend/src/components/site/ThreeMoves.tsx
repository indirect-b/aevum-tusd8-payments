import { useEffect, useRef } from 'react';
import { Coins, KeyRound, Send } from 'lucide-react';

const MOVES = [
  {
    n: 1,
    icon: Coins,
    title: 'Deposit',
    text: 'You fund the vault with tUSD8. The money sits in the contract, not in anyone’s pocket.',
  },
  {
    n: 2,
    icon: KeyRound,
    title: 'Grant',
    text: 'You set a spending cap and an expiry for an agent’s address. The contract enforces the cap — not trust, not a promise.',
  },
  {
    n: 3,
    icon: Send,
    title: 'Spend',
    text: 'The agent pays from the vault, inside the cap. Every payment is an on-chain transaction with a receipt.',
  },
];

/** Per-step figure state. The numbers are the smoke-test scenario (deposit 2, cap 1, spend 0.5) — the planned run, labelled as such, not a claim it has happened. */
const FIGURE = [
  { row: 'vault', label: 'Vault holds 2.00 tUSD8', sub: 'The smoke-test deposit' },
  { row: 'cap', label: 'Cap set: 1.00 tUSD8', sub: 'Expires in 1 day' },
  { row: 'remaining', label: 'Spent 0.50 · 0.50 left', sub: 'Inside the cap' },
] as const;

/**
 * Figure rows, drawn by scroll. Scale is the cap (1.00 = 100%), so the vault
 * bar (2.00) runs at 200% and is cropped by the figure's edge. The cap is the
 * hero row: taller bar, huge number.
 */
const ROWS = [
  { key: 'vault', label: 'Vault holds', value: '2.00', w: '200%', bar: 'scroll-bar--vault', hero: false },
  { key: 'cap', label: 'Cap', value: '1.00', w: '100%', bar: 'scroll-bar--cap', hero: true },
  { key: 'remaining', label: 'Remaining', value: '0.50', w: '50%', bar: 'scroll-bar--remaining', hero: false },
] as const;

/**
 * Three moves — the stepper. "The ledger turns its pages": the budget card
 * is a fixed ledger and the three moves pass beside it like entries being
 * written in, one at a time. The card never moves; the story does.
 *
 * Scroll choreography is a sequential handoff, not a crossfade. Each step
 * owns a third of the pin and moves through four beats — ENTER (0.20 of its
 * segment, rising from below), HOLD (to 0.50, long enough to read), EXIT
 * (0.50–0.80, rising away and fading), GONE (0.80 onward). The next step's
 * enter starts exactly where the previous step's exit ends, so two steps'
 * texts are never visible at once, at any scroll speed. The instant where
 * both are at 0 is the beat between moves — rhythm, not a dead gap.
 *
 * One scroll progress drives the step, the card's caption and the figure's
 * rows, so they always agree. Each figure row's brightness follows its
 * step's opacity (0.45 dim → 1.00 lit), so the highlight travels with the
 * step. Without html.motion (no JS / reduced motion) the section is a
 * normal flowing list: card + all three steps visible, first caption
 * static, nothing hidden.
 */
export function ThreeMoves() {
  const pinRef = useRef<HTMLDivElement>(null);
  const stepRefs = useRef<Array<HTMLLIElement | null>>([]);
  const captionRefs = useRef<Array<HTMLDivElement | null>>([]);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const pin = pinRef.current;
    if (!pin) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return; // CSS without html.motion shows the section as a normal list.
    }
    // Cache pin geometry on mount/resize; the scroll handler then reads only
    // window.scrollY — no getBoundingClientRect() per frame, no layout thrash.
    let pinTop = 0;
    let total = 1;
    const measure = () => {
      pinTop = pin.offsetTop;
      total = Math.max(1, pin.offsetHeight - window.innerHeight);
    };
    measure();

    const STEP_Y = 48; // px a step travels entering (from below) / exiting (up)
    const ENTER = 0.2; // fraction of a step's segment spent entering
    const HOLD_END = 0.5; // fraction of a step's segment where the exit starts
    const EXIT_END = 0.8; // fraction where the exit completes — the next step's enter starts here
    type W = { o: string; t: string; v: string; co: string; ct: string; cv: string; ro: string };
    const lastWritten: W[] = MOVES.map(() => ({ o: '', t: '', v: '', co: '', ct: '', cv: '', ro: '' }));

    const update = () => {
      const p = Math.min(Math.max((window.scrollY - pinTop) / total, 0), 1);
      const s = p * MOVES.length; // 0..3, one unit per step
      for (let i = 0; i < MOVES.length; i++) {
        const isLast = i === MOVES.length - 1;
        const enterStart = i - ENTER;
        const holdEnd = i + HOLD_END;
        const exitEnd = isLast ? MOVES.length : i + EXIT_END;
        let o: number; // opacity
        let y: number; // translateY px (+ = below, − = above)
        if (s <= enterStart) {
          o = 0;
          y = STEP_Y;
        } else if (s < i) {
          const t = (s - enterStart) / ENTER;
          o = t;
          y = (1 - t) * STEP_Y;
        } else if (s <= holdEnd) {
          o = 1;
          y = 0;
        } else if (!isLast && s < exitEnd) {
          const t = (s - holdEnd) / (exitEnd - holdEnd);
          o = 1 - t;
          y = -t * STEP_Y;
        } else {
          o = 0;
          y = -STEP_Y;
        }
        // Sequential handoff: the exit hits opacity 0 exactly where the next
        // step's enter begins, so two steps' texts can never share the space.
        const lw = lastWritten[i];
        const oStr = o.toFixed(3);
        const yStr = `translateY(${y.toFixed(1)}px)`;
        const vStr = o > 0 ? 'visible' : 'hidden';
        const el = stepRefs.current[i];
        if (el) {
          if (oStr !== lw.o) {
            el.style.opacity = oStr;
            lw.o = oStr;
          }
          if (yStr !== lw.t) {
            el.style.transform = yStr;
            lw.t = yStr;
          }
          if (vStr !== lw.v) {
            el.style.visibility = vStr;
            lw.v = vStr;
          }
        }
        // Caption layer for this step: same opacity curve, half the rise — it
        // rides with the step, so the card and the step always agree.
        const cap = captionRefs.current[i];
        const cyStr = `translateY(${(y * 0.5).toFixed(1)}px)`;
        if (cap) {
          if (oStr !== lw.co) {
            cap.style.opacity = oStr;
            lw.co = oStr;
          }
          if (cyStr !== lw.ct) {
            cap.style.transform = cyStr;
            lw.ct = cyStr;
          }
          if (vStr !== lw.cv) {
            cap.style.visibility = vStr;
            lw.cv = vStr;
          }
        }
        // Figure row brightness follows the step's opacity (0.45 dim → 1.00 lit).
        // No transition here — the handler writes it every frame and one would lag.
        const row = rowRefs.current[i];
        const roStr = (0.45 + 0.55 * o).toFixed(3);
        if (row && roStr !== lw.ro) {
          row.style.opacity = roStr;
          lw.ro = roStr;
        }
      }
    };

    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };
    const onResize = () => {
      measure();
      onScroll();
    };
    const onLoad = () => {
      measure();
      onScroll();
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    window.addEventListener('load', onLoad);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('load', onLoad);
    };
  }, []);

  return (
    <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-16 sm:px-6 sm:py-24">
      <h2 className="text-3xl font-semibold tracking-tight text-foreground" data-reveal>
        Three moves.
      </h2>
      <p className="mt-2 max-w-xl text-base leading-relaxed text-muted-foreground" data-reveal>
        Two are yours. One is the agent’s.
      </p>

      <div className="stepper-pin" ref={pinRef}>
        <div className="stepper-stage">
          <div className="grid w-full gap-6 lg:grid-cols-12 lg:items-center lg:gap-10">
            {/* Fixed card: the budget, pinned while the steps cycle. */}
            <div className="lg:col-span-4">
              <div className="journey-figure border border-border bg-card p-4 sm:p-6">
                <p className="panel-title text-base text-foreground">How a budget moves</p>
                <p className="mt-1 text-[13px] text-muted-foreground">
                  The smoke-test scenario — the planned run, not a claim.
                </p>
                <div
                  className="mt-5 space-y-4 overflow-hidden"
                  role="img"
                  aria-label="Budget figure: vault holds 2.00 tUSD8, cap 1.00 tUSD8, remaining 0.50 tUSD8."
                >
                  {ROWS.map((row, i) => (
                    <div
                      key={row.key}
                      ref={(el) => {
                        rowRefs.current[i] = el;
                      }}
                      className="scroll-row"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[13px] font-medium text-foreground">{row.label}</span>
                        <span
                          className={
                            row.hero
                              ? 'font-mono text-2xl font-semibold tabular-nums text-accent-foreground'
                              : 'font-mono text-sm tabular-nums text-muted-foreground'
                          }
                        >
                          {row.value}
                        </span>
                      </div>
                      <div className={`scroll-track ${row.hero ? 'scroll-track--hero' : ''}`}>
                        <div
                          className={`scroll-bar ${row.bar}`}
                          style={{ '--w': row.w } as React.CSSProperties}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                {/* Caption: three layers, one per step, crossfaded in sync with the
                    steps by the scroll handler. Without html.motion only the first
                    layer shows (static). */}
                <div className="figure-caption">
                  {FIGURE.map((f, i) => (
                    <div
                      key={f.label}
                      ref={(el) => {
                        captionRefs.current[i] = el;
                      }}
                      className="figure-caption-layer"
                    >
                      <p className="font-mono text-sm font-medium tabular-nums text-accent-foreground">
                        {f.label}
                      </p>
                      <p className="mt-0.5 text-[13px] text-muted-foreground">{f.sub}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Steps stage: one step at a time. */}
            <div className="lg:col-span-8">
              <ol className="stepper-steps">
                {MOVES.map((move, i) => (
                  <li
                    key={move.title}
                    ref={(el) => {
                      stepRefs.current[i] = el;
                    }}
                    className="stepper-step"
                  >
                    <span className="journey-numeral" aria-hidden="true">
                      {String(move.n).padStart(2, '0')}
                    </span>
                    <div className="journey-step__content flex items-start gap-4">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-primary/30 bg-primary/10 text-accent-foreground">
                        <move.icon className="size-5" strokeWidth={2} />
                      </span>
                      <div>
                        <h3 className="flex flex-wrap items-baseline gap-2 text-lg font-semibold tracking-tight text-foreground">
                          <span className="font-mono text-sm font-medium text-muted-foreground">
                            {String(move.n).padStart(2, '0')}
                          </span>
                          {move.title}
                        </h3>
                        <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                          {move.text}
                        </p>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
