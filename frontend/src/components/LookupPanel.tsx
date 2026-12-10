import { useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatToken, formatDate } from '@/lib/format';
import { allowanceState, type AllowanceData } from '@/types';
import { ethers } from 'ethers';

type LookupPanelProps = {
  tokenDecimals: number;
  tokenSymbol: string;
  onLookup: (address: string) => Promise<AllowanceData>;
};

export function LookupPanel({ tokenDecimals, tokenSymbol, onLookup }: LookupPanelProps) {
  const [address, setAddress] = useState('');
  const [result, setResult] = useState<AllowanceData | null>(null);
  const [lookedUp, setLookedUp] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!ethers.isAddress(address.trim())) {
      setError('Enter a valid address.');
      return;
    }
    setError(null);
    setLooking(true);
    try {
      const data = await onLookup(address.trim());
      setResult(data);
      setLookedUp(address.trim());
    } catch (e) {
      console.error('Lookup failed:', e);
      setError('Could not read the contract — check the address and your network, then try again.');
      setResult(null);
    } finally {
      setLooking(false);
    }
  };

  const state = result ? allowanceState(result) : 'None';

  return (
    <Card className="border-border bg-card shadow-[0_1px_2px_rgb(0_0_0/0.4)]">
      <CardHeader className="pb-4">
        <CardTitle className="panel-title flex items-center gap-2 text-lg">
          <Search className="size-5 text-primary" />
          Look up an allowance
        </CardTitle>
        <CardDescription>Check any agent address against the contract.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <Input
            placeholder="Agent address 0x…"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
            }}
            disabled={looking}
            className="flex-1 font-mono text-[13px]"
            aria-label="Agent address to look up"
          />
          <Button onClick={() => void submit()} disabled={looking}>
            {looking && <Loader2 className="size-4 animate-spin" />}
            Look up
          </Button>
        </div>
        {error && <p className="text-[13px] text-destructive">{error}</p>}

        {result && lookedUp && (
          <div className="border border-border bg-muted/40 p-4">
            <p className="font-mono text-xs text-muted-foreground">{lookedUp}</p>
            <dl className="mt-3 space-y-2">
              {(
                [
                  ['Cap', `${formatToken(result.cap, tokenDecimals)} ${tokenSymbol}`],
                  ['Spent', `${formatToken(result.spent, tokenDecimals)} ${tokenSymbol}`],
                  ['Remaining', `${formatToken(result.remaining, tokenDecimals)} ${tokenSymbol}`],
                  ['Expires', formatDate(result.expiry)],
                ] as Array<[string, string]>
              ).map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-4 text-sm">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium tabular-nums text-foreground">{value}</dd>
                </div>
              ))}
              <div className="flex items-center justify-between gap-4 text-sm">
                <dt className="text-muted-foreground">State</dt>
                <dd>
                  {state === 'Active' ? (
                    <Badge className="bg-success/10 text-success hover:bg-success/10">Valid</Badge>
                  ) : state === 'Expired' ? (
                    <Badge className="bg-primary/10 text-primary hover:bg-primary/10">Expired</Badge>
                  ) : state === 'Revoked' ? (
                    <Badge className="bg-destructive/10 text-destructive hover:bg-destructive/10">Revoked</Badge>
                  ) : (
                    <Badge variant="secondary">No allowance</Badge>
                  )}
                </dd>
              </div>
            </dl>
          </div>
        )}

        {!result && !error && (
          <p className="text-[13px] text-muted-foreground">
            Enter an agent address to see its cap, spending, remaining balance and expiry.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
