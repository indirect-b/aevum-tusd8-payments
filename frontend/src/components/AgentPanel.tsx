import { useState } from 'react';
import { Loader2, Send, Wallet } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { formatToken, formatDate } from '@/lib/format';
import { allowanceState, type AllowanceData } from '@/types';
import { ethers } from 'ethers';

type AgentPanelProps = {
  connected: boolean;
  disabled: boolean;
  allowance: AllowanceData | null;
  tokenDecimals: number;
  tokenSymbol: string;
  onSpend: (to: string, amount: string) => Promise<boolean>;
};

function AllowanceRows({
  allowance,
  tokenDecimals,
  tokenSymbol,
}: {
  allowance: AllowanceData;
  tokenDecimals: number;
  tokenSymbol: string;
}) {
  const state = allowanceState(allowance);
  const rows: Array<[string, React.ReactNode]> = [
    ['Cap', `${formatToken(allowance.cap, tokenDecimals)} ${tokenSymbol}`],
    ['Spent', `${formatToken(allowance.spent, tokenDecimals)} ${tokenSymbol}`],
    ['Remaining', `${formatToken(allowance.remaining, tokenDecimals)} ${tokenSymbol}`],
    ['Expires', formatDate(allowance.expiry)],
    [
      'Status',
      state === 'Active' ? (
        <Badge className="bg-success/10 text-success hover:bg-success/10">Active</Badge>
      ) : state === 'Expired' ? (
        <Badge className="bg-primary/10 text-primary hover:bg-primary/10">Expired</Badge>
      ) : state === 'Revoked' ? (
        <Badge className="bg-destructive/10 text-destructive hover:bg-destructive/10">Revoked</Badge>
      ) : (
        <Badge variant="secondary">No allowance</Badge>
      ),
    ],
  ];
  return (
    <dl className="space-y-2.5">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-center justify-between gap-4 text-sm">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-medium tabular-nums text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AgentPanel({ connected, disabled, allowance, tokenDecimals, tokenSymbol, onSpend }: AgentPanelProps) {
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [spending, setSpending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitSpend = async () => {
    if (!ethers.isAddress(recipient.trim())) return setError('Enter a valid recipient address.');
    if (!amount.trim()) return setError('Enter an amount.');
    setError(null);
    setSpending(true);
    try {
      const ok = await onSpend(recipient.trim(), amount);
      if (ok) {
        setRecipient('');
        setAmount('');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Payment failed.');
    } finally {
      setSpending(false);
    }
  };

  return (
    <Card className="border-border bg-card shadow-[0_1px_2px_rgb(0_0_0/0.4)]">
      <CardHeader className="pb-4">
        <CardTitle className="panel-title flex items-center gap-2 text-lg">
          <Wallet className="size-5 text-primary" />
          Agent panel
        </CardTitle>
        <CardDescription>Spend from your allowance, within the cap and before expiry.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <section aria-label="My allowance">
          <h3 className="text-sm font-medium text-foreground">My allowance</h3>
          <div className="mt-3">
            {!connected ? (
              <p className="rounded-lg bg-muted/60 px-3 py-2.5 text-[13px] text-muted-foreground">
                Connect your wallet to see your allowance.
              </p>
            ) : !allowance || allowance.cap === 0n ? (
              <p className="rounded-lg bg-muted/60 px-3 py-2.5 text-[13px] text-muted-foreground">
                No allowance yet — ask the owner to grant one for your address.
              </p>
            ) : (
              <AllowanceRows allowance={allowance} tokenDecimals={tokenDecimals} tokenSymbol={tokenSymbol} />
            )}
          </div>
        </section>

        <Separator />

        <section aria-label="Spend">
          <h3 className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Send className="size-4 text-primary" />
            Spend
          </h3>
          <div className="mt-3 space-y-2.5">
            <div className="space-y-1.5">
              <Label htmlFor="spend-to">Recipient</Label>
              <Input
                id="spend-to"
                placeholder="0x…"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                disabled={disabled || spending}
                className="font-mono text-[13px]"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="spend-amount">Amount</Label>
              <div className="relative">
                <Input
                  id="spend-amount"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  disabled={disabled || spending}
                />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[13px] text-muted-foreground">
                  {tokenSymbol}
                </span>
              </div>
            </div>
            <Button onClick={submitSpend} disabled={disabled || spending} className="w-full">
              {spending && <Loader2 className="size-4 animate-spin" />}
              Pay
            </Button>
            {error && <p className="text-[13px] text-destructive">{error}</p>}
          </div>
        </section>
      </CardContent>
    </Card>
  );
}
