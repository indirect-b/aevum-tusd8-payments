# Aevum Agent — Cloudflare Worker (AevumDuo Fast 1, rebuilt)

A NEW agent for the Aevum v3 allowance wallet. The original AevumDuo's code
and private key were lost, so this is a fresh agent with a fresh wallet,
faithful to the original "AevumDuo Fast 1" design:

- **One tick per minute** (Cloudflare cron `* * * * *`).
- Each tick: read the chain → build **9 features** (each 0–1) → a small
  **feedforward neural net (9 → 24 → 16 → 1, built from scratch, no ML
  library)** proposes the fraction of the remaining task budget to spend
  this tick → **plain code enforces every hard limit** (per-tick cap,
  remaining allowance, daily cap, vault balance, blocked = 0) → at most one
  spend tx → a **1–2 sentence plain-English explanation** of the decision.
- The network only **proposes**. It can never override the limits.

## Live deployment facts

- **Contract (v3, QDay testnet chain 44005):** `0x944dd3db4a2dc5A2457e3f86209F11c982594814`
- **Token:** tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483` (6 decimals)
- **New agent address:** `0x0c0AC99c0228b647784099C816A310f9BB0f7457`
- **Owner (Taha):** `0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34`
- **Default recipient (merchant):** `0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34`
- **Vault:** 2 tUSD8 deposited. **Old agent** `0x10dD...` still holds cap 1 /
  daily 0.5, but its key is lost — it can never spend. (Optionally revoke it:
  see below.)

## What the agent does

1. **Reads on-chain state every tick** (fresh, never trusts local state):
   `paused`, `allowanceOf` (cap/spent/expiry/revoked), `remaining`,
   `dailyCapOf`, `dailySpentLast24h`, `isRecipientAllowed`, `spendableBalance`,
   `walletBalance`.
2. **Safety gate** (`src/gates.ts`): never spends if paused, revoked, expired,
   no allowance, recipient not allowlisted, amount over remaining allowance,
   amount over remaining daily cap, or amount over vault balance. Every
   refusal carries an `explanation` naming the exact failed check and its
   values (e.g. "daily cap remaining is 0.5 tUSD8").
3. **Spend queue (Workers KV):** spends happen only for queued tasks.
   - `POST /queue` (Bearer `TRIGGER_SECRET`) queues a task:
     `{amountUsd8: "0.1", recipient?, purpose, mode?: "auto"|"exact",
     expectRevert?: "ExceedsDailyCap", runNow?: true}`.
     `amount` (base units) is also accepted. Default recipient is the
     merchant. `runNow: true` processes the queue inline and returns the
     result immediately (for the demo); otherwise the next cron tick picks it
     up (≤ 60 s).
   - **Auto mode (default):** the NN proposes a fraction of the task budget
     left; the spend is capped by per-tick cap (0.1 tUSD8, `PER_TICK_CAP`),
     allowance remaining, daily remaining, and vault balance. A big task
     drains over several ticks; `spentSoFar` is tracked per task.
   - **Exact mode:** spends the requested amount in one tx (the NN fraction
     is still computed and logged, but the demo asked for an exact amount).
     Exact mode bypasses the per-tick cap only — never the allowance, daily,
     or vault caps.
   - **Over-cap demo:** queue `{amountUsd8: "0.6", mode: "exact",
     expectRevert: "ExceedsDailyCap"}`. The agent deliberately attempts the
     spend on-chain; the contract reverts with `ExceedsDailyCap` and the
     revert (with decoded args) is recorded as the expected demo outcome.
4. **Idempotency:** a task is marked `processing` before broadcast; a receipt
   is awaited (bounded, 20 s). If the receipt is not seen in time, the next
   tick checks the tx hash first — never re-broadcasts blindly. A broadcast
   failure (network, not a revert) is retried once; a revert is never
   retried.
5. **Gas:** fees are estimated from the chain, capped at 1 gwei max fee
   (testnet fees are ~0.00002 gwei).
6. **Explainability:** every spend, revert, refusal, and idle tick carries a
   plain-English `explanation`. `GET /status` returns a human-readable
   `explanation` summary and `nextAction` ("what it would/would not do next
   and why"), not just raw numbers. Spend history keeps the explanation
   next to each tx hash.

## Endpoints (after deploy)

- `GET /status` — public. Agent, contract, allowance (raw + formatted),
  daily cap/spent/remaining, vault, paused, queue, last spends with
  explanations, `explanation`, `nextAction`.
- `GET /health` — `{ok, time, agent}`.
- `POST /queue` — Bearer `TRIGGER_SECRET`. See above.
- `GET /` — service info.

## Setup — deploy (needs a human for the Cloudflare login)

```sh
cd ~/workspace/aevum-agent-workers
npx wrangler login            # Cloudflare account sign-in (browser) — human step
npx wrangler kv namespace create SPEND_QUEUE
# paste the returned id into wrangler.toml (replace REPLACE_WITH_KV_NAMESPACE_ID)
```

Set the two secrets from the local `.env` (chmod 600, never print them):

```sh
# AGENT_PRIVATE_KEY — read the value from .env and paste it when prompted.
# Do NOT echo it, do NOT put it in chat, do NOT commit it.
npx wrangler secret put AGENT_PRIVATE_KEY
npx wrangler secret put TRIGGER_SECRET
npx wrangler deploy
```

Then: `curl https://<worker-subdomain>/status` — it should show the new
agent address and "No allowance has been granted to this agent yet".

## Granting the allowance — Taha (owner) only

Run on the laptop (PowerShell, any folder). The new agent needs an
allowance, a recipient allowlist entry, and a daily cap — same numbers as
the old agent (cap 1 tUSD8, daily 0.5 tUSD8, expiry 11 Dec 2026 11:30
Tehran = 1796976000):

```powershell
& "$env:USERPROFILE\.foundry\bin\cast.exe" send --rpc-url https://rpc-test.qday.info --chain-id 44005 --interactive 0x944dd3db4a2dc5A2457e3f86209F11c982594814 "setRecipientAllowed(address,address,bool)" 0x0c0AC99c0228b647784099C816A310f9BB0f7457 0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34 true
& "$env:USERPROFILE\.foundry\bin\cast.exe" send --rpc-url https://rpc-test.qday.info --chain-id 44005 --interactive 0x944dd3db4a2dc5A2457e3f86209F11c982594814 "setAllowance(address,uint256,uint256)" 0x0c0AC99c0228b647784099C816A310f9BB0f7457 1000000 1796976000
& "$env:USERPROFILE\.foundry\bin\cast.exe" send --rpc-url https://rpc-test.qday.info --chain-id 44005 --interactive 0x944dd3db4a2dc5A2457e3f86209F11c982594814 "setDailyCap(address,address,uint256)" 0x0c0AC99c0228b647784099C816A310f9BB0f7457 0x456569838f1d43009A91ebA4263147Afd7233483 500000
```

Optional hygiene — revoke the dead old agent's allowance (its key is lost,
so it can never spend; revoking just closes the hole):

```powershell
& "$env:USERPROFILE\.foundry\bin\cast.exe" send --rpc-url https://rpc-test.qday.info --chain-id 44005 --interactive 0x944dd3db4a2dc5A2457e3f86209F11c982594814 "revoke(address)" 0x10dD5Ae1c4DA948c3B6CfD35933e19Bc5f321520
```

**Demo-day warning:** the allowance above expires 11 Dec 2026 11:30 Tehran
(the hackathon deadline). Demo day is 15 Dec — for a live spend on demo
day, the owner must re-grant with a later expiry (same `setAllowance`
command with a new expiry timestamp, e.g. 1797408000 = 16 Dec 2026 11:30
Tehran; adjust to the demo-day time). The demo video (recorded before 11:30 on
11 Dec) works with the expiry above.

## Demo script (after allowance is granted)

```sh
# 1. Spend within cap (exact 0.1 tUSD8, runs now, returns the tx hash):
curl -X POST https://<worker>/queue -H "Authorization: Bearer <TRIGGER_SECRET>" \
  -H 'Content-Type: application/json' \
  -d '{"amountUsd8":"0.1","purpose":"demo spend within cap","mode":"exact","runNow":true}'

# 2. Over-cap attempt (reverts with ExceedsDailyCap — the expected outcome):
curl -X POST https://<worker>/queue -H "Authorization: Bearer <TRIGGER_SECRET>" \
  -H 'Content-Type: application/json' \
  -d '{"amountUsd8":"0.6","purpose":"demo over-cap attempt","mode":"exact","expectRevert":"ExceedsDailyCap","runNow":true}'

# 3. Check what happened (explanations + tx hashes):
curl https://<worker>/status
```

## The 9 features (all 0–1)

`remainingFrac` (remaining/cap), `timeFrac` (time left to expiry in days,
capped at 1), `urgency` (1 − timeFrac), `spentFrac` (spent/cap),
`vaultCover` (vault spendable / remaining, capped at 1), `recentRate`
(spends in last 60 min / 6, capped at 1), `logRemaining` (log-scaled
remaining fraction), `tickShare` (fair share of the remaining budget for
one 60 s tick), `blocked` (1 if any hard block applies).

## The network (honest note)

`src/nn.ts` is a real feedforward net (9 → 24 tanh → 16 tanh → 1 sigmoid),
weights from a fixed seeded init (mulberry32, seed 20261210) — deterministic
on every isolate. The weights are **not trained**: the original trained
weights were lost with the old agent, and there is no training data or
training loop here. The network proposes the spend fraction; the safety of
the system comes from the hard caps in `src/gates.ts`, never from the net.
Do not describe this net as "trained" in any submission text.

## Development

```sh
npm run build   # tsc --noEmit (typecheck)
npm test        # node --test test/*.test.mjs — 16 unit tests (NN, gate, explanations)
node scripts/live-check.mjs   # read-only live checks vs the real chain
npx wrangler deploy --dry-run # bundle check without deploying
```

## Files

- `src/index.ts` — Worker entry: fetch routes + scheduled tick + spend cycle.
- `src/contract.ts` — contract ABI, chain reads, raw eth_call revert decoding.
- `src/nn.ts` — the 9→24→16→1 net + the 9 features.
- `src/gates.ts` — the hard safety gate (pure, tested).
- `src/explain.ts` — plain-English explanations for spends, refusals, status.
- `src/queue.ts` — KV queue / state / run-lock helpers.
- `scripts/generate-key.mjs` — generates a wallet into `.env` (refuses to overwrite).
- `scripts/live-check.mjs` — read-only live verification vs the chain.
- `.env` — **private** (chmod 600): `AGENT_PRIVATE_KEY`, `TRIGGER_SECRET`. Never commit, never print.

## Known limitations (honest)

- **Not deployed yet:** no Cloudflare login exists on this VM. Deploy needs
  a human `wrangler login` + KV namespace creation + the two secrets (see
  Setup above). The bundle passes `wrangler deploy --dry-run`.
- **No allowance yet:** the new agent reads cap 0 until Taha runs the three
  grant commands above. The agent correctly refuses to spend until then.
- **QDay RPC returns no revert data through viem's `client.call`** — the
  worker uses a raw `eth_call` for revert decoding (verified live:
  `ExceedsDailyCap` decodes with args spent=0, cap=500000, requested=600000).
- **Free-tier CPU:** the tick is light (one parallel read batch, one sign,
  bounded receipt polling), but if Cloudflare ever rejects a tick for CPU
  time, check `wrangler tail` — the task state machine resumes safely on
  the next tick.
- **KV is eventually consistent:** the queue is read-modify-write; the run
  lock + task state machine make double-spends unlikely but this is not a
  strongly-consistent ledger. The contract itself is the final authority:
  it enforces cap/daily/allowlist on-chain no matter what the agent does.
