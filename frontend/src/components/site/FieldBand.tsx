import { DEPLOY_BLOCK } from './siteData';

/**
 * The field band — the light transition (DESIGN.md, Sakharov 2). The dark
 * vault inverts to light paper here, restating the name between two real
 * numbers: the deploy block and the chain. Wipes in with a clip reveal.
 */
export function FieldBand() {
  return (
    <section className="field-band" data-reveal="clip" aria-label="Deployment record">
      <div className="field-band__inner mx-auto max-w-6xl px-4 sm:px-6">
        <div>
          <p className="field-band__label">Deploy block</p>
          <p className="field-band__num">{DEPLOY_BLOCK}</p>
        </div>
        <p className="field-band__name">Allowance Wallet</p>
        <div className="text-right">
          <p className="field-band__label">Chain</p>
          <p className="field-band__num">44005</p>
        </div>
      </div>
    </section>
  );
}
