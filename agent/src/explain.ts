// Every action or refusal carries a plain-English explanation of what was
// done and why. English — the demo and the judges are English-facing.
import { fmtUsd8, shortAddr, type ChainState } from './contract.ts';

export interface SpendFacts {
  amount: bigint;
  recipient: string;
  purpose: string;
  txHash?: string;
  nnFraction?: number;
  mode?: string;
  state: ChainState;
}

export function spendExplanation(f: SpendFacts): string {
  const base =
    `Spent ${fmtUsd8(f.amount)} to ${shortAddr(f.recipient)} for "${f.purpose}": ` +
    `allowance remaining ${fmtUsd8(f.state.remaining)}, ` +
    `daily remaining ${fmtUsd8(f.state.dailyRemaining)}, ` +
    `recipient allowlisted, not paused, not expired.`;
  const nn =
    f.nnFraction !== undefined
      ? ` NN proposed ${(f.nnFraction * 100).toFixed(0)}% of the remaining task budget this tick` +
        (f.mode === 'exact' ? ' (exact-mode task: spent the requested amount).' : '.')
      : '';
  const tx = f.txHash ? ` Tx ${f.txHash}.` : '';
  return base + nn + tx;
}

export function revertExplanation(f: SpendFacts & { revertName: string }): string {
  return (
    `Attempted to spend ${fmtUsd8(f.amount)} to ${shortAddr(f.recipient)} for "${f.purpose}" ` +
    `and the contract reverted with ${f.revertName} (expected demo outcome): ` +
    `daily spent ${fmtUsd8(f.state.dailySpent24h)} in the last 24h, ` +
    `daily cap ${fmtUsd8(f.state.dailyCap)}, requested ${fmtUsd8(f.amount)}.` +
    (f.txHash ? ` Tx ${f.txHash}.` : '')
  );
}

export function refusalExplanation(
  amount: bigint,
  recipient: string,
  purpose: string,
  blockReason: string,
): string {
  return `Did not spend ${fmtUsd8(amount)} to ${shortAddr(recipient)} for "${purpose}": ${blockReason}.`;
}

export function cycleIdleExplanation(reason: string): string {
  return `Tick: nothing spent — ${reason}.`;
}

export interface StatusFacts {
  paused: boolean;
  revoked: boolean;
  expired: boolean;
  cap: bigint;
  remaining: bigint;
  dailyRemaining: bigint;
  dailyCap: bigint;
  queueLength: number;
  lastCycleAt: string | null;
  lastCycleExplanation: string | null;
}

/** /status summary: state + what happens next, in 2–4 sentences. */
export function statusSummary(f: StatusFacts): string {
  const parts: string[] = [];
  if (f.paused) {
    parts.push(
      `The wallet is paused by the owner, so the agent will not spend anything until it is unpaused.`,
    );
  } else if (f.revoked) {
    parts.push(`The allowance was revoked by the owner, so the agent cannot spend.`);
  } else if (f.expired) {
    parts.push(`The allowance has expired, so the agent cannot spend until the owner grants a new one.`);
  } else if (f.cap === 0n) {
    parts.push(
      `No allowance has been granted to this agent yet, so the agent cannot spend. ` +
        `The owner must grant an allowance first.`,
    );
  } else {
    parts.push(
      `Ready to spend: allowance remaining ${fmtUsd8(f.remaining)} of ${fmtUsd8(f.cap)}, ` +
        `daily remaining ${fmtUsd8(f.dailyRemaining)} of ${fmtUsd8(f.dailyCap)}.`,
    );
  }
  if (f.queueLength > 0) {
    parts.push(
      `${f.queueLength} spend task${f.queueLength === 1 ? ' is' : 's are'} queued; ` +
        `the next tick will spend the oldest one, sized by the network and capped by the hard limits.`,
    );
  } else if (!f.paused && !f.revoked && !f.expired && f.cap > 0n) {
    parts.push(`No tasks are queued, so the next tick will do nothing.`);
  }
  if (f.lastCycleExplanation) parts.push(`Last tick: ${f.lastCycleExplanation}`);
  void f.lastCycleAt;
  return parts.join(' ');
}

/** What the next tick would (or wouldn't) do, and why. */
export function nextAction(f: StatusFacts): string {
  if (f.paused) return 'Would not spend: wallet is paused.';
  if (f.revoked) return 'Would not spend: allowance revoked.';
  if (f.expired) return 'Would not spend: allowance expired.';
  if (f.cap === 0n) return 'Would not spend: no allowance granted yet.';
  if (f.queueLength === 0) return 'Would not spend: no queued tasks.';
  return (
    `Would spend the oldest queued task, up to ${fmtUsd8(f.remaining)} allowance remaining ` +
    `and ${fmtUsd8(f.dailyRemaining)} daily remaining.`
  );
}
