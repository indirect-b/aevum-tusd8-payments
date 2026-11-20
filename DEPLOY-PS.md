# Deployment Guide — Windows PowerShell (Aevum / QDay Testnet)

## Network Details

- **Network Name:** Aevum Testnet
- **RPC:** `https://rpc-test.qday.info`
- **Chain ID:** `44005`
- **Currency Symbol:** `tQDAY`
- **Explorer:** `https://explorer-test.qday.info`
- **Faucet:** `https://faucet.qday.info`

---

## 1. Setup Wallet & Test Funds

1. Add the custom network in MetaMask using the RPC and Chain ID above.
2. Request test gas (tQDAY) from `https://faucet.qday.info`.
3. Check the official QDay Wiki contract address page to get the deployed `tUSD8` token address. Verify the contract on Blockscout (`https://explorer-test.qday.info/address/<ADDRESS>`) before proceeding.

---

## 2. Deploy with Foundry

Ensure tests pass before deploying:
```powershell
forge test
```

Deploy `AgentAllowanceWallet` passing the verified `tUSD8` address to the constructor:

```powershell
$env:TUSD8_ADDRESS = "<verified_tUSD8_address>"

forge create `
  --rpc-url https://rpc-test.qday.info `
  --chain-id 44005 `
  --interactive `
  src/AgentAllowanceWallet.sol:AgentAllowanceWallet `
  --constructor-args "$env:TUSD8_ADDRESS"
```

> **Note on `--interactive`:** This flag prompts for your private key securely in the terminal at runtime so it is never exposed in shell history, environment variables, or scripts.

Save the printed contract address and deploy transaction hash.

---

## 3. Alternative: Deploy via Remix

1. Open `src/AgentAllowanceWallet.sol` in Remix.
2. Compile with Solidity `0.8.20`.
3. Under Deploy & Run, select **Injected Provider - MetaMask** with Aevum Testnet active.
4. Pass the verified `tUSD8` address to `_token` and click **Deploy**.

---

## 4. Verify on Blockscout

Verify the source code against the Blockscout explorer instance:

```powershell
$env:CONTRACT_ADDRESS = "<deployed_wallet_address>"
$env:TUSD8_ADDRESS = "<verified_tUSD8_address>"

$constructorArgs = cast abi-encode "constructor(address)" "$env:TUSD8_ADDRESS"

forge verify-contract `
  --rpc-url https://rpc-test.qday.info `
  --chain-id 44005 `
  --verifier blockscout `
  --verifier-url https://explorer-test.qday.info/api/ `
  --constructor-args $constructorArgs `
  "$env:CONTRACT_ADDRESS" `
  src/AgentAllowanceWallet.sol:AgentAllowanceWallet
```

---

## 5. Basic Smoke Test via Cast

> **Important:** Verify the real `decimals()` of the deployed tUSD8 contract on Blockscout before executing transactions. The example amounts below assume 8 decimals (`10^8`, e.g. `100 * 10^8 = 10000000000`) and must be scaled accordingly if the contract uses a different precision.

```powershell
$env:RPC = "https://rpc-test.qday.info"
$env:WALLET = "<deployed_wallet_address>"
$env:TUSD8 = "<verified_tUSD8_address>"
$env:AGENT = "<agent_address>"

# 1. Approve wallet for 100 tUSD8 (assuming 8 decimals: 100 * 10^8)
cast send --rpc-url $env:RPC --chain-id 44005 --interactive `
  $env:TUSD8 "approve(address,uint256)" $env:WALLET 10000000000

# 2. Deposit 100 tUSD8
cast send --rpc-url $env:RPC --chain-id 44005 --interactive `
  $env:WALLET "deposit(uint256)" 10000000000

# 3. Grant agent a 25 tUSD8 cap expiring in 24 hours
$expiry = ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + 86400)
cast send --rpc-url $env:RPC --chain-id 44005 --interactive `
  $env:WALLET "setAllowance(address,uint256,uint256)" `
  $env:AGENT 2500000000 $expiry

# 4. Check remaining allowance
cast call --rpc-url $env:RPC $env:WALLET "remaining(address)" $env:AGENT
```

---

## 6. Troubleshooting

| Issue | Solution |
|---|---|
| `forge create` hangs | Check RPC reachability with `curl https://rpc-test.qday.info` |
| Insufficient funds for gas | Request testnet gas from `https://faucet.qday.info` |
| Verification fails | Ensure `--constructor-args` ABI encoding is correct and matches exact compiler version `0.8.20` |
| Token transfer reverts | Ensure caller approved the wallet address via `approve(address,uint256)` on tUSD8 prior to `deposit()` |
