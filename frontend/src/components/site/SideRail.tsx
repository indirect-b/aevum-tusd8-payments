import { SoundToggle } from '@/components/SoundToggle';

/**
 * The left rail (desktop only, site views): wordmark up top, a scroll-progress
 * line in the middle, Sound toggle at the bottom. Navigation stays in the top
 * bar. Hidden below lg — the top bar's Sound toggle covers mobile.
 */
export function SideRail({
  soundOn,
  onToggleSound,
  onHome,
}: {
  soundOn: boolean;
  onToggleSound: () => void;
  onHome: () => void;
}) {
  return (
    <aside className="side-rail" aria-label="Site rail">
      <button
        type="button"
        className="rail-wordmark"
        onClick={onHome}
        aria-label="Allowance Wallet — home"
      >
        Allowance Wallet
      </button>
      <div className="flex flex-col items-center gap-3">
        <div className="rail-progress" aria-hidden="true">
          <div className="rail-progress__fill" />
        </div>
        <span className="rail-scroll-label">Scroll</span>
      </div>
      <SoundToggle on={soundOn} onToggle={onToggleSound} variant="rail" />
    </aside>
  );
}
