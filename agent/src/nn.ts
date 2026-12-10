// AevumDuo Fast 1 — small feedforward net, built from scratch in plain
// TypeScript (no ML library). 9 features -> 24 -> 16 -> 1: the output is
// the fraction of the remaining task budget to spend this tick (0 to 1).
// The net only proposes; plain code enforces every hard limit, so it can
// never override the caps in gates.ts.
//
// Weights are a deterministic seeded init (mulberry32, fixed seed), NOT
// trained — the original trained weights were lost with the old agent.
// Do not call this net trained.

export interface Features {
  remainingFrac: number; // remaining allowance / cap
  timeFrac: number; // time left until expiry, in days, capped at 1
  urgency: number; // 1 - timeFrac: rises as expiry approaches
  spentFrac: number; // spent / cap
  vaultCover: number; // vault spendable / remaining (capped at 1)
  recentRate: number; // spends in the last 60 min / 6 (capped at 1)
  logRemaining: number; // log-scaled remaining fraction
  tickShare: number; // fair share of the remaining budget for one 60s tick
  blocked: number; // 1 if any hard block applies, else 0
}

export const FEATURE_NAMES = [
  'remainingFrac',
  'timeFrac',
  'urgency',
  'spentFrac',
  'vaultCover',
  'recentRate',
  'logRemaining',
  'tickShare',
  'blocked',
] as const;

export interface FeatureInputs {
  cap: bigint;
  spent: bigint;
  remaining: bigint;
  expiry: number; // unix seconds
  now: number; // unix seconds
  spendable: bigint;
  spendsLast60Min: number;
  blocked: boolean;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Build the 9 features, each in [0, 1], from chain state + local history. */
export function buildFeatures(inp: FeatureInputs): Features {
  const cap = Number(inp.cap);
  const spent = Number(inp.spent);
  const remaining = Number(inp.remaining);
  const secondsLeft = Math.max(0, inp.expiry - inp.now);
  const timeFrac = clamp01(secondsLeft / 86400);
  const ticksLeft = Math.max(1, secondsLeft / 60);
  return {
    remainingFrac: cap > 0 ? clamp01(remaining / cap) : 0,
    timeFrac,
    urgency: 1 - timeFrac,
    spentFrac: cap > 0 ? clamp01(spent / cap) : 0,
    vaultCover:
      remaining <= 0 ? (inp.spendable > 0n ? 1 : 0) : clamp01(Number(inp.spendable) / remaining),
    recentRate: clamp01(inp.spendsLast60Min / 6),
    logRemaining:
      cap > 1 ? clamp01(Math.log(remaining + 1) / Math.log(cap + 1)) : 0,
    tickShare: clamp01(1 / ticksLeft),
    blocked: inp.blocked ? 1 : 0,
  };
}

export function featuresToArray(f: Features): number[] {
  return FEATURE_NAMES.map((k) => f[k]);
}

// --- Seeded init (mulberry32) so the net is identical on every isolate. ---

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function xavierInit(rand: () => number, fanIn: number, fanOut: number): number {
  const limit = Math.sqrt(6 / (fanIn + fanOut));
  return rand() * 2 * limit - limit;
}

interface Net {
  w1: number[][]; // 24 x 9
  b1: number[]; // 24
  w2: number[][]; // 16 x 24
  b2: number[]; // 16
  w3: number[]; // 16
  b3: number; // 1
}

function initNet(seed: number): Net {
  const rand = mulberry32(seed);
  const w1: number[][] = [];
  const b1: number[] = [];
  for (let i = 0; i < 24; i++) {
    const row: number[] = [];
    for (let j = 0; j < 9; j++) row.push(xavierInit(rand, 9, 24));
    w1.push(row);
    b1.push(0);
  }
  const w2: number[][] = [];
  const b2: number[] = [];
  for (let i = 0; i < 16; i++) {
    const row: number[] = [];
    for (let j = 0; j < 24; j++) row.push(xavierInit(rand, 24, 16));
    w2.push(row);
    b2.push(0);
  }
  const w3: number[] = [];
  for (let j = 0; j < 16; j++) w3.push(xavierInit(rand, 16, 1));
  return { w1, b1, w2, b2, w3, b3: 0 };
}

function tanh(x: number): number {
  return Math.tanh(x);
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

/** One forward pass. Returns the spend fraction in (0, 1). */
export function forward(net: Net, input: number[]): number {
  const h1: number[] = [];
  for (let i = 0; i < 24; i++) {
    let s = net.b1[i];
    for (let j = 0; j < 9; j++) s += net.w1[i][j] * input[j];
    h1.push(tanh(s));
  }
  const h2: number[] = [];
  for (let i = 0; i < 16; i++) {
    let s = net.b2[i];
    for (let j = 0; j < 24; j++) s += net.w2[i][j] * h1[j];
    h2.push(tanh(s));
  }
  let out = net.b3;
  for (let j = 0; j < 16; j++) out += net.w3[j] * h2[j];
  return sigmoid(out);
}

// The live network: one instance, fixed seed, built once per isolate.
export const NET_SEED = 20261210;
let net: Net | null = null;

export function getNet(): Net {
  if (!net) net = initNet(NET_SEED);
  return net;
}

export function proposeFraction(features: Features): number {
  if (features.blocked === 1) return 0;
  return forward(getNet(), featuresToArray(features));
}
