# Aevum — Contract v3 Specification

**Status:** implemented in `src/AgentAllowanceWallet.sol`, 186/186 Foundry tests green (139 v2 + 47 v3).
**Not deployed yet.** Deploy needs Taha's laptop + wallet signature (`script/SetupV3.s.sol` does deploy + setup in one run).
**Base:** v2 contract, live at `0xe8fc2DC31b8d4c04bF1685e5CF655fDf8af46883` (chain 44005). All v2 behavior is preserved: the v2 functions are wrappers around the multi-token core, and all 139 v2 tests pass unchanged.

## Why this spec exists

The v3 code was lost with the previous account. No contract-v3 spec existed anywhere — `DESIGN.md`'s "v3.1–v3.5.1" are **frontend site versions**, not the contract. This file is the spec, written from the four remembered features, and the implementation follows it exactly. If a behaviour here disagrees with what the old v3 did, this document is the authority now.

## 1. Rolling 24h daily cap

- **What:** per agent, per token, a spending limit over a **true rolling 24-hour window** — not a calendar day, not a fixed window. A spend counts for exactly 24h after it lands.
- **Setting:** `setDailyCap(agent, token, cap)` — owner-only. Emits `DailyCapSet(agent, token, cap)`.
- **Default:** `0` = **unset** — no separate daily limit; the cumulative allowance cap is the only ceiling. (In other words, the daily cap defaults to "the allowance cap applies" — it never raises what the allowance allows.)
- **Check:** a spend reverts with `ExceedsDailyCap(spentLast24h, dailyCap, requested)` when `spentLast24h + requested > dailyCap`. The check runs on the **requested** amount (conservative, before any transfer).
- **Accounting:** the window records the **delivered** amount (same fee-on-transfer accounting as `spent`), so a fee token does not burn the agent's daily budget for value nobody received.
- **Expiry:** a record expires when `timestamp + 24h <= now`. A spend exactly 24h after a previous one sees a fresh window.
- **Window storage:** a ring of spend records per (agent, token) with a head pointer that advances past expired records. Records are appended only while a daily cap is set, so agents without a daily cap pay no extra gas. Records are never deleted (only the head advances); the array grows by one entry per spend while a cap is set.
- **Views:** `dailyCapOf(agent, token)` → the set cap (0 = unset). `dailySpentLast24h(agent, token)` → delivered amount spent in the last 24h (0 when no daily cap is set, because nothing is recorded then).
- **Interaction with the cumulative cap:** a spend must pass BOTH checks. The cumulative cap is checked first; the daily cap second. A daily cap larger than the allowance cap is allowed but useless — the allowance binds first.
- **Lowering the cap:** the owner may lower a daily cap below what the agent already spent in the window; the agent then cannot spend again until enough of the window rolls off.
- **Clearing:** set the cap to `0` to remove the daily limit. (To stop an agent entirely, use `revoke` or `pause`, not a zero daily cap.)

## 2. Multi-token

- **What:** allowances, deposits, withdrawals and spends are per **token address**, not just tUSD8. `allowanceOfFor`, `remainingFor`, `spendableBalanceOf`, `walletBalanceOf`, `depositToken`, `withdrawToken`, `setAllowanceFor`, `revokeFor`, `setRecipientAllowedFor`, `spendToken`, `rescueExcessToken`.
- **Default token:** the v2 functions (`deposit`, `withdraw`, `setAllowance`, `revoke`, `setRecipientAllowed`, `spend`, `allowanceOf`, `remaining`, `spendableBalance`, `walletBalance`, `rescueExcessWalletToken`) are wrappers around the same core with the configured wallet token (`token`, immutable, tUSD8) as the default. Their behaviour, return values and legacy events are unchanged.
- **Allowlist:** per agent per token. The wallet token keeps the public v2 `allowedRecipients` mapping (agent → recipient); other tokens use a separate per-token mapping. `setRecipientAllowedFor(agent, walletToken, …)` writes the same public mapping as `setRecipientAllowed`. View: `isRecipientAllowed(agent, token, recipient)`.
- **Deposit ledger:** per token. Only tokens that entered through `deposit()`/`depositToken()` are spendable/withdrawable for that token. Stray transfers (sent straight to the wallet) are excluded from the pool for that token, returnable via `rescueExcessToken`.
- **Managed tokens:** the wallet token, plus any token ever deposited, is "managed" (`isTokenManaged`). `rescueToken` reverts with `CannotRescueWalletToken` for any managed token — a multi-token pool cannot be drained through the rescue path. Only never-deposited stray tokens can be rescued. (The error keeps its v2 name so existing tests keep passing; it now means "cannot rescue a managed token".)
- **Isolation:** spending token B never touches token A's allowance, pool or daily-cap window, and vice versa.

## 3. Emergency stop

- **What:** `pause()` / `unpause()` — owner-only. `paused` is a public view. Events `Paused(account)` / `Unpaused(account)`. Errors: `AlreadyPaused` (pause twice), `NotPaused` (unpause when not paused), `ContractPaused` (spend while paused).
- **Scope (decision): a pause blocks ONLY spending** — `spend`, `spendToken`, `batchSpend` revert with `ContractPaused`. Everything owner-admin keeps working while paused: `setAllowance` / `setAllowanceFor`, `revoke` / `revokeFor`, `setDailyCap`, `deposit` / `depositToken`, `withdraw` / `withdrawToken`, `rescueToken`, `rescueExcessToken`. Rationale: in an emergency the owner must still be able to pull funds out immediately — the same reasoning as v2's deliberately non-timelocked `withdraw`.
- **`remaining()` while paused:** reads `0` (the agent cannot spend right now); it returns to the normal value after `unpause`.

## 4. Batch ops

- **Functions:** `batchSetAllowance(agents, token, caps, expiries)`, `batchRevoke(agents, token)`, `batchSpend(token, recipients, amounts)` (caller = the agent).
- **All-or-nothing:** any bad entry reverts the whole batch — zero agent, zero cap, bad expiry, unknown agent on revoke, length mismatch, over-cap or over-daily-cap spend, non-allowlisted recipient. A batch can never half-apply.
- **Validation:** empty batch reverts `EmptyBatch`; mismatched array lengths revert `ArrayLengthMismatch`.
- **Events:** one `*For` event per item (`AllowanceSetFor` / `RevokedFor` / `SpentFor` with the delivered amount). Batch functions emit only the `*For` events; the legacy single-call functions emit the legacy event first, then the `*For` event.
- **`batchSpend` rules:** each payment enforces the same rules as a single `spend` (pause, allowlist, cumulative cap, pool, rolling daily cap), in order, per recipient.

## Events

- Legacy v2 events are unchanged and still emitted by the legacy wrappers.
- New `*For` events carry the token address: `AllowanceSetFor`, `SpentFor`, `RevokedFor`, `DepositedFor`, `WithdrawnFor`, `RecipientAllowedFor`, `ExcessTokenRescued`.
- New v3 events: `DailyCapSet(agent, token, cap)`, `Paused(account)`, `Unpaused(account)`.
- Rule: legacy functions emit the legacy event first, then the `*For` event. v3-only functions emit only the `*For` / v3 event.

## New errors

`ExceedsDailyCap(spentLast24h, dailyCap, requested)`, `ContractPaused`, `AlreadyPaused`, `NotPaused`, `ArrayLengthMismatch`, `EmptyBatch`.

## Version

`VERSION = "3.0.0"` (public constant) — the frontend reads this to tell a v2 deployment from a v3 deployment.

## Deploy + setup

`script/SetupV3.s.sol` — deploys v3, then deposits 2 tUSD8, allowlists agent → merchant, grants cap 1 tUSD8 until 11 Dec 2026 11:30 Tehran, and sets a 0.5 tUSD8 rolling daily cap. Run with `--interactive` from the owner's wallet. After deploy, set `VITE_CONTRACT_ADDRESS` to the new address and redeploy the site. `script/SetupV2.s.sol` is untouched (it targets the live v2 wallet).

## What v3 does NOT change

- The cumulative-cap rule (`spent` is never reset by a re-grant).
- The per-agent recipient allowlist (and the hard block on the wallet/token as recipients).
- The 365-day max expiry, the 1-day ownership timelock, the deposit ledger, the fee-on-transfer accounting, the reentrancy guard.
- The AevumDuo agent is untouched and stays stopped.
