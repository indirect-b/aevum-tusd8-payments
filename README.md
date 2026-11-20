# aevum-tusd8-payments

Team Indirect's entry for the Aevum Builder Challenge #1 on DoraHacks.

A tUSD8 payment flow on the QDay testnet — post-quantum secure stablecoin payments.

## Team

- **indirect-b** — Blockchain Developer, Full-Stack Developer
- **Mahdi (mahdi2020205)**

## Hackathon

- **Aevum Builder Challenge #1:** https://dorahacks.io/hackathon/qday/detail
---

## AgentAllowanceWallet

`AgentAllowanceWallet` is a smart contract built for the Aevum testnet (QDay post-quantum network). It allows a user to deposit tUSD8 and grant scoped spending allowances to automated agents. Agents can make payments up to their assigned allowance cap until the allowance is revoked or expires.

### Allowance Rules

- **Cap & Reset:** Allowance caps apply per period. Calling `setAllowance` resets `spent` to 0 and clears any previous revocation, granting the agent the full cap under the new expiry.
- **Expiry:** Agents can spend while `block.timestamp <= expiry`. Calls revert once `block.timestamp > expiry`.
- **Decimals:** The contract is decimals-agnostic and stores all amounts in the token's smallest unit. Client interfaces should fetch `decimals()` from the payment token contract to format amounts for users.
- **Ownership:** The deployer is stored as the immutable `owner` at construction.
- **Validation:** Zero-amount deposits, payments, and withdrawals are rejected with `ZeroAmount()`. All token operations use OpenZeppelin `SafeERC20`.

### Quickstart

#### Build
```bash
forge build
```

#### Test
```bash
forge test -vvv
```

### Deployment

See [DEPLOY.md](./DEPLOY.md) (Bash/macOS/Linux) or [DEPLOY-PS.md](./DEPLOY-PS.md) (Windows PowerShell) for network details, contract verification parameters, and deploy steps.
