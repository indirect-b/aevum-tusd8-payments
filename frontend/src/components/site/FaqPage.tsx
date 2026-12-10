import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { FORGE_TESTS } from './siteData';

const FAQS = [
  {
    q: 'What is tUSD8?',
    a: 'A test stablecoin on the Aevum testnet. It behaves like a dollar stablecoin and it’s worth nothing — play money for testing.',
  },
  {
    q: 'What chain is this on?',
    a: 'Aevum testnet, chain ID 44005. The explorer is explorer-test.qday.info.',
  },
  {
    q: 'What happens when I revoke an allowance?',
    a: 'The agent’s remaining budget becomes zero immediately. Any spend after that reverts.',
  },
  {
    q: 'What happens when an allowance expires?',
    a: 'Same thing — the contract treats it as gone. The agent can’t spend, and the owner can set a new one.',
  },
  {
    q: 'Can the agent spend more than the cap?',
    a: 'No. The contract checks the cap on every spend. A spend above the cap reverts.',
  },
  {
    q: 'Can the agent withdraw from the vault?',
    a: 'No. Only the owner can withdraw. The agent can only spend to a recipient, inside its cap.',
  },
  {
    q: 'Is this real money?',
    a: 'No. Testnet only. tUSD8 has no value, and the contract holds test funds.',
  },
  {
    q: 'Where is the code?',
    a: `On GitHub — the link is in the footer. The contract is AgentAllowanceWallet, built and tested with Foundry: ${FORGE_TESTS} tests pass.`,
  },
];

/** Short, honest answers. No filler. */
export function FaqPage() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <section className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      <div className="max-w-3xl">
        <h1 className="font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-foreground sm:text-5xl" data-reveal>
          Questions.
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-muted-foreground" data-reveal>
          Short answers. If something else is unclear, the contract is public —
          read it.
        </p>

        <div className="mt-10 divide-y divide-border border border-border bg-card" data-reveal>
          {FAQS.map((faq, i) => {
            const isOpen = open === i;
            return (
              <div key={faq.q}>
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : i)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="text-[15px] font-medium text-foreground sm:text-base">{faq.q}</span>
                  <ChevronDown
                    className={`size-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`}
                  />
                </button>
                {isOpen && (
                  <p className="row-in px-6 pb-5 text-sm leading-relaxed text-muted-foreground sm:text-base">
                    {faq.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
