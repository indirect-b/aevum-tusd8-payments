import { Card } from '@/components/ui/card';
import { FORGE_TESTS } from './siteData';

/**
 * About the project and the team. Public-safe only: the project, the team
 * name, the hackathon, the tech. No personal details, no mention of how it
 * was built.
 */
export function AboutPage() {
  return (
    <section className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      <div className="max-w-3xl">
        <h1 className="font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-foreground sm:text-5xl" data-reveal>
          About the project.
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-muted-foreground" data-reveal>
          Agent Allowance Wallet gives an agent a budget instead of a key.
        </p>

        <div className="mt-10 space-y-8 text-base leading-relaxed text-foreground/90">
          <div data-reveal>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">What it is</h2>
            <p className="mt-2 text-muted-foreground">
              The owner deposits tUSD8 into a contract, grants an agent a spending
              cap with an expiry, and the agent can only spend inside that cap.
              The agent never holds the money, never sees the owner’s key, and
              can’t spend past the cap. Every payment is an on-chain transaction.
            </p>
          </div>

          <div data-reveal>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">The problem</h2>
            <p className="mt-2 text-muted-foreground">
              Agents need to pay for things — API calls, services, data. Today
              that means handing an agent a wallet with real money in it, or
              babysitting every payment by hand. Both are bad. A budget is the
              middle ground: the agent pays on its own, and the worst it can do
              is spend the cap.
            </p>
          </div>

          <div data-reveal>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">Why it exists</h2>
            <p className="mt-2 text-muted-foreground">
              We built it for the Aevum Builder Challenge #1 — one working tUSD8
              payment flow on the QDay testnet, with the code public and the
              transactions on-chain for anyone to check.
            </p>
          </div>
        </div>

        <div className="mt-12 grid gap-5 sm:grid-cols-2">
          <Card className="border-border bg-card p-6" data-reveal>
            <h2 className="text-lg font-semibold tracking-tight text-foreground">Team Indirect</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Built together by Taha and Mahdi — the contract, the app,
              and the demo.
            </p>
          </Card>
          <Card className="border-border bg-card p-6" data-reveal>
            <h2 className="text-lg font-semibold tracking-tight text-foreground">Built with</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Foundry for the contract and tests ({FORGE_TESTS} passing). React +
              ethers.js for the app. tUSD8 on the Aevum testnet, chain 44005.
            </p>
          </Card>
        </div>
      </div>
    </section>
  );
}
