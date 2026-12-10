import { Check } from 'lucide-react';
import { FORGE_TESTS } from './siteData';

const RULES = [
  {
    title: 'Spending cap',
    text: 'An agent can never spend more than its cap. The contract checks every payment.',
  },
  {
    title: 'Expiry',
    text: 'Allowances die on their own when the expiry passes. No cleanup needed.',
  },
  {
    title: 'Instant revoke',
    text: 'The owner can cut an agent off in a single transaction, any time.',
  },
  {
    title: 'Reentrancy guard',
    text: 'The contract resists re-entrant calls. The guard is tested, not assumed.',
  },
  {
    title: 'Owner-only withdraw',
    text: 'Only the owner can pull funds out of the vault. The agent can only spend.',
  },
  {
    title: `${FORGE_TESTS} tests`,
    text: 'Foundry unit and fuzz tests pass — including a real reentrancy attack test.',
  },
];

/**
 * What the contract enforces — not guidelines. Checks that run on every
 * payment, stated plainly. An index list (hairline rows, no cards) that
 * reveals line by line on scroll, like text emerging from fog.
 */
export function RulesChecklist() {
  return (
    <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <h2 className="text-3xl font-semibold tracking-tight text-foreground" data-reveal>
        What the contract enforces.
      </h2>
      <p className="mt-2 max-w-xl text-base leading-relaxed text-muted-foreground" data-reveal>
        Not guidelines. Checks that run on every payment.
      </p>

      <ul className="mt-8">
        {RULES.map((rule, i) => (
          <li
            key={rule.title}
            className="index-row"
            data-reveal
            style={{ transitionDelay: `${i * 60}ms` }}
          >
            <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Check className="size-3.5" strokeWidth={3} />
            </span>
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-foreground">{rule.title}</span>
                <span className="rounded-full bg-success/10 px-2 py-0.5 font-mono text-[11px] font-medium uppercase tracking-wide text-success">
                  Enforced
                </span>
              </span>
              <span className="mt-0.5 block text-sm leading-relaxed text-muted-foreground">
                {rule.text}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
