import { Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DORAHACKS_URL, QDAY_URL, REPO_URL } from './siteData';
import type { SiteView } from './SiteTopBar';

type SiteFooterProps = {
  explorerUrl: string;
  contractAddress: string;
  onNavigate: (view: SiteView) => void;
};

/** A live, ticking clock — the footer is alive, and the time is real. */
function TickingTime() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return (
    <span className="font-mono tabular-nums text-foreground">
      {hh}:{mm}:{ss}
    </span>
  );
}

export function SiteFooter({ explorerUrl, contractAddress, onNavigate }: SiteFooterProps) {
  const pages: { view: SiteView; label: string }[] = [
    { view: 'home', label: 'Home' },
    { view: 'how', label: 'How it works' },
    { view: 'verify', label: 'Verify' },
    { view: 'about', label: 'About' },
    { view: 'faq', label: 'FAQ' },
  ];

  return (
    <footer className="border-t border-border bg-background">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between">
          <div className="max-w-sm">
            <div className="flex items-center gap-3">
              <span className="flex size-9 items-center justify-center bg-primary text-primary-foreground">
                <Wallet className="size-5" strokeWidth={2} />
              </span>
              <span className="text-[15px] font-semibold tracking-tight text-foreground">
                Allowance Wallet
              </span>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Give the agent a budget, not the wallet. Built for the Aevum Builder
              Challenge #1 on the QDay testnet.
            </p>
            <p className="mt-4 text-[13px] text-muted-foreground">
              Time on Aevum <TickingTime /> · Chain 44005 · tUSD8 is play money
            </p>
          </div>

          <div className="flex gap-12">
            <div>
              <p className="text-sm font-medium text-foreground">Site</p>
              <ul className="mt-3 space-y-2">
                {pages.map((page) => (
                  <li key={page.view}>
                    <button
                      type="button"
                      onClick={() => onNavigate(page.view)}
                      className="text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      {page.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">Outside</p>
              <ul className="mt-3 space-y-2">
                <li>
                  <a
                    href={REPO_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    GitHub repository
                  </a>
                </li>
                <li>
                  <a
                    href={`${explorerUrl}/address/${contractAddress}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    Contract on explorer
                  </a>
                </li>
                <li>
                  <a
                    href={DORAHACKS_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    DoraHacks challenge
                  </a>
                </li>
                <li>
                  <a
                    href={QDAY_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    QDay
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </div>

        <p className="mt-8 border-t border-border pt-5 text-[13px] leading-relaxed text-muted-foreground">
          Testnet only — tUSD8 is play money with no real value. All data on this
          page is read from the live chain or the deployed contract.
        </p>
      </div>
    </footer>
  );
}
