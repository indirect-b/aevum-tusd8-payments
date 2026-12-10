import { Menu, Wallet, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { SoundToggle } from '@/components/SoundToggle';
import { ThemeToggle } from '@/components/site/ThemeToggle';

export type SiteView = 'home' | 'about' | 'how' | 'verify' | 'faq' | 'app';

type SiteTopBarProps = {
  view: SiteView;
  onNavigate: (view: SiteView) => void;
  onLaunch: () => void;
  soundOn: boolean;
  onToggleSound: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
};

const NAV: { view: SiteView; label: string }[] = [
  { view: 'how', label: 'How it works' },
  { view: 'verify', label: 'Verify' },
  { view: 'about', label: 'About' },
  { view: 'faq', label: 'FAQ' },
];

export function SiteTopBar({ view, onNavigate, onLaunch, soundOn, onToggleSound, theme, onToggleTheme }: SiteTopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const go = (v: SiteView) => {
    setMenuOpen(false);
    onNavigate(v);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
        <button
          type="button"
          onClick={() => go('home')}
          className="flex shrink-0 items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          aria-label="Allowance Wallet — home"
        >
          <span className="flex size-9 items-center justify-center bg-primary text-primary-foreground">
            <Wallet className="size-5" strokeWidth={2} />
          </span>
          <span className="text-left leading-tight">
            <span className="block whitespace-nowrap text-[15px] font-semibold tracking-tight text-foreground">
              Allowance Wallet
            </span>
            <span className="hidden text-xs text-muted-foreground sm:block">Aevum Testnet · tUSD8</span>
          </span>
        </button>

        <nav className="hidden items-center gap-1 md:flex" aria-label="Site">
          {NAV.map((item) => (
            <button
              key={item.view}
              type="button"
              onClick={() => go(item.view)}
              aria-current={view === item.view ? 'page' : undefined}
              className={`rounded-md px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                view === item.view
                  ? 'bg-muted font-medium text-foreground'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          <SoundToggle on={soundOn} onToggle={onToggleSound} />
          <Button size="sm" onClick={onLaunch}>
            Launch<span className="hidden sm:inline"> app</span>
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="md:hidden"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          >
            {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </Button>
        </div>
      </div>

      {menuOpen && (
        <nav className="border-t border-border bg-background px-4 py-2 md:hidden" aria-label="Site mobile">
          {NAV.map((item) => (
            <button
              key={item.view}
              type="button"
              onClick={() => go(item.view)}
              aria-current={view === item.view ? 'page' : undefined}
              className={`block w-full rounded-md px-3 py-2.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                view === item.view
                  ? 'bg-muted font-medium text-foreground'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      )}
    </header>
  );
}
