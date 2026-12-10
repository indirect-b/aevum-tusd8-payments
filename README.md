# Agent Allowance Wallet

**Give the agent a budget, not the wallet.**

An AI agent needs to pay for things. Handing it your wallet is a bad idea. This contract gives the agent a budget instead: a cap, a daily cap, and an expiry — set by the owner, revocable at any time.

Built for the Aevum Builder Challenge #1 on DoraHacks. Live on the QDay testnet (chain 44005), paying in tUSD8.

## Live

- **App:** https://aevum-allowance-indirect.web.app
- **Contract (v3):** [0x944dd3db4a2dc5A2457e3f86209F11c982594814](https://explorer-test.qday.info/address/0x944dd3db4a2dc5A2457e3f86209F11c982594814)
- **Agent:** https://aevum-agent.indirectnebula6.workers.dev — [status](https://aevum-agent.indirectnebula6.workers.dev/status)
- **Hackathon:** https://dorahacks.io/hackathon/qday/detail

## Screenshots

![Home — the vault](docs/screenshots/home.png)

![App — vault balance, allowance, agent panel](docs/screenshots/app.png)

## How it works

1. The owner deposits tUSD8 into the wallet.
2. The owner grants an agent an allowance: a cap, a daily cap, and an expiry. The agent can only pay merchants the owner has allowlisted.
3. The agent spends within those limits. Anything outside them reverts on-chain: over the cap, over the daily cap, past expiry, paused, revoked, or to an address that isn't allowlisted.
4. The owner can pause the contract, revoke an allowance, or withdraw what's left — any time.

The agent never holds the owner's key. It has its own key, and the contract only lets that key spend up to the allowance. That's the whole idea.

## The contract

`src/AgentAllowanceWallet.sol` — v3, deployed 10 Dec 2026 (block 5356509).

- **Rolling 24-hour daily cap.** Not a calendar day — the last 24 hours of spending, always moving.
- **Multi-token allowances.** The same agent can hold allowances in different tokens.
- **Emergency pause.** One call from the owner stops all spending.
- **Batch operations.** Set several allowances, or spend, in one transaction.
- **Allowances last at most 365 days.** The contract enforces it; no UI can override it.
- **Spent is cumulative.** Re-granting an allowance changes the cap and expiry — it doesn't reset what the agent already spent.
- **Only deposited funds are spendable.** Tokens sent straight to the wallet address don't count as a balance the agent can touch.

Current allowance (10 Dec 2026): cap 1 tUSD8, daily cap 0.5 tUSD8, expires 25 Dec 2026. Live state: [/status](https://aevum-agent.indirectnebula6.workers.dev/status).

## The agent

A small Cloudflare Worker that ticks once a minute. It reads the chain, decides how much of the remaining budget to spend this tick, and spends it — at most one transaction per tick.

The decision comes from a small feedforward network (9 inputs → 24 → 16 → 1 output) that proposes what fraction of the remaining budget to spend. Its weights are a seeded starting point, not a trained model — the safety comes from the contract's hard caps, not from the network. Every decision, spend, and refusal comes with a plain-English explanation of what happened and why.

- `GET /status` — allowance, vault, queue, and the latest explanation
- `GET /health` — is the worker alive
- `POST /queue` — queue a spend (needs the trigger secret)

## Proof it works

Live on testnet, 10 Dec 2026:

- Two spends of 0.1 tUSD8 each, agent to merchant — [tx 1](https://explorer-test.qday.info/tx/0xce84c026644c854945ad79eca88fba458e241eaf70fb29a81294efc31eef60e1), [tx 2](https://explorer-test.qday.info/tx/0x72e0bf53349b7a08627e15122e36b26ba942380e791d742befea87a58e5a152f)
- One over-cap attempt (0.6 tUSD8 against a 0.5 daily cap) reverted with `ExceedsDailyCap(200000, 500000, 600000)` — exactly as designed.
- Tests: **186/186** contract tests (`forge test`), **16/16** agent tests (`npm test`).

## Run it yourself

```bash
# contract
forge build
forge test

# app
cd frontend
npm install
npm run dev

# agent
cd agent
npm install
npm test
npm run deploy
```

The app needs `VITE_CONTRACT_ADDRESS` and `VITE_TUSD8_ADDRESS` in `frontend/.env`.

The agent needs two secrets, set with wrangler and never committed: `AGENT_PRIVATE_KEY` and `TRIGGER_SECRET` (`npx wrangler secret put <name>`).

## Project structure

```
.
├── src/            # AgentAllowanceWallet.sol (v3)
├── test/           # 186 tests, including attack suites
├── script/         # deploy + setup (v3)
├── frontend/       # React app
└── agent/          # Cloudflare Worker agent (1 tick/min, NN + explanations)
```

## Team

Built together by Taha and Mahdi.

- **indirect-b (Taha)** — Blockchain & Full-Stack Developer
- **Mahdi (mahdi2020205)** — Co-Developer & Demo Day Presenter

## License

AGPL-3.0. See [LICENSE](LICENSE).

This is the strictest standard open-source license: anyone who runs or modifies this code — including as a network service — has to share their changes under the same license.
