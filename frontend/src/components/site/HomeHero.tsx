import { useEffect, useRef } from 'react';
import { ArrowRight, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AnimatedNumber } from '@/components/AnimatedNumber';
import { PermitCard } from './PermitCard';
import { DEPLOY_DATE, FORGE_TESTS } from './siteData';
import { bloom } from '@/audio/breathAudio';

type HomeHeroProps = {
  vaultBalance: bigint;
  tokenDecimals: number;
  tokenSymbol: string;
  loading: boolean;
  contractAddress: string;
  tokenAddress: string;
  ownerAddress: string | null;
  explorerUrl: string;
  onLaunch: () => void;
};

const STATS = [
  { value: FORGE_TESTS, label: 'Foundry tests passing' },
  { value: '44005', label: 'Aevum Testnet chain' },
  { value: DEPLOY_DATE, label: 'Deployed on-chain' },
];

const CHAPTERS = [
  { num: '01', title: 'Deposit', text: 'tUSD8 goes into the vault.' },
  { num: '02', title: 'Grant', text: 'An agent gets a cap and an expiry.' },
  { num: '03', title: 'Spend', text: 'The agent spends inside the budget.' },
];

/**
 * Hero — "The vault breathes". Scroll is a camera dolly, not a page turn:
 * one pinned scene (200vh of scroll, a sticky 100vh stage) where the
 * visitor walks toward a single subject — the Permit. The dolly runs in
 * beats, not one flat ramp:
 *   0.00–0.40  APPROACH — the Permit grows (0.45 → 0.75) while still turned
 *                away (32°); the headline grows toward the camera.
 *   0.40–0.70  THE TURN — the Permit turns to face the visitor and the
 *                bloom chord fires at 0.70 (only if sound is on).
 *   0.70–1.00  INVERSION — the field wipes from dark to light during the
 *                dolly; the Permit ends life-size on the light field.
 * The Permit is visible from the start, small below the headline, so the
 * visitor sees what they are walking toward. The headline scales up and
 * passes overhead, its amber "budget," glowing, while the ghost word
 * VAULT recedes behind. After the pin, the arrival content appears on
 * the light field, which continues into the chapters and the FieldBand.
 *
 * The vault balance is the real live on-chain value, shown honestly.
 * Progress is a CSS variable (--dolly, 0 → 1) written by a scroll
 * handler; the beats are derived from it in CSS. All movement is
 * transform/opacity/clip-path in CSS. Without html.motion (no JS /
 * reduced motion) the scene is a normal flowing hero showing its final
 * state — nothing is hidden.
 */
export function HomeHero({
  vaultBalance,
  tokenDecimals,
  tokenSymbol,
  loading,
  contractAddress,
  tokenAddress,
  ownerAddress,
  explorerUrl,
  onLaunch,
}: HomeHeroProps) {
  const pinRef = useRef<HTMLDivElement>(null);
  const bloomedRef = useRef(false);

  useEffect(() => {
    const pin = pinRef.current;
    if (!pin) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      pin.style.setProperty('--dolly', '1');
      return;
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
    let raf = 0;
    let last = '';
    const update = () => {
      const p = Math.min(Math.max((window.scrollY - pinTop) / total, 0), 1);
      const v = p.toFixed(3);
      if (v !== last) {
        pin.style.setProperty('--dolly', v);
        last = v;
      }
      // The TURN beat ends at 0.70: a soft chord blooms as the Permit faces the visitor.
      if (p > 0.7 && !bloomedRef.current) {
        bloomedRef.current = true;
        bloom();
      }
    };
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };
    const onResize = () => {
      measure();
      onScroll();
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <>
      {/* Pinned dolly scene. */}
      <div className="dolly-pin" ref={pinRef}>
        <div className="dolly-stage">
          <div className="dust" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>

          {/* Inversion panel: wipes up during the last beat (0.70–1.00), so the
              field turns light during the dolly, not only after it. */}
          <div className="dolly-invert" aria-hidden="true" />

          {/* The far wall: the ghost word VAULT, receding behind. */}
          <span className="hero-ghost dolly-ghost" aria-hidden="true">
            VAULT
          </span>

          {/* Poster headline — first thing seen, receding as the camera passes. */}
          <div className="relative z-10 mx-auto w-full max-w-6xl px-4 pt-10 sm:px-6 sm:pt-14">
            <div className="dolly-headline">
              <p className="inline-flex items-center gap-2 border border-border bg-card px-3 py-1.5 text-[13px] font-medium text-foreground">
                <span className="live-dot" aria-hidden="true" />
                Live on Aevum Testnet
              </p>

              <h1 className="hero-display mt-5">
                <span className="hero-line">
                  <span className="hero-line-inner">Give the agent a</span>
                </span>
                <span className="hero-line">
                  <span className="hero-line-inner">
                    <span className="hero-budget">budget</span>, not the
                  </span>
                </span>
                <span className="hero-line">
                  <span className="hero-line-inner">wallet.</span>
                </span>
              </h1>
            </div>
          </div>

          {/* The subject: the Permit — an absolute overlay on the whole stage,
              visible from the start, growing and turning as the visitor walks
              toward it. The wrapper takes no pointer events, so it never blocks
              the page; the card itself stays clickable. */}
          <div className="dolly-permit-wrap">
            <div className="dolly-permit w-full max-w-md">
              <PermitCard
                contractAddress={contractAddress}
                tokenAddress={tokenAddress}
                tokenSymbol={tokenSymbol}
                ownerAddress={ownerAddress}
                explorerUrl={explorerUrl}
              />
            </div>
          </div>

          {/* Pacing: a minimal scroll label + line. */}
          <div className="dolly-scroll-label absolute bottom-6 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-2">
            <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
              Scroll
            </span>
            <span className="h-12 w-px bg-primary/60" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* The arrival: the facts, after the walk, on the light field the dolly
          inverted into. The light zone runs through the chapters and into the
          FieldBand, so there is no hard cut back to dark. */}
      <div className="light-zone">
      <section className="mx-auto max-w-6xl px-4 pb-16 pt-14 sm:px-6">
        <div className="max-w-3xl" data-reveal>
          <p className="text-lg leading-relaxed text-muted-foreground">
            An allowance wallet on the Aevum testnet. You deposit tUSD8, set a cap
            and an expiry for an agent, and the agent spends inside that budget.
            It never touches the vault.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button size="lg" onClick={onLaunch}>
              Launch app
              <ArrowRight className="size-4" />
            </Button>
            <a
              href={`${explorerUrl}/address/${contractAddress}`}
              target="_blank"
              rel="noreferrer"
              className="hero-link inline-flex h-11 items-center gap-1.5 border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              View contract
              <ExternalLink className="size-4" />
            </a>
          </div>

          <div className="mt-8">
            <p className="text-[13px] font-medium text-muted-foreground">
              Vault balance right now
            </p>
            <p className="mt-1 flex items-baseline gap-2">
              {loading ? (
                <span className="inline-block h-9 w-36 animate-pulse rounded-lg bg-muted" />
              ) : (
                <>
                  <AnimatedNumber
                    value={Number(vaultBalance) / 10 ** tokenDecimals}
                    decimals={2}
                    className="breath-number text-4xl font-semibold leading-none tracking-tight text-foreground"
                  />
                  <span className="text-lg font-medium text-muted-foreground">{tokenSymbol}</span>
                </>
              )}
            </p>
            <p className="mt-1.5 text-[13px] text-muted-foreground">
              Read live from the chain — no wallet needed to see it.
            </p>
          </div>

          <dl className="mt-8 flex flex-wrap gap-x-8 gap-y-4 border-t border-border pt-6">
            {STATS.map((stat) => (
              <div key={stat.label}>
                <dt className="sr-only">{stat.label}</dt>
                <dd className="text-xl font-semibold tracking-tight text-foreground tabular-nums">
                  {stat.value}
                </dd>
                <dd className="mt-0.5 text-[13px] text-muted-foreground">{stat.label}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* The story in three chapters. */}
      <ol
        className="relative z-10 mx-auto grid max-w-6xl gap-6 border-t border-border px-4 pb-16 pt-6 sm:grid-cols-3 sm:px-6"
        data-reveal
      >
        {CHAPTERS.map((chapter) => (
          <li key={chapter.num}>
            <p className="chapter-num font-mono text-xs font-medium tabular-nums">
              {chapter.num}
            </p>
            <p className="mt-1.5 text-base font-semibold tracking-tight text-foreground">
              {chapter.title}
            </p>
            <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
              {chapter.text}
            </p>
          </li>
        ))}
      </ol>
      </div>
    </>
  );
}
