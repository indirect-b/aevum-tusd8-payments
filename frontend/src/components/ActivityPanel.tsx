import { RefreshCw, ExternalLink, ReceiptText } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatAddress } from '@/lib/format';
import type { ActivityEvent } from '@/types';

type ActivityPanelProps = {
  events: ActivityEvent[];
  loading: boolean;
  refreshing: boolean;
  explorerUrl: string;
  onRefresh: () => void;
};

const EVENT_STYLES: Record<string, string> = {
  AllowanceSet: 'bg-primary/10 text-primary',
  Spent: 'bg-success/10 text-success',
  Revoked: 'bg-destructive/10 text-destructive',
  Deposited: 'bg-success/10 text-success',
  Withdrawn: 'bg-primary/10 text-primary',
};

export function ActivityPanel({ events, loading, refreshing, explorerUrl, onRefresh }: ActivityPanelProps) {
  return (
    <Card className="border-border bg-card shadow-[0_1px_2px_rgb(0_0_0/0.4)]">
      <CardHeader className="flex flex-row items-start justify-between gap-4 pb-4">
        <div>
          <CardTitle className="panel-title flex items-center gap-2 text-lg">
            <ReceiptText className="size-5 text-primary" />
            Activity
          </CardTitle>
          <CardDescription>Recent on-chain events, newest first.</CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={onRefresh} disabled={loading || refreshing}>
          <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-2.5">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-10 w-full rounded-lg" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <p className="rounded-lg bg-muted/60 px-4 py-6 text-center text-sm text-muted-foreground">
            No recent contract events detected in this block window.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[13px] text-muted-foreground">
                  <th className="pb-2 pr-4 font-medium">Event</th>
                  <th className="pb-2 pr-4 font-medium">Details</th>
                  <th className="pb-2 pr-4 font-medium">Block</th>
                  <th className="pb-2 font-medium">Tx hash</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => (
                  <tr key={ev.id} className="row-in border-b border-border/60 last:border-0">
                    <td className="py-2.5 pr-4">
                      <span
                        className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${
                          EVENT_STYLES[ev.eventName] ?? 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {ev.eventName}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 text-foreground">{ev.details}</td>
                    <td className="py-2.5 pr-4 font-mono text-[13px] tabular-nums text-muted-foreground">
                      {ev.blockNumber.toLocaleString('en-US')}
                    </td>
                    <td className="py-2.5">
                      <a
                        href={`${explorerUrl}/tx/${ev.transactionHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded font-mono text-[13px] text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {formatAddress(ev.transactionHash)}
                        <ExternalLink className="size-3" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
