// Workers KV storage: the spend queue, the agent state, and the run lock.
// Amounts are decimal strings (base units) — KV only holds JSON.

export interface Task {
  id: string;
  amount: string; // base units (tUSD8 has 6 decimals)
  recipient: string;
  purpose: string;
  mode: 'auto' | 'exact';
  expectRevert?: 'ExceedsDailyCap';
  status: 'queued' | 'processing' | 'done' | 'blocked' | 'reverted' | 'failed';
  spentSoFar: string; // base units, for multi-tick auto tasks
  txHashes: string[];
  attempts: number;
  explanation: string;
  nnFraction?: number;
  features?: import('./nn.ts').Features;
  revertName?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SpendRecord {
  taskId: string;
  amount: string;
  recipient: string;
  purpose: string;
  status: 'spent' | 'reverted' | 'blocked';
  txHash?: string;
  revertName?: string;
  explanation: string;
  at: number;
}

export interface AgentState {
  lastCycleAt: string | null;
  lastCycleExplanation: string | null;
  agent: string;
  contract: string;
  paused: boolean;
  version: string;
  allowance: { cap: string; spent: string; remaining: string; expiry: number; revoked: boolean };
  daily: { cap: string; spent24h: string; remaining: string };
  vault: { spendable: string; balance: string };
  queueLength: number;
  lastSpends: SpendRecord[];
}

const QUEUE_KEY = 'queue';
const STATE_KEY = 'state';
const LOCK_KEY = 'run-lock';
const LOCK_TTL_SECONDS = 90;

export async function loadQueue(kv: KVNamespace): Promise<Task[]> {
  const raw = await kv.get(QUEUE_KEY, 'json');
  return Array.isArray(raw) ? (raw as Task[]) : [];
}

export async function saveQueue(kv: KVNamespace, tasks: Task[]): Promise<void> {
  await kv.put(QUEUE_KEY, JSON.stringify(tasks));
}

export async function loadState(kv: KVNamespace): Promise<AgentState | null> {
  return (await kv.get(STATE_KEY, 'json')) as AgentState | null;
}

export async function saveState(kv: KVNamespace, state: AgentState): Promise<void> {
  await kv.put(STATE_KEY, JSON.stringify(state));
}

/** Best-effort run lock — KV has no atomic CAS, so the task state machine
 *  is the real duplicate protection. False if another run holds the lock. */
export async function acquireLock(kv: KVNamespace): Promise<boolean> {
  const held = await kv.get(LOCK_KEY);
  if (held) return false;
  await kv.put(LOCK_KEY, String(Date.now()), { expirationTtl: LOCK_TTL_SECONDS });
  return true;
}

export async function releaseLock(kv: KVNamespace): Promise<void> {
  await kv.delete(LOCK_KEY);
}

export function newTaskId(): string {
  return `task_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
