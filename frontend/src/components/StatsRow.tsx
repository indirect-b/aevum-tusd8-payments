import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { AnimatedNumber } from '@/components/AnimatedNumber';
import { formatDate } from '@/lib/format';
import { allowanceState, type AllowanceData } from '@/types';

type StatsRowProps = {
  connected: boolean;
  allowance: AllowanceData | null;
  tokenDecimals: number;
  tokenSymbol: string;
  loading: boolean;
};

function StatCard({
  label,
  children,
  sub,
}: {
  label: string;
  children: React.ReactNode;
  sub: React.ReactNode;
}) {
  return (
    <Card className="card-lift border-border bg-card p-5 shadow-[0_1px_2px_rgb(0_0_0/0.4)]">
      <p className="text-[13px] font-medium text-muted-foreground">{label}</p>
      <p className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground tabular-nums">
        {children}
      </p>
      <div className="mt-1 text-[13px] text-muted-foreground">{sub}</div>
    </Card>
  );
}

export function StatsRow({ connected, allowance, tokenDecimals, tokenSymbol, loading }: StatsRowProps) {
  const state = allowanceState(allowance);
  const cap = allowance?.cap ?? 0n;
  const spent = allowance?.spent ?? 0n;
  const remaining = allowance?.remaining ?? 0n;
  const usedPct = cap > 0n ? Math.min(100, Number((spent * 100n) / cap)) : 0;

  const badge =
    state === 'Active' ? (
      <Badge className="bg-success/10 text-success hover:bg-success/10">Active</Badge>
    ) : state === 'Expired' ? (
      <Badge className="bg-primary/10 text-primary hover:bg-primary/10">Expired</Badge>
    ) : state === 'Revoked' ? (
      <Badge className="bg-destructive/10 text-destructive hover:bg-destructive/10">Revoked</Badge>
    ) : (
      <Badge variant="secondary">No allowance</Badge>
    );

  if (loading) {
    return (
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="border-border bg-card p-5">
            <div className="h-4 w-20 animate-pulse rounded bg-muted" />
            <div className="mt-3 h-8 w-28 animate-pulse rounded bg-muted" />
            <div className="mt-2 h-4 w-24 animate-pulse rounded bg-muted" />
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard label="Allowance cap" sub={connected ? `Granted to your address` : 'Connect to see yours'}>
        {connected ? (
          <>
            <AnimatedNumber value={Number(cap) / 10 ** tokenDecimals} decimals={2} />{' '}
            <span className="text-base font-medium text-muted-foreground">{tokenSymbol}</span>
          </>
        ) : (
          '—'
        )}
      </StatCard>

      <StatCard label="Spent" sub={connected && cap > 0n ? `${usedPct}% of the cap used` : 'Nothing spent yet'}>
        {connected ? (
          <>
            <AnimatedNumber value={Number(spent) / 10 ** tokenDecimals} decimals={2} />{' '}
            <span className="text-base font-medium text-muted-foreground">{tokenSymbol}</span>
          </>
        ) : (
          '—'
        )}
      </StatCard>

      <StatCard
        label="Remaining"
        sub={
          connected && cap > 0n ? (
            <span className="block">
              <span
                className="mt-2 block h-1.5 w-full overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-valuenow={usedPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Allowance used"
              >
                <span
                  className="usage-fill block h-full rounded-full bg-primary"
                  style={{ width: `${usedPct}%` }}
                />
              </span>
            </span>
          ) : (
            'No active allowance'
          )
        }
      >
        {connected ? (
          <>
            <AnimatedNumber value={Number(remaining) / 10 ** tokenDecimals} decimals={2} />{' '}
            <span className="text-base font-medium text-muted-foreground">{tokenSymbol}</span>
          </>
        ) : (
          '—'
        )}
      </StatCard>

      <StatCard label="Status" sub={connected && allowance ? `Expires ${formatDate(allowance.expiry)}` : '—'}>
        {connected ? badge : '—'}
      </StatCard>
    </div>
  );
}
