import { CheckCircle2, AlertTriangle, Loader2, X, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatAddress } from '@/lib/format';
import type { TxStatus } from '@/types';

type TxBannerProps = {
  tx: TxStatus;
  explorerUrl: string;
  onDismiss: () => void;
};

/**
 * Floating transaction feedback — pending, success (with explorer link)
 * or error with the revert reason. Slides in from the top; dismissible.
 */
export function TxBanner({ tx, explorerUrl, onDismiss }: TxBannerProps) {
  if (tx.state === 'idle') return null;

  const icon =
    tx.state === 'pending' ? (
      <Loader2 className="size-5 animate-spin text-primary" />
    ) : tx.state === 'success' ? (
      <CheckCircle2 className="size-5 text-success" />
    ) : (
      <AlertTriangle className="size-5 text-destructive" />
    );

  return (
    <div
      role="status"
      className="banner-in fixed left-1/2 top-4 z-50 w-[calc(100%-2rem)] max-w-lg border border-border bg-card p-4 shadow-[0_16px_40px_-16px_rgb(0_0_0/0.7)]"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 shrink-0">{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">{tx.title ?? 'Transaction'}</p>
          {tx.message && <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{tx.message}</p>}
          {tx.txHash && (
            <a
              href={`${explorerUrl}/tx/${tx.txHash}`}
              target="_blank"
              rel="noreferrer"
              className="mt-1.5 inline-flex items-center gap-1 rounded font-mono text-xs text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {formatAddress(tx.txHash)}
              <ExternalLink className="size-3" />
            </a>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onDismiss} aria-label="Dismiss">
          <X className="size-4" />
        </Button>
      </div>
    </div>
  );
}
