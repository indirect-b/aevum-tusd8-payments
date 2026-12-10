// Hard safety gate — plain code, no model input. The network can never
// override it. Every decision carries the check values for the explanation.
import { fmtUsd8, type ChainState } from './contract.ts';

export type GateDecision = 'spend' | 'attempt-revert' | 'block';

export interface GateInput {
  state: ChainState;
  amount: bigint; // requested spend, base units
  recipient: string;
  expectRevert?: 'ExceedsDailyCap';
}

export interface GateResult {
  decision: GateDecision;
  blockReason?: string;
  blockCode?: string;
  amount: bigint; // amount to attempt (0 when blocked)
  checks: Record<string, string>;
}

const ZERO = '0x0000000000000000000000000000000000000000';

export function evaluateGate(inp: GateInput): GateResult {
  const s = inp.state;
  const checks: Record<string, string> = {
    paused: String(s.paused),
    revoked: String(s.revoked),
    expired: String(s.now > Number(s.expiry)),
    allowanceCap: fmtUsd8(s.cap),
    allowanceSpent: fmtUsd8(s.spent),
    allowanceRemaining: fmtUsd8(s.remaining),
    dailyCap: fmtUsd8(s.dailyCap),
    dailySpent24h: fmtUsd8(s.dailySpent24h),
    dailyRemaining: fmtUsd8(s.dailyRemaining),
    recipientAllowlisted: String(s.recipientAllowed),
    vaultSpendable: fmtUsd8(s.spendable),
    expiry: new Date(Number(s.expiry) * 1000).toISOString(),
  };
  const block = (code: string, reason: string): GateResult => ({
    decision: 'block',
    blockReason: reason,
    blockCode: code,
    amount: 0n,
    checks,
  });

  if (inp.amount <= 0n) return block('zero-amount', 'requested amount is zero');
  if (!inp.recipient || inp.recipient.toLowerCase() === ZERO)
    return block('invalid-recipient', 'recipient address is zero');
  if (s.paused) return block('paused', 'the wallet contract is paused by the owner');
  if (s.revoked) return block('revoked', 'the allowance was revoked by the owner');
  if (s.now > Number(s.expiry))
    return block('expired', `the allowance expired at ${checks.expiry}`);
  if (s.cap === 0n)
    return block('no-allowance', 'no allowance has been granted to this agent yet');
  if (!s.recipientAllowed)
    return block('recipient-not-allowed', `recipient ${inp.recipient} is not allowlisted for this agent`);
  if (inp.amount > s.remaining)
    return block(
      'exceeds-cap',
      `allowance remaining is ${fmtUsd8(s.remaining)} but ${fmtUsd8(inp.amount)} was requested`,
    );

  const overDaily = s.dailyCap > 0n && s.dailySpent24h + inp.amount > s.dailyCap;
  if (overDaily) {
    if (inp.expectRevert === 'ExceedsDailyCap') {
      // Deliberate demo case: attempt it on-chain so the contract reverts
      // with ExceedsDailyCap, recorded as the expected outcome.
      return { decision: 'attempt-revert', amount: inp.amount, checks };
    }
    return block(
      'exceeds-daily-cap',
      `daily cap remaining is ${fmtUsd8(s.dailyRemaining)} but ${fmtUsd8(inp.amount)} was requested ` +
        `(spent ${fmtUsd8(s.dailySpent24h)} in the last 24h, cap ${fmtUsd8(s.dailyCap)})`,
    );
  }

  if (inp.amount > s.spendable)
    return block(
      'insufficient-vault',
      `vault spendable balance is ${fmtUsd8(s.spendable)} but ${fmtUsd8(inp.amount)} was requested`,
    );

  return { decision: 'spend', amount: inp.amount, checks };
}
