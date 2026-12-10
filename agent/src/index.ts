// Aevum agent — Cloudflare Worker, one tick a minute.
//
// Each tick reads the chain, builds 9 features, and the small net proposes
// a spend fraction. Plain code enforces every hard limit; at most one spend
// tx per tick, and every outcome gets a plain-English explanation.
// The net only proposes — gates.ts is what authorises a spend, and it
// re-checks everything on-chain before signing.
import {
  createPublicClient,
  createWalletClient,
  http,
  type Address,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  CHAIN_ID,
  RPC_URL,
  CONTRACT_ADDRESS,
  TOKEN_ADDRESS,
  TOKEN_DECIMALS,
  MERCHANT_ADDRESS,
  EXPIRY,
  walletAbiConst,
  publicClient,
  readChainState,
  simulateSpendRaw,
  fmtUsd8,
  parseUsd8,
  shortAddr,
  EXPLORER_TX,
  type ChainState,
} from './contract.ts';
import { buildFeatures, proposeFraction, type Features } from './nn.ts';
import { evaluateGate } from './gates.ts';
import {
  spendExplanation,
  revertExplanation,
  refusalExplanation,
  cycleIdleExplanation,
  statusSummary,
  nextAction,
} from './explain.ts';
import {
  loadQueue,
  saveQueue,
  loadState,
  saveState,
  acquireLock,
  releaseLock,
  newTaskId,
  type Task,
  type SpendRecord,
  type AgentState,
} from './queue.ts';

interface Env {
  SPEND_QUEUE: KVNamespace;
  AGENT_PRIVATE_KEY: string;
  TRIGGER_SECRET: string;
  AGENT_ADDRESS: string;
  CONTRACT_ADDRESS: string;
  TOKEN_ADDRESS: string;
  MERCHANT_ADDRESS: string;
  RPC_URL: string;
  PER_TICK_CAP: string; // base units, e.g. "100000" = 0.1 tUSD8
}

const MAX_FEE_PER_GAS = 1_000_000_000n; // 1 gwei hard ceiling (testnet fees are ~0.00002 gwei)
const RECEIPT_TIMEOUT_MS = 20_000;
const RECEIPT_POLL_MS = 2_000;
// A 'processing' task with no tx hash older than this was orphaned by a
// killed invocation (e.g. runNow died mid-broadcast). A cycle still in
// flight — broadcast + 20s receipt wait — is always younger than this.
const STUCK_PROCESSING_MS = 120_000;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

// --- Spend sizing ----------------------------------------------------------

interface SizedSpend {
  amount: bigint;
  nnFraction: number;
  features: Features;
  sizeExplanation: string;
}

/** Auto: NN fraction of the budget left, capped by per-tick cap and every
 *  on-chain limit. Exact: the requested amount verbatim (NN still logged). */
function sizeSpend(
  task: Task,
  state: ChainState,
  nnFraction: number,
  features: Features,
  perTickCap: bigint,
): SizedSpend {
  const budgetLeft = BigInt(task.amount) - BigInt(task.spentSoFar);
  if (task.mode === 'exact') {
    return {
      amount: budgetLeft,
      nnFraction,
      features,
      sizeExplanation:
        `Exact-mode task: spending the requested ${fmtUsd8(budgetLeft)} in one tx ` +
        `(NN proposed ${(nnFraction * 100).toFixed(0)}% of the remaining task budget, not applied).`,
    };
  }
  const proposed = (BigInt(Math.floor(nnFraction * 1_000_000)) * budgetLeft) / 1_000_000n;
  let capped = proposed;
  for (const limit of [perTickCap, state.remaining, state.dailyRemaining, state.spendable]) {
    if (capped > limit) capped = limit;
  }
  return {
    amount: capped,
    nnFraction,
    features,
    sizeExplanation:
      `Auto-mode task: NN proposed ${(nnFraction * 100).toFixed(0)}% of the remaining ` +
      `${fmtUsd8(budgetLeft)} task budget = ${fmtUsd8(proposed)}; ` +
      `capped by per-tick cap ${fmtUsd8(perTickCap)}, allowance remaining ${fmtUsd8(state.remaining)}, ` +
      `daily remaining ${fmtUsd8(state.dailyRemaining)}, vault ${fmtUsd8(state.spendable)} ` +
      `-> ${fmtUsd8(capped)} this tick.`,
  };
}

// --- The tick ---------------------------------------------------------------

interface CycleResult {
  at: string;
  spent: boolean;
  explanation: string;
  taskId?: string;
  txHash?: string;
}

async function runCycle(env: Env): Promise<CycleResult> {
  const at = new Date().toISOString();
  const kv = env.SPEND_QUEUE;
  const agent = env.AGENT_ADDRESS as Address;
  const perTickCap = BigInt(env.PER_TICK_CAP || '100000');
  const client = publicClient(env.RPC_URL || RPC_URL);

  if (!(await acquireLock(kv))) {
    return { at, spent: false, explanation: cycleIdleExplanation('another tick is already running') };
  }
  try {
    const tasks = await loadQueue(kv);
    const state = await loadState(kv);
    const spendsLast60Min = (state?.lastSpends ?? []).filter(
      (s) => s.status === 'spent' && Date.now() - s.at < 3_600_000,
    ).length;

    // Idempotency: a task stuck in 'processing' with a tx hash — check the
    // receipt first, never re-broadcast blindly.
    for (const t of tasks) {
      if (t.status === 'processing' && t.txHashes.length > 0) {
        const hash = t.txHashes[t.txHashes.length - 1] as `0x${string}`;
        const receipt = await client
          .getTransactionReceipt({ hash })
          .catch(() => null);
        if (receipt) {
          if (receipt.status === 'success') {
            t.status = 'done';
            t.explanation += ` Receipt confirmed on a later tick (tx ${hash}).`;
          } else {
            const rev = await simulateSpendRaw(env.RPC_URL || RPC_URL, agent, t.recipient as Address, BigInt(t.amount));
            t.status = 'reverted';
            t.revertName = rev.name;
            t.explanation += ` Receipt showed a revert (${rev.name}).`;
          }
          t.updatedAt = Date.now();
          await saveQueue(kv, tasks);
        }
      } else if (
        t.status === 'processing' &&
        t.txHashes.length === 0 &&
        Date.now() - t.updatedAt > STUCK_PROCESSING_MS
      ) {
        // No tx hash exists, so nothing was ever sent — safe to re-queue.
        // The age guard keeps a cycle still in flight from being yanked back.
        t.status = 'queued';
        t.attempts += 1;
        t.explanation += ` The previous attempt died before broadcasting (no tx was sent); reset to queued for retry (attempt ${t.attempts}).`;
        t.updatedAt = Date.now();
        await saveQueue(kv, tasks);
      }
    }

    const task = tasks.find((t) => t.status === 'queued');
    const chain = await readChainState(client, agent, (task?.recipient as Address) ?? MERCHANT_ADDRESS);

    const baseState: AgentState = {
      lastCycleAt: at,
      lastCycleExplanation: '',
      agent,
      contract: env.CONTRACT_ADDRESS || CONTRACT_ADDRESS,
      paused: chain.paused,
      version: chain.version,
      allowance: {
        cap: chain.cap.toString(),
        spent: chain.spent.toString(),
        remaining: chain.remaining.toString(),
        expiry: Number(chain.expiry),
        revoked: chain.revoked,
      },
      daily: {
        cap: chain.dailyCap.toString(),
        spent24h: chain.dailySpent24h.toString(),
        remaining: chain.dailyRemaining.toString(),
      },
      vault: { spendable: chain.spendable.toString(), balance: chain.walletBalance.toString() },
      queueLength: tasks.filter((t) => t.status === 'queued').length,
      lastSpends: state?.lastSpends ?? [],
    };

    if (!task) {
      const explanation = cycleIdleExplanation('no queued tasks');
      await saveState(kv, { ...baseState, lastCycleExplanation: explanation, queueLength: 0 });
      return { at, spent: false, explanation };
    }

    const blocked =
      chain.paused || chain.revoked || chain.now > Number(chain.expiry) || chain.cap === 0n;
    const features = buildFeatures({
      cap: chain.cap,
      spent: chain.spent,
      remaining: chain.remaining,
      expiry: Number(chain.expiry),
      now: chain.now,
      spendable: chain.spendable,
      spendsLast60Min,
      blocked,
    });
    const nnFraction = proposeFraction(features);
    const sized = sizeSpend(task, chain, nnFraction, features, perTickCap);
    task.nnFraction = nnFraction;
    task.features = features;

    // Nothing to spend this tick: name the binding limit, leave the task queued.
    if (sized.amount <= 0n) {
      const binding =
        chain.remaining <= 0n
          ? `allowance remaining is ${fmtUsd8(chain.remaining)}`
          : chain.dailyRemaining <= 0n
            ? `daily remaining is ${fmtUsd8(chain.dailyRemaining)}`
            : chain.spendable <= 0n
              ? `vault spendable is ${fmtUsd8(chain.spendable)}`
              : `NN proposed a 0% fraction (${(nnFraction * 100).toFixed(1)}%)`;
      const explanation = refusalExplanation(BigInt(task.amount), task.recipient, task.purpose, binding);
      task.explanation = explanation;
      task.updatedAt = Date.now();
      await saveQueue(kv, tasks);
      await saveState(kv, { ...baseState, lastCycleExplanation: explanation });
      return { at, spent: false, explanation, taskId: task.id };
    }

    // The gate is the only authoriser. It re-checks everything on-chain.
    const gate = evaluateGate({
      state: chain,
      amount: sized.amount,
      recipient: task.recipient,
      expectRevert: task.expectRevert,
    });
    if (gate.decision === 'block') {
      const explanation = refusalExplanation(
        sized.amount,
        task.recipient,
        task.purpose,
        gate.blockReason ?? 'blocked by safety gate',
      );
      task.status = 'blocked';
      task.explanation = explanation;
      task.updatedAt = Date.now();
      await saveQueue(kv, tasks);
      await saveState(kv, { ...baseState, lastCycleExplanation: explanation });
      return { at, spent: false, explanation, taskId: task.id };
    }

    // Spend on-chain. For 'attempt-revert' the contract is expected to
    // revert with ExceedsDailyCap — that is the demo outcome.
    const account = privateKeyToAccount(env.AGENT_PRIVATE_KEY as `0x${string}`);
    const wallet = createWalletClient({
      account,
      chain: {
        id: CHAIN_ID,
        name: 'QDay Testnet',
        nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 },
        rpcUrls: { default: { http: [env.RPC_URL || RPC_URL] } },
      },
      transport: http(env.RPC_URL || RPC_URL),
    });
    const fees = await client.estimateFeesPerGas().catch(() => null);
    const maxFeePerGas =
      fees && fees.maxFeePerGas > 0n
        ? fees.maxFeePerGas > MAX_FEE_PER_GAS
          ? MAX_FEE_PER_GAS
          : fees.maxFeePerGas
        : MAX_FEE_PER_GAS;
    const maxPriorityFeePerGas = fees?.maxPriorityFeePerGas ?? 20_000n;

    task.status = 'processing';
    task.updatedAt = Date.now();
    await saveQueue(kv, tasks);

    let hash: `0x${string}`;
    try {
      hash = await wallet.writeContract({
        account,
        address: CONTRACT_ADDRESS,
        abi: walletAbiConst,
        functionName: 'spend',
        args: [task.recipient as Address, sized.amount],
        maxFeePerGas,
        maxPriorityFeePerGas,
      });
    } catch (err) {
      // Broadcast failed (network, not a revert) — retry once.
      // TODO: RPC calls from the Cloudflare edge sometimes time out and are
      // retried here, but slowly; a shorter timeout + backoff would help.
      const msg = err instanceof Error ? err.message : String(err);
      try {
        hash = await wallet.writeContract({
          account,
          address: CONTRACT_ADDRESS,
          abi: walletAbiConst,
          functionName: 'spend',
          args: [task.recipient as Address, sized.amount],
          maxFeePerGas,
          maxPriorityFeePerGas,
        });
      } catch (err2) {
        const msg2 = err2 instanceof Error ? err2.message : String(err2);
        // viem simulates before broadcasting, so a reverting simulation
        // throws here with no tx ever sent — the receipt path can never see
        // it. Detect that and record the revert as the outcome instead.
        const errText = `${msg2} ${msg}`;
        if (/revert/i.test(errText) || errText.includes('ExceedsDailyCap')) {
          const rev = await simulateSpendRaw(
            env.RPC_URL || RPC_URL,
            agent,
            task.recipient as Address,
            sized.amount,
          ).catch(() => null);
          if (rev && rev.name !== 'NoRevert') {
            const expected = gate.decision === 'attempt-revert' && rev.name === 'ExceedsDailyCap';
            const explanation = revertExplanation({
              amount: sized.amount,
              recipient: task.recipient,
              purpose: task.purpose,
              state: chain,
              revertName: rev.name,
            }) + (expected ? ' This was the expected demo outcome.' : ' This was NOT expected — investigate before retrying.');
            task.status = expected ? 'reverted' : 'failed';
            task.revertName = rev.name;
            task.explanation = explanation;
            task.updatedAt = Date.now();
            const record: SpendRecord = {
              taskId: task.id,
              amount: sized.amount.toString(),
              recipient: task.recipient,
              purpose: task.purpose,
              status: 'reverted',
              revertName: rev.name,
              explanation,
              at: Date.now(),
            };
            const lastSpends = [record, ...(state?.lastSpends ?? [])].slice(0, 20);
            await saveQueue(kv, tasks);
            await saveState(kv, { ...baseState, lastCycleExplanation: explanation, lastSpends });
            return { at, spent: false, explanation, taskId: task.id };
          }
          // No revert on simulation (or undecodable) — fall through to the generic retry path.
        }
        const explanation =
          `Tried to spend ${fmtUsd8(sized.amount)} to ${shortAddr(task.recipient)} for "${task.purpose}" ` +
          `but the broadcast failed twice (network error, not a contract revert): ${msg2.slice(0, 160)}. ` +
          `No tx was sent; the task stays queued for the next tick. First error: ${msg.slice(0, 120)}.`;
        task.status = 'queued';
        task.attempts += 1;
        task.explanation = explanation;
        task.updatedAt = Date.now();
        await saveQueue(kv, tasks);
        await saveState(kv, { ...baseState, lastCycleExplanation: explanation });
        return { at, spent: false, explanation, taskId: task.id };
      }
    }

    task.txHashes.push(hash);
    task.attempts += 1;
    await saveQueue(kv, tasks);

    // Wait for the receipt (bounded; if it times out the next tick resumes
    // from the tx hash — see the idempotency check at the top).
    // TODO: if the receipt lands after this 20s wait, the spend still
    // confirms on the next tick but its record never reaches lastSpends.
    let receipt: Awaited<ReturnType<typeof client.waitForTransactionReceipt>> | null = null;
    try {
      receipt = await client.waitForTransactionReceipt({
        hash,
        timeout: RECEIPT_TIMEOUT_MS,
        pollingInterval: RECEIPT_POLL_MS,
      });
    } catch {
      receipt = null;
    }

    if (receipt && receipt.status === 'success') {
      const spentSoFar = BigInt(task.spentSoFar) + sized.amount;
      task.spentSoFar = spentSoFar.toString();
      const done = spentSoFar >= BigInt(task.amount);
      task.status = done ? 'done' : 'queued';
      const explanation = spendExplanation({
        amount: sized.amount,
        recipient: task.recipient,
        purpose: task.purpose,
        txHash: hash,
        nnFraction,
        mode: task.mode,
        state: chain,
      });
      task.explanation = explanation + ' ' + sized.sizeExplanation;
      task.updatedAt = Date.now();
      const record: SpendRecord = {
        taskId: task.id,
        amount: sized.amount.toString(),
        recipient: task.recipient,
        purpose: task.purpose,
        status: 'spent',
        txHash: hash,
        explanation: task.explanation,
        at: Date.now(),
      };
      const lastSpends = [record, ...(state?.lastSpends ?? [])].slice(0, 20);
      await saveQueue(kv, tasks);
      await saveState(kv, { ...baseState, lastCycleExplanation: explanation, lastSpends, queueLength: tasks.filter((t) => t.status === 'queued').length });
      return { at, spent: true, explanation, taskId: task.id, txHash: hash };
    }

    if (receipt && receipt.status === 'reverted') {
      const rev = await simulateSpendRaw(env.RPC_URL || RPC_URL, agent, task.recipient as Address, sized.amount);
      const expected = gate.decision === 'attempt-revert' && rev.name === 'ExceedsDailyCap';
      const explanation = revertExplanation({
        amount: sized.amount,
        recipient: task.recipient,
        purpose: task.purpose,
        txHash: hash,
        state: chain,
        revertName: rev.name,
      }) + (expected ? ' This was the expected demo outcome.' : ' This was NOT expected — investigate before retrying.');
      task.status = expected ? 'reverted' : 'failed';
      task.revertName = rev.name;
      task.explanation = explanation;
      task.updatedAt = Date.now();
      const record: SpendRecord = {
        taskId: task.id,
        amount: sized.amount.toString(),
        recipient: task.recipient,
        purpose: task.purpose,
        status: 'reverted',
        txHash: hash,
        revertName: rev.name,
        explanation,
        at: Date.now(),
      };
      const lastSpends = [record, ...(state?.lastSpends ?? [])].slice(0, 20);
      await saveQueue(kv, tasks);
      await saveState(kv, { ...baseState, lastCycleExplanation: explanation, lastSpends });
      return { at, spent: false, explanation, taskId: task.id, txHash: hash };
    }

    // Receipt not seen in time — the next tick resumes from the tx hash.
    const explanation =
      `Spent ${fmtUsd8(sized.amount)} to ${shortAddr(task.recipient)} for "${task.purpose}" ` +
      `(tx ${hash}) but the receipt did not arrive within ${RECEIPT_TIMEOUT_MS / 1000}s; ` +
      `the next tick will check the receipt before doing anything else.`;
    task.explanation = explanation;
    task.updatedAt = Date.now();
    await saveQueue(kv, tasks);
    await saveState(kv, { ...baseState, lastCycleExplanation: explanation });
    return { at, spent: false, explanation, taskId: task.id, txHash: hash };
  } finally {
    await releaseLock(kv);
  }
}

// --- HTTP API -----------------------------------------------------------------

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return json({ ok: true, time: new Date().toISOString(), agent: env.AGENT_ADDRESS });
    }
    if (url.pathname === '/') {
      return json({
        service: 'aevum-agent',
        version: '3.0.0-worker',
        endpoints: ['GET /status', 'GET /health', 'POST /queue (Bearer TRIGGER_SECRET)'],
      });
    }
    if (url.pathname === '/status') {
      const kv = env.SPEND_QUEUE;
      let state = await loadState(kv);
      if (!state) {
        // Never ticked yet: do a live read so /status is useful immediately.
        const client = publicClient(env.RPC_URL || RPC_URL);
        const chain = await readChainState(client, env.AGENT_ADDRESS as Address, MERCHANT_ADDRESS);
        state = {
          lastCycleAt: null,
          lastCycleExplanation: 'No tick has run yet — these numbers are a live read.',
          agent: env.AGENT_ADDRESS,
          contract: env.CONTRACT_ADDRESS || CONTRACT_ADDRESS,
          paused: chain.paused,
          version: chain.version,
          allowance: {
            cap: chain.cap.toString(),
            spent: chain.spent.toString(),
            remaining: chain.remaining.toString(),
            expiry: Number(chain.expiry),
            revoked: chain.revoked,
          },
          daily: {
            cap: chain.dailyCap.toString(),
            spent24h: chain.dailySpent24h.toString(),
            remaining: chain.dailyRemaining.toString(),
          },
          vault: { spendable: chain.spendable.toString(), balance: chain.walletBalance.toString() },
          queueLength: 0,
          lastSpends: [],
        };
      }
      const facts = {
        paused: state.paused,
        revoked: state.allowance.revoked,
        expired: Date.now() / 1000 > state.allowance.expiry,
        cap: BigInt(state.allowance.cap),
        remaining: BigInt(state.allowance.remaining),
        dailyRemaining: BigInt(state.daily.remaining),
        dailyCap: BigInt(state.daily.cap),
        queueLength: state.queueLength,
        lastCycleAt: state.lastCycleAt,
        lastCycleExplanation: state.lastCycleExplanation,
      };
      const tasks = await loadQueue(kv);
      return json({
        ...state,
        allowance: {
          ...state.allowance,
          capFormatted: fmtUsd8(BigInt(state.allowance.cap)),
          spentFormatted: fmtUsd8(BigInt(state.allowance.spent)),
          remainingFormatted: fmtUsd8(BigInt(state.allowance.remaining)),
          expiryISO: new Date(state.allowance.expiry * 1000).toISOString(),
        },
        daily: {
          ...state.daily,
          capFormatted: fmtUsd8(BigInt(state.daily.cap)),
          spent24hFormatted: fmtUsd8(BigInt(state.daily.spent24h)),
          remainingFormatted: fmtUsd8(BigInt(state.daily.remaining)),
        },
        vault: {
          ...state.vault,
          spendableFormatted: fmtUsd8(BigInt(state.vault.spendable)),
          balanceFormatted: fmtUsd8(BigInt(state.vault.balance)),
        },
        queuedTasks: tasks
          .filter((t) => t.status === 'queued' || t.status === 'processing')
          .map((t) => ({
            id: t.id,
            amount: fmtUsd8(BigInt(t.amount)),
            recipient: t.recipient,
            purpose: t.purpose,
            mode: t.mode,
            status: t.status,
            explanation: t.explanation,
          })),
        explanation: statusSummary(facts),
        nextAction: nextAction(facts),
        links: {
          contract: `https://explorer-test.qday.info/address/${state.contract}`,
          agent: `https://explorer-test.qday.info/address/${state.agent}`,
        },
      });
    }
    if (url.pathname === '/queue' && request.method === 'POST') {
      const auth = request.headers.get('authorization') ?? '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      if (!env.TRIGGER_SECRET || !timingSafeEqual(token, env.TRIGGER_SECRET)) {
        return json({ error: 'unauthorized: Bearer TRIGGER_SECRET required' }, 401);
      }
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return json({ error: 'invalid JSON body' }, 400);
      }
      const amountStr =
        typeof body.amountUsd8 === 'string'
          ? parseUsd8(body.amountUsd8)
          : typeof body.amount === 'string'
            ? /^\d+$/.test(body.amount)
              ? BigInt(body.amount)
              : null
            : null;
      if (amountStr === null || amountStr <= 0n) {
        return json({ error: 'amountUsd8 (e.g. "0.1") or amount (base units) is required and must be > 0' }, 400);
      }
      const recipient = (typeof body.recipient === 'string' && body.recipient) || MERCHANT_ADDRESS;
      if (!/^0x[0-9a-fA-F]{40}$/.test(recipient)) {
        return json({ error: 'recipient must be a valid 0x address' }, 400);
      }
      const purpose = typeof body.purpose === 'string' ? body.purpose.slice(0, 200) : 'demo spend';
      const mode = body.mode === 'exact' ? 'exact' : 'auto';
      const expectRevert =
        body.expectRevert === 'ExceedsDailyCap' ? ('ExceedsDailyCap' as const) : undefined;
      if (expectRevert && mode !== 'exact') {
        return json(
          { error: 'expectRevert=ExceedsDailyCap requires mode=exact (auto mode never exceeds the daily cap by construction)' },
          400,
        );
      }
      const task: Task = {
        id: newTaskId(),
        amount: amountStr.toString(),
        recipient,
        purpose,
        mode,
        expectRevert,
        status: 'queued',
        spentSoFar: '0',
        txHashes: [],
        attempts: 0,
        explanation: `Queued ${fmtUsd8(amountStr)} to ${shortAddr(recipient)} for "${purpose}" (${mode} mode).`,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      const tasks = await loadQueue(env.SPEND_QUEUE);
      tasks.push(task);
      await saveQueue(env.SPEND_QUEUE, tasks);
      if (body.runNow === true) {
        const result = await runCycle(env);
        return json({ task, cycle: result });
      }
      return json({ task: { id: task.id, status: task.status, explanation: task.explanation } }, 202);
    }
    return json({ error: 'not found' }, 404);
  },

  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runCycle(env).catch((err) => {
        console.error('tick failed', err instanceof Error ? err.message : String(err));
      }),
    );
  },
};
