import { Copy, Check, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { AnimatedNumber } from '@/components/AnimatedNumber';
import { formatAddress } from '@/lib/format';

type HeroProps = {
  vaultBalance: bigint;
  tokenDecimals: number;
  tokenSymbol: string;
  contractAddress: string;
  explorerUrl: string;
  isOwner: boolean;
  loading: boolean;
};

const STEPS = [
  { title: 'Deposit', text: 'The owner funds the vault with tUSD8.' },
  { title: 'Grant', text: 'Set a cap and an expiry for an agent.' },
  { title: 'Spend', text: 'The agent pays within the cap, on-chain.' },
];

export function Hero({
  vaultBalance,
  tokenDecimals,
  tokenSymbol,
  contractAddress,
  explorerUrl,
  isOwner,
  loading,
}: HeroProps) {
  const [copied, setCopied] = useState(false);

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(contractAddress);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable — the address is still shown in full below */
    }
  };

  return (
    <Card className="card-lift relative overflow-hidden border-border bg-card shadow-[0_24px_64px_-32px_rgb(0_0_0/0.8)]">
      <div className="permit-glow" aria-hidden="true" />
      <div className="relative flex flex-col gap-8 p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-[13px] font-medium text-muted-foreground">
            Vault balance
            {isOwner && (
              <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                You are the owner
              </span>
            )}
          </p>
          <p className="mt-1.5 flex items-baseline gap-2">
            {loading ? (
              <span className="inline-block h-11 w-48 animate-pulse rounded-lg bg-muted" />
            ) : (
              <>
                <AnimatedNumber
                  value={Number(vaultBalance) / 10 ** tokenDecimals}
                  decimals={2}
                  className="breath-number vault-balance text-[44px] text-foreground"
                />
                <span className="text-xl font-medium text-muted-foreground">{tokenSymbol}</span>
              </>
            )}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Held in the contract, ready for agents to spend against their allowances.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 border border-border bg-muted/50 px-2 py-1 font-mono text-xs text-foreground">
              Contract {formatAddress(contractAddress)}
            </span>
            <Button variant="ghost" size="icon-sm" onClick={copyAddress} aria-label="Copy contract address">
              {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
            </Button>
            <a
              href={`${explorerUrl}/address/${contractAddress}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[13px] font-medium text-primary transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              View on explorer
              <ExternalLink className="size-3.5" />
            </a>
          </div>
        </div>

        <div className="shrink-0 lg:border-l lg:border-border lg:pl-8">
          <p className="text-[13px] font-medium text-muted-foreground">How it works</p>
          <ol className="mt-3 space-y-3">
            {STEPS.map((step, i) => (
              <li key={step.title} className="flex items-start gap-3">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[13px] font-semibold text-primary">
                  {i + 1}
                </span>
                <span>
                  <span className="block text-sm font-medium text-foreground">{step.title}</span>
                  <span className="block text-[13px] text-muted-foreground">{step.text}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Card>
  );
}
