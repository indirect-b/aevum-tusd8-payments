import { ExternalLink } from 'lucide-react';
import { DEPLOY_BLOCK, DEPLOY_DATE, DEPLOY_TX } from './siteData';

type RunRow = {
  n: string;
  name: string;
  detail: string;
  tx: string | null;
  block: string;
  status: 'confirmed' | 'awaiting';
};

/**
 * The live run — the Vault Record. The deploy row is real; the
 * smoke-test rows are honest "awaiting" placeholders that fill in with
 * real hashes as each step confirms. Nothing here is simulated.
 */
const ROWS: RunRow[] = [
  {
    n: '01',
    name: 'Deploy',
    detail: `AgentAllowanceWallet deployed · ${DEPLOY_DATE}`,
    tx: DEPLOY_TX,
    block: String(DEPLOY_BLOCK),
    status: 'confirmed',
  },
  {
    n: '02',
    name: 'Deposit 2 tUSD8',
    detail: 'Owner funds the vault — smoke test, step 1',
    tx: null,
    block: '—',
    status: 'awaiting',
  },
  {
    n: '03',
    name: 'Set allowance',
    detail: 'Cap 1 tUSD8 · expiry 1 day — smoke test, step 2',
    tx: null,
    block: '—',
    status: 'awaiting',
  },
  {
    n: '04',
    name: 'Spend 0.5 tUSD8',
    detail: 'Agent pays inside the cap — smoke test, step 3',
    tx: null,
    block: '—',
    status: 'awaiting',
  },
  {
    n: '05',
    name: 'Revoke allowance',
    detail: 'Owner cuts the agent off — smoke test, step 4',
    tx: null,
    block: '—',
    status: 'awaiting',
  },
  {
    n: '06',
    name: 'Withdraw remaining',
    detail: 'Owner pulls the rest out of the vault — smoke test, step 5',
    tx: null,
    block: '—',
    status: 'awaiting',
  },
];

type RunSheetProps = {
  explorerUrl: string;
};

export function RunSheet({ explorerUrl }: RunSheetProps) {
  return (
    <section id="live-run" className="mx-auto max-w-6xl scroll-mt-24 px-4 pb-16 sm:px-6">
      <h2 className="text-3xl font-semibold tracking-tight text-foreground" data-reveal>
        Live run.
      </h2>
      <p className="mt-2 max-w-xl text-base leading-relaxed text-muted-foreground" data-reveal>
        Real events from the deployed contract. The smoke test fills in the rows
        below as each step confirms — nothing here is simulated.
      </p>

      <div className="run-sheet mt-8 overflow-hidden" data-reveal>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-6 py-4 sm:px-7">
          <p className="flex items-center gap-2.5 font-mono text-xs font-medium uppercase tracking-wider text-primary">
            <span className="live-dot" aria-hidden="true" />
            Live run
          </p>
          <p className="font-mono text-xs text-muted-foreground">Aevum Testnet · 44005</p>
        </div>

        <ul className="px-6 sm:px-7">
          {ROWS.map((row) => (
            <li
              key={row.n}
              className="flex flex-col gap-1.5 border-t border-border py-4 first:border-t-0 sm:flex-row sm:items-center sm:gap-4"
            >
              <span className="hidden font-mono text-xs text-muted-foreground sm:block">{row.n}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-foreground">{row.name}</span>
                <span className="mt-0.5 block text-[13px] text-muted-foreground">{row.detail}</span>
              </span>
              {row.tx ? (
                <a
                  href={`${explorerUrl}/tx/${row.tx}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[13px] text-primary transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {row.tx.slice(0, 8)}…{row.tx.slice(-6)}
                  <ExternalLink className="size-3.5 shrink-0" />
                </a>
              ) : (
                <span className="font-mono text-[13px] text-muted-foreground">Awaiting smoke test</span>
              )}
              <span className="hidden w-20 text-right font-mono text-[13px] text-muted-foreground tabular-nums sm:block">
                {row.block === '—' ? '—' : `#${row.block}`}
              </span>
              {row.status === 'confirmed' ? (
                <span className="w-fit rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-wide text-primary">
                  Confirmed
                </span>
              ) : (
                <span className="w-fit rounded-full border border-dashed border-border px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Awaiting
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>

      <p className="mt-4 text-[13px] leading-relaxed text-muted-foreground">
        The smoke test runs against the live contract. Each step above links to
        its real explorer transaction once it confirms.
      </p>
    </section>
  );
}
