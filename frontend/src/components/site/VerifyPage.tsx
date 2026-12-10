import { ExternalLink } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { CopyButton } from './CopyButton';
import { RunSheet } from './RunSheet';
import { DEPLOYER_ADDRESS, DEPLOY_BLOCK, DEPLOY_DATE, DEPLOY_TX, REPO_URL } from './siteData';

type VerifyPageProps = {
  contractAddress: string;
  tokenAddress: string;
  ownerAddress: string | null;
  explorerUrl: string;
};

/**
 * Verify it yourself — every fact on this page links to the explorer.
 * The contract code is public; the transactions are on-chain.
 * The owner falls back to the deployer address (the deployer IS the
 * owner at deploy time) — never a perpetual "Loading…".
 */
export function VerifyPage({ contractAddress, tokenAddress, ownerAddress, explorerUrl }: VerifyPageProps) {
  const owner = ownerAddress ?? DEPLOYER_ADDRESS;
  const facts: { label: string; value: string; href: string; copyText?: string }[] = [
    {
      label: 'Contract',
      value: contractAddress,
      href: `${explorerUrl}/address/${contractAddress}`,
      copyText: contractAddress,
    },
    {
      label: 'Token (tUSD8)',
      value: tokenAddress,
      href: `${explorerUrl}/address/${tokenAddress}`,
      copyText: tokenAddress,
    },
    {
      label: 'Deploy transaction',
      value: DEPLOY_TX,
      href: `${explorerUrl}/tx/${DEPLOY_TX}`,
      copyText: DEPLOY_TX,
    },
    {
      label: 'Block',
      value: `#${DEPLOY_BLOCK} · ${DEPLOY_DATE}`,
      href: `${explorerUrl}/block/${DEPLOY_BLOCK}`,
    },
  ];

  return (
    <>
      <section className="mx-auto max-w-6xl px-4 pb-4 pt-10 sm:px-6 sm:pt-14">
        <div className="max-w-3xl">
          <h1 className="font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-foreground sm:text-5xl" data-reveal>
            Verify it yourself.
          </h1>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground" data-reveal>
            Don’t take our word for it. Everything below is on the Aevum testnet
            explorer. Click any hash.
          </p>
          <p className="mt-4" data-reveal>
            <span className="inline-flex items-center gap-2 rounded-full bg-success/10 px-3 py-1 text-[13px] font-medium text-success">
              <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
              Verified on-chain · Aevum testnet
            </span>
          </p>
        </div>

        <Card className="mt-10 border-border bg-card" data-reveal>
          <ul className="divide-y divide-border">
            {facts.map((fact) => (
              <li key={fact.label} className="flex flex-col gap-1.5 px-6 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-7">
                <span className="w-36 shrink-0 text-sm font-medium text-muted-foreground">{fact.label}</span>
                <a
                  href={fact.href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-w-0 items-center gap-1.5 break-all font-mono text-[13px] text-success transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {fact.value}
                  <ExternalLink className="size-3.5 shrink-0" />
                </a>
                {fact.copyText && <CopyButton text={fact.copyText} label={`Copy ${fact.label}`} />}
              </li>
            ))}
            <li className="flex flex-col gap-1.5 px-6 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-7">
              <span className="w-36 shrink-0 text-sm font-medium text-muted-foreground">Owner</span>
              <span className="flex items-center gap-1 font-mono text-[13px] text-foreground">
                {owner}
                <CopyButton text={owner} label="Copy owner address" />
              </span>
              <span className="font-mono text-xs text-muted-foreground">Deployer wallet</span>
            </li>
          </ul>
        </Card>

        <div className="mt-8 max-w-3xl" data-reveal>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">How to check it</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground sm:text-base">
            <li>Open the contract on the explorer and read the deploy transaction.</li>
            <li>Check the contract’s balance — it should match the vault balance on the home page.</li>
            <li>
              Read the code — it’s public on{' '}
              <a
                href={REPO_URL}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-success hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                GitHub
              </a>
              .
            </li>
            <li>Watch the run sheet below fill in as the smoke test runs.</li>
          </ol>
        </div>
      </section>

      <div className="pt-8">
        <RunSheet explorerUrl={explorerUrl} />
      </div>
    </>
  );
}
