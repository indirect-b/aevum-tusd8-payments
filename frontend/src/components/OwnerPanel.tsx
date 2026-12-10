import { useState } from 'react';
import { Loader2, ArrowDownToLine, KeyRound, Ban, ArrowUpFromLine } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ethers } from 'ethers';

export const EXPIRY_CHOICES = [
  { label: '1 hour', seconds: 3600 },
  { label: '1 day', seconds: 86400 },
  { label: '7 days', seconds: 604800 },
];

type OwnerPanelProps = {
  tokenSymbol: string;
  disabled: boolean;
  onDeposit: (amount: string) => Promise<boolean>;
  onSetAllowance: (agent: string, cap: string, expirySeconds: number) => Promise<boolean>;
  onRevoke: (agent: string) => Promise<boolean>;
  onWithdraw: (amount: string) => Promise<boolean>;
};

function FieldError({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="text-[13px] text-destructive">{message}</p>;
}

export function OwnerPanel({ tokenSymbol, disabled, onDeposit, onSetAllowance, onRevoke, onWithdraw }: OwnerPanelProps) {
  const [depositAmount, setDepositAmount] = useState('');
  const [depositing, setDepositing] = useState(false);
  const [depositError, setDepositError] = useState<string | null>(null);

  const [agent, setAgent] = useState('');
  const [cap, setCap] = useState('');
  const [expiry, setExpiry] = useState(String(EXPIRY_CHOICES[1].seconds));
  const [setting, setSetting] = useState(false);
  const [setError, setSetError] = useState<string | null>(null);

  const [revokeAgent, setRevokeAgent] = useState('');
  const [revoking, setRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);

  const submitDeposit = async () => {
    if (!depositAmount.trim()) return setDepositError('Enter an amount.');
    setDepositError(null);
    setDepositing(true);
    try {
      const ok = await onDeposit(depositAmount);
      if (ok) setDepositAmount('');
    } catch (e) {
      setDepositError(e instanceof Error ? e.message : 'Deposit failed.');
    } finally {
      setDepositing(false);
    }
  };

  const submitSetAllowance = async () => {
    if (!ethers.isAddress(agent.trim())) return setSetError('Enter a valid agent address.');
    if (!cap.trim()) return setSetError('Enter a cap amount.');
    setSetError(null);
    setSetting(true);
    try {
      const ok = await onSetAllowance(agent.trim(), cap, Number(expiry));
      if (ok) {
        setAgent('');
        setCap('');
      }
    } catch (e) {
      setSetError(e instanceof Error ? e.message : 'Setting the allowance failed.');
    } finally {
      setSetting(false);
    }
  };

  const submitRevoke = async () => {
    if (!ethers.isAddress(revokeAgent.trim())) return setRevokeError('Enter a valid agent address.');
    setRevokeError(null);
    setRevoking(true);
    try {
      const ok = await onRevoke(revokeAgent.trim());
      if (ok) setRevokeAgent('');
    } catch (e) {
      setRevokeError(e instanceof Error ? e.message : 'Revoking failed.');
    } finally {
      setRevoking(false);
    }
  };

  const submitWithdraw = async () => {
    if (!withdrawAmount.trim()) return setWithdrawError('Enter an amount.');
    setWithdrawError(null);
    setWithdrawing(true);
    try {
      const ok = await onWithdraw(withdrawAmount);
      if (ok) setWithdrawAmount('');
    } catch (e) {
      setWithdrawError(e instanceof Error ? e.message : 'Withdraw failed.');
    } finally {
      setWithdrawing(false);
    }
  };

  return (
    <Card className="border-border bg-card shadow-[0_1px_2px_rgb(0_0_0/0.4)]">
      <CardHeader className="pb-4">
        <CardTitle className="panel-title text-lg">Owner panel</CardTitle>
        <CardDescription>Deposit funds and manage what your agents may spend.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Deposit */}
        <section aria-label="Deposit">
          <h3 className="flex items-center gap-2 text-sm font-medium text-foreground">
            <ArrowDownToLine className="size-4 text-primary" />
            Deposit
          </h3>
          <div className="mt-3 flex gap-2">
            <div className="relative flex-1">
              <Input
                inputMode="decimal"
                placeholder="0.00"
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
                disabled={disabled || depositing}
                aria-label={`Deposit amount in ${tokenSymbol}`}
              />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[13px] text-muted-foreground">
                {tokenSymbol}
              </span>
            </div>
            <Button onClick={submitDeposit} disabled={disabled || depositing}>
              {depositing && <Loader2 className="size-4 animate-spin" />}
              Approve &amp; Deposit
            </Button>
          </div>
          <p className="mt-2 text-[13px] text-muted-foreground">
            Approves the contract to pull {tokenSymbol} first, then deposits it into the vault.
          </p>
          <FieldError message={depositError} />
        </section>

        <Separator />

        {/* Set allowance */}
        <section aria-label="Set allowance">
          <h3 className="flex items-center gap-2 text-sm font-medium text-foreground">
            <KeyRound className="size-4 text-primary" />
            Set allowance
          </h3>
          <div className="mt-3 space-y-2.5">
            <div className="space-y-1.5">
              <Label htmlFor="allowance-agent">Agent address</Label>
              <Input
                id="allowance-agent"
                placeholder="0x…"
                value={agent}
                onChange={(e) => setAgent(e.target.value)}
                disabled={disabled || setting}
                className="font-mono text-[13px]"
              />
            </div>
            <div className="flex gap-2">
              <div className="relative flex-1 space-y-1.5">
                <Label htmlFor="allowance-cap">Cap</Label>
                <div className="relative">
                  <Input
                    id="allowance-cap"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={cap}
                    onChange={(e) => setCap(e.target.value)}
                    disabled={disabled || setting}
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[13px] text-muted-foreground">
                    {tokenSymbol}
                  </span>
                </div>
              </div>
              <div className="w-36 space-y-1.5">
                <Label htmlFor="allowance-expiry">Expires in</Label>
                <Select value={expiry} onValueChange={(v) => { if (v) setExpiry(v); }} disabled={disabled || setting}>
                  <SelectTrigger id="allowance-expiry">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EXPIRY_CHOICES.map((c) => (
                      <SelectItem key={c.seconds} value={String(c.seconds)}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <Button onClick={submitSetAllowance} disabled={disabled || setting} className="w-full">
              {setting && <Loader2 className="size-4 animate-spin" />}
              Set allowance
            </Button>
            <FieldError message={setError} />
          </div>
        </section>

        <Separator />

        {/* Revoke */}
        <section aria-label="Revoke allowance">
          <h3 className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Ban className="size-4 text-destructive" />
            Revoke
          </h3>
          <div className="mt-3 flex gap-2">
            <Input
              placeholder="Agent address 0x…"
              value={revokeAgent}
              onChange={(e) => setRevokeAgent(e.target.value)}
              disabled={disabled || revoking}
              className="flex-1 font-mono text-[13px]"
              aria-label="Agent address to revoke"
            />
            <Button variant="destructive" onClick={submitRevoke} disabled={disabled || revoking}>
              {revoking && <Loader2 className="size-4 animate-spin" />}
              Revoke
            </Button>
          </div>
          <FieldError message={revokeError} />
        </section>

        <Separator />

        {/* Withdraw */}
        <section aria-label="Withdraw">
          <h3 className="flex items-center gap-2 text-sm font-medium text-foreground">
            <ArrowUpFromLine className="size-4 text-primary" />
            Withdraw
          </h3>
          <div className="mt-3 flex gap-2">
            <div className="relative flex-1">
              <Input
                inputMode="decimal"
                placeholder="0.00"
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                disabled={disabled || withdrawing}
                aria-label={`Withdraw amount in ${tokenSymbol}`}
              />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[13px] text-muted-foreground">
                {tokenSymbol}
              </span>
            </div>
            <Button variant="outline" onClick={submitWithdraw} disabled={disabled || withdrawing}>
              {withdrawing && <Loader2 className="size-4 animate-spin" />}
              Withdraw
            </Button>
          </div>
          <FieldError message={withdrawError} />
        </section>
      </CardContent>
    </Card>
  );
}
