/** The vault door: a ground-coloured panel that wipes up over the old view, then lifts off the new one. App drives the phase. */
export type CurtainPhase = 'hidden' | 'covering' | 'uncovering';

export function Curtain({ phase }: { phase: CurtainPhase }) {
  return (
    <div
      id="curtain"
      aria-hidden="true"
      className={
        phase === 'covering'
          ? 'is-covering'
          : phase === 'uncovering'
            ? 'is-uncovering'
            : undefined
      }
    >
      <div className="curtain__panel">
        <span className="curtain__mark">Allowance Wallet</span>
      </div>
    </div>
  );
}
