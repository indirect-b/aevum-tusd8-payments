import { ArrowDownToLine, KeyRound, Send, Undo2 } from 'lucide-react';

const STEPS = [
  {
    n: 1,
    icon: ArrowDownToLine,
    title: 'Deposit',
    text: 'The owner sends tUSD8 into the contract. The contract holds it. The agent never sees it.',
  },
  {
    n: 2,
    icon: KeyRound,
    title: 'Grant',
    text: 'The owner calls setAllowance with the agent’s address, a cap, and an expiry. The contract records it. The agent can’t raise its own cap.',
  },
  {
    n: 3,
    icon: Send,
    title: 'Spend',
    text: 'The agent calls spend with a recipient and an amount. The contract checks: is the agent allowed, is the cap enough, is the allowance still valid? If any check fails, the transaction reverts. Nothing moves.',
  },
  {
    n: 4,
    icon: Undo2,
    title: 'Revoke / Withdraw',
    text: 'The owner can revoke an allowance in one transaction — the agent’s remaining budget drops to zero on the spot. And only the owner can withdraw funds from the vault.',
  },
];

/**
 * The full flow, with the real contract mechanics. Four moves, in order —
 * so the steps are numbered. An index list: hairline rows, no cards.
 * (A figure candidate: an isometric explainer of the vault mechanism
 * would belong here — the `anatomy` skill is not installed.)
 */
export function HowPage() {
  return (
    <section className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      <div className="max-w-3xl">
        <h1 className="font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-foreground sm:text-5xl" data-reveal>
          How it works.
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-muted-foreground" data-reveal>
          Four moves. The contract checks every one of them.
        </p>

        <ol className="mt-10">
          {STEPS.map((step, i) => (
            <li
              key={step.title}
              className="index-row"
              data-reveal
              style={{ transitionDelay: `${i * 60}ms` }}
            >
              <span className="flex size-10 shrink-0 items-center justify-center bg-primary/10 text-primary">
                <step.icon className="size-5" strokeWidth={2} />
              </span>
              <div>
                <h2 className="flex flex-wrap items-baseline gap-2 text-lg font-semibold tracking-tight text-foreground">
                  <span className="font-mono text-sm font-medium text-muted-foreground">
                    {String(step.n).padStart(2, '0')}
                  </span>
                  {step.title}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground sm:text-base">
                  {step.text}
                </p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-10 border border-border bg-card p-6 sm:p-7" data-reveal>
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            What it doesn’t do
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
            It doesn’t check what the agent buys — only how much. A cap is a
            spending limit, not a purchase review. And the app is a window: the
            contract does the checking, on-chain.
          </p>
        </div>
      </div>
    </section>
  );
}
