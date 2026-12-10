// Explanations (src/explain.ts) — pure, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { refusalExplanation, spendExplanation, statusSummary, nextAction } from '../src/explain.ts';

const state = {
  now: 1_000_000,
  paused: false,
  version: '3.0.0',
  owner: '0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34',
  cap: 1_000_000n,
  spent: 0n,
  remaining: 900_000n,
  expiry: 1796976000n,
  revoked: false,
  dailyCap: 500_000n,
  dailySpent24h: 0n,
  dailyRemaining: 500_000n,
  recipientAllowed: true,
  spendable: 2_000_000n,
  walletBalance: 2_000_000n,
};

test('refusal explanation names the failed check and the numbers', () => {
  const s = refusalExplanation(
    600_000n,
    '0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34',
    'demo over-cap',
    'daily cap remaining is 0.5 tUSD8 but 0.6 tUSD8 was requested',
  );
  assert.match(s, /Did not spend 0.6 tUSD8/);
  assert.match(s, /daily cap remaining is 0.5 tUSD8/);
});

test('spend explanation states what, to whom, and why', () => {
  const s = spendExplanation({
    amount: 100_000n,
    recipient: '0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34',
    purpose: 'demo spend',
    txHash: '0xabc',
    nnFraction: 0.42,
    mode: 'auto',
    state,
  });
  assert.match(s, /Spent 0.1 tUSD8/);
  assert.match(s, /allowance remaining 0.9 tUSD8/);
  assert.match(s, /daily remaining 0.5 tUSD8/);
  assert.match(s, /NN proposed 42%/);
  assert.match(s, /Tx 0xabc/);
});

test('status summary: no allowance says what is missing', () => {
  const s = statusSummary({
    paused: false, revoked: false, expired: false,
    cap: 0n, remaining: 0n, dailyRemaining: 0n, dailyCap: 0n,
    queueLength: 0, lastCycleAt: null, lastCycleExplanation: null,
  });
  assert.match(s, /No allowance has been granted/);
  assert.match(nextAction({
    paused: false, revoked: false, expired: false,
    cap: 0n, remaining: 0n, dailyRemaining: 0n, dailyCap: 0n,
    queueLength: 0, lastCycleAt: null, lastCycleExplanation: null,
  }), /no allowance granted/);
});

test('status summary: ready state says what happens next', () => {
  const facts = {
    paused: false, revoked: false, expired: false,
    cap: 1_000_000n, remaining: 900_000n, dailyRemaining: 500_000n, dailyCap: 500_000n,
    queueLength: 1, lastCycleAt: null, lastCycleExplanation: 'Tick: nothing spent — no queued tasks.',
  };
  assert.match(statusSummary(facts), /Ready to spend/);
  assert.match(statusSummary(facts), /1 spend task is queued/);
  assert.match(nextAction(facts), /Would spend the oldest queued task/);
});
