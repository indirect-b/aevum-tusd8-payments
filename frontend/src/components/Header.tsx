import { Home, Wallet, ArrowLeftRight, LogOut, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { SoundToggle } from '@/components/SoundToggle';
import { formatAddress } from '@/lib/format';

type HeaderProps = {
  account: string | null;
  nativeBalance: string;
  wrongNetwork: boolean;
  connecting: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onSwitchWallet: () => void;
  onSwitchNetwork: () => void;
  onHome?: () => void;
  soundOn: boolean;
  onToggleSound: () => void;
};

export function Header({
  account,
  nativeBalance,
  wrongNetwork,
  connecting,
  onConnect,
  onDisconnect,
  onSwitchWallet,
  onSwitchNetwork,
  onHome,
  soundOn,
  onToggleSound,
}: HeaderProps) {
  return (
    <header className="border-b border-border bg-background/85 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center bg-primary text-primary-foreground">
            <Wallet className="size-5" strokeWidth={2} />
          </span>
          <span className="leading-tight">
            <span className="block text-[15px] font-semibold tracking-tight text-foreground">
              Allowance Wallet
            </span>
            <span className="block text-xs text-muted-foreground">Aevum Testnet · tUSD8</span>
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <SoundToggle on={soundOn} onToggle={onToggleSound} />
          {onHome && (
            <Button variant="ghost" size="sm" onClick={onHome}>
              <Home className="size-3.5" />
              Home
            </Button>
          )}
          {wrongNetwork && account && (
            <Button variant="outline" size="sm" onClick={onSwitchNetwork} className="border-primary/40 text-primary hover:bg-primary/10 hover:text-primary">
              <ArrowLeftRight className="size-3.5" />
              Switch to Aevum
            </Button>
          )}
          {account ? (
            <>
              <div className="flex items-center gap-2.5 rounded-full border border-border bg-card py-1.5 pl-2.5 pr-3">
                <span className="size-2 rounded-full bg-success" aria-hidden="true" />
                <span className="font-mono text-[13px] font-medium text-foreground">
                  {formatAddress(account)}
                </span>
                <span className="hidden text-[13px] tabular-nums text-muted-foreground sm:inline">
                  {nativeBalance} tQDAY
                </span>
              </div>
              <Button variant="ghost" size="sm" onClick={onSwitchWallet} disabled={connecting} aria-label="Switch wallet">
                <Users className="size-3.5" />
                <span className="hidden lg:inline">Switch wallet</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={onDisconnect}
                disabled={connecting}
                aria-label="Disconnect wallet"
                className="text-muted-foreground hover:text-destructive"
              >
                <LogOut className="size-3.5" />
                <span className="hidden lg:inline">Disconnect</span>
              </Button>
            </>
          ) : (
            <Button onClick={onConnect} disabled={connecting} size="sm">
              {connecting ? 'Connecting…' : 'Connect Wallet'}
            </Button>
          )}
          <Badge variant="secondary" className="hidden bg-success/10 text-success hover:bg-success/10 md:inline-flex">
            Testnet
          </Badge>
        </div>
      </div>
    </header>
  );
}
