// AevumDuo Fast 1 network (src/nn.ts) — pure, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFeatures, proposeFraction, forward, getNet, FEATURE_NAMES } from '../src/nn.ts';

const base = {
  cap: 1_000_000n,
  spent: 0n,
  remaining: 1_000_000n,
  expiry: Math.floor(Date.now() / 1000) + 3600,
  now: Math.floor(Date.now() / 1000),
  spendable: 2_000_000n,
  spendsLast60Min: 0,
  blocked: false,
};

test('features: all 9 in [0,1] for a healthy state', () => {
  const f = buildFeatures(base);
  assert.equal(Object.keys(f).length, 9);
  for (const k of FEATURE_NAMES) {
    assert.ok(f[k] >= 0 && f[k] <= 1, `${k}=${f[k]} out of range`);
  }
  assert.equal(f.remainingFrac, 1);
  assert.equal(f.spentFrac, 0);
  assert.equal(f.blocked, 0);
});

test('features: edge states stay in [0,1]', () => {
  const cases = [
    { ...base, cap: 0n, remaining: 0n, spent: 0n },
    { ...base, expiry: base.now - 10 }, // expired
    { ...base, remaining: 0n, spent: 1_000_000n },
    { ...base, spendable: 0n },
    { ...base, spendsLast60Min: 99 },
    { ...base, blocked: true },
  ];
  for (const c of cases) {
    const f = buildFeatures(c);
    for (const k of FEATURE_NAMES) assert.ok(f[k] >= 0 && f[k] <= 1, `${k}=${f[k]}`);
  }
  assert.equal(buildFeatures({ ...base, blocked: true }).blocked, 1);
  assert.equal(buildFeatures({ ...base, expiry: base.now - 10 }).urgency, 1);
});

test('forward: output in (0,1) and deterministic', () => {
  const net = getNet();
  const input = [1, 0.5, 0.5, 0, 1, 0, 1, 0.01, 0];
  const a = forward(net, input);
  const b = forward(net, input);
  assert.ok(a > 0 && a < 1, `fraction ${a}`);
  assert.equal(a, b, 'same input must give the same output (fixed seed)');
});

test('proposeFraction: 0 when blocked, (0,1) otherwise', () => {
  assert.equal(proposeFraction(buildFeatures({ ...base, blocked: true })), 0);
  const f = proposeFraction(buildFeatures(base));
  assert.ok(f > 0 && f < 1, `fraction ${f}`);
});
