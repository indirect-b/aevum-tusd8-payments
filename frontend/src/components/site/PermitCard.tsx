import { ExternalLink } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { CopyButton } from './CopyButton';
import { DEPLOYER_ADDRESS, DEPLOY_BLOCK, DEPLOY_DATE, DEPLOY_TX } from './siteData';

type PermitCardProps = {
  contractAddress: string;
  tokenAddress: string;
  tokenSymbol: string;
  ownerAddress: string | null;
  explorerUrl: string;
};

/**
 * The Allowance Permit — the vault's heartbeat. Breathes at rest on the 8s
 * cycle, tilts toward the pointer, glow swells with the breath; its fields
 * reveal in a staggered cascade. Every field is a real, checkable fact.
 */
export function PermitCard({
  contractAddress,
  tokenAddress,
  tokenSymbol,
  ownerAddress,
  explorerUrl,
}: PermitCardProps) {
  // Deployer is the owner at deploy time; the live owner() value wins once the RPC read returns.
  const owner = ownerAddress ?? DEPLOYER_ADDRESS;

  return (
    <div className="permit-heartbeat relative z-10">
      <div className="permit-glow" aria-hidden="true" />
      <div className="permit-tilt relative">
        <Card
          id="contract"
          className="group scroll-mt-24 overflow-hidden border-border bg-card shadow-[0_24px_64px_-32px_rgb(0_0_0/0.8)]"
        >
          <div className="p-6 transition-transform duration-300 ease-out group-hover:-translate-y-0.5 sm:p-7">
            <div className="permit-attr flex items-center justify-between gap-3" style={{ animationDelay: '450ms' }}>
              <p className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Allowance permit
              </p>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-xs font-medium text-success">
                <span className="live-dot" aria-hidden="true" />
                Live
              </span>
            </div>

            <div className="permit-attr" style={{ animationDelay: '540ms' }}>
              <p className="mt-4 text-sm font-medium text-foreground">Contract</p>
              <div className="mt-1.5 flex items-start gap-1">
                <p className="break-all font-mono text-[13px] leading-relaxed text-foreground">
                  {contractAddress}
                </p>
                <CopyButton text={contractAddress} label="Copy contract address" />
              </div>
            </div>

            <div className="permit-attr mt-5 grid grid-cols-2 gap-4" style={{ animationDelay: '630ms' }}>
              <div>
                <p className="text-xs font-medium text-muted-foreground">Token</p>
                <p className="mt-1 flex items-center gap-1 font-mono text-[13px] text-foreground">
                  {tokenSymbol}
                  <span className="text-muted-foreground">· 6 decimals</span>
                </p>
                <p className="mt-1 flex items-center gap-1 font-mono text-xs text-muted-foreground">
                  {tokenAddress.slice(0, 10)}…{tokenAddress.slice(-6)}
                  <CopyButton text={tokenAddress} label="Copy token address" />
                </p>
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground">Chain</p>
                <p className="mt-1 text-[13px] font-medium text-foreground">Aevum Testnet</p>
                <p className="mt-1 font-mono text-xs text-muted-foreground">Chain ID 44005</p>
              </div>
            </div>
          </div>

          {/* Perforated tear line — the permit's edge, not a decoration. */}
          <div className="relative" aria-hidden="true">
            <div className="border-t border-dashed border-border" />
            <span className="absolute -left-2.5 -top-2.5 size-5 rounded-full border border-border bg-background" />
            <span className="absolute -right-2.5 -top-2.5 size-5 rounded-full border border-border bg-background" />
          </div>

          <div className="p-6 transition-transform duration-300 ease-out group-hover:translate-y-0.5 sm:p-7">
            <div className="permit-attr grid grid-cols-2 gap-4" style={{ animationDelay: '720ms' }}>
              <div>
                <p className="text-xs font-medium text-muted-foreground">Deployed</p>
                <p className="mt-1 text-[13px] font-medium text-foreground">{DEPLOY_DATE}</p>
                <p className="mt-1 font-mono text-xs text-muted-foreground">Block {DEPLOY_BLOCK}</p>
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground">Owner</p>
                <p className="mt-1 flex items-center gap-1 font-mono text-[13px] text-foreground">
                  {owner.slice(0, 6)}…{owner.slice(-4)}
                  <CopyButton text={owner} label="Copy owner address" />
                </p>
                <p className="mt-1 font-mono text-xs text-muted-foreground">Deployer wallet</p>
              </div>
            </div>

            <div className="permit-attr mt-5" style={{ animationDelay: '810ms' }}>
              <p className="text-xs font-medium text-muted-foreground">Deploy transaction</p>
              <a
                href={`${explorerUrl}/tx/${DEPLOY_TX}`}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1.5 break-all font-mono text-[13px] text-primary transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {DEPLOY_TX.slice(0, 12)}…{DEPLOY_TX.slice(-8)}
                <ExternalLink className="size-3.5 shrink-0" />
              </a>
            </div>

            <a
              href={`${explorerUrl}/address/${contractAddress}`}
              target="_blank"
              rel="noreferrer"
              className="mt-5 inline-flex h-9 items-center gap-1.5 bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              View contract on explorer
              <ExternalLink className="size-4" />
            </a>
          </div>
        </Card>
      </div>
    </div>
  );
}
