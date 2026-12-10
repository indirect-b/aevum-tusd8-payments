// The hard safety gate (src/gates.ts) — pure, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateGate } from '../src/gates.ts';

const RECIPIENT = '0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34';
const NOW = Math.floor(Date.now() / 1000);

function state(over = {}) {
  return {
    now: NOW,
    paused: false,
    version: '3.0.0',
    owner: '0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34',
    cap: 1_000_000n,
    spent: 0n,
    remaining: 1_000_000n,
    expiry: BigInt(NOW + 3600),
    revoked: false,
    dailyCap: 500_000n,
    dailySpent24h: 0n,
    dailyRemaining: 500_000n,
    recipientAllowed: true,
    spendable: 2_000_000n,
    walletBalance: 2_000_000n,
    ...over,
  };
}

test('gate: valid spend passes', () => {
  const r = evaluateGate({ state: state(), amount: 100_000n, recipient: RECIPIENT });
  assert.equal(r.decision, 'spend');
  assert.equal(r.amount, 100_000n);
});

test('gate: paused / revoked / expired / no-allowance block', () => {
  for (const [over, code] of [
    [{ paused: true }, 'paused'],
    [{ revoked: true }, 'revoked'],
    [{ expiry: BigInt(NOW - 1) }, 'expired'],
    [{ cap: 0n, remaining: 0n }, 'no-allowance'],
  ]) {
    const r = evaluateGate({ state: state(over), amount: 100_000n, recipient: RECIPIENT });
    assert.equal(r.decision, 'block', `case ${code}`);
    assert.equal(r.blockCode, code);
    assert.ok(r.blockReason.length > 0);
  }
});

test('gate: recipient not allowlisted blocks', () => {
  const r = evaluateGate({ state: state({ recipientAllowed: false }), amount: 100_000n, recipient: RECIPIENT });
  assert.equal(r.decision, 'block');
  assert.equal(r.blockCode, 'recipient-not-allowed');
});

test('gate: amount over allowance remaining blocks', () => {
  const r = evaluateGate({ state: state(), amount: 1_500_000n, recipient: RECIPIENT });
  assert.equal(r.decision, 'block');
  assert.equal(r.blockCode, 'exceeds-cap');
  assert.match(r.blockReason, /allowance remaining is 1 tUSD8/);
});

test('gate: amount over daily remaining blocks with the daily number', () => {
  const r = evaluateGate({ state: state(), amount: 600_000n, recipient: RECIPIENT });
  assert.equal(r.decision, 'block');
  assert.equal(r.blockCode, 'exceeds-daily-cap');
  assert.match(r.blockReason, /daily cap remaining is 0.5 tUSD8/);
});

test('gate: deliberate over-daily attempt is allowed for the demo', () => {
  const r = evaluateGate({
    state: state(),
    amount: 600_000n,
    recipient: RECIPIENT,
    expectRevert: 'ExceedsDailyCap',
  });
  assert.equal(r.decision, 'attempt-revert');
  assert.equal(r.amount, 600_000n);
});

test('gate: amount over vault spendable blocks', () => {
  const r = evaluateGate({
    state: state({ spendable: 50_000n, remaining: 1_000_000n }),
    amount: 100_000n,
    recipient: RECIPIENT,
  });
  assert.equal(r.decision, 'block');
  assert.equal(r.blockCode, 'insufficient-vault');
});

test('gate: zero amount and zero recipient block', () => {
  assert.equal(evaluateGate({ state: state(), amount: 0n, recipient: RECIPIENT }).blockCode, 'zero-amount');
  assert.equal(
    evaluateGate({ state: state(), amount: 1n, recipient: '0x0000000000000000000000000000000000000000' }).blockCode,
    'invalid-recipient',
  );
});
