// Live READ-ONLY checks against the QDay testnet. No signing, no spending.
// Verifies: view reads decode correctly, the new agent's allowance reads
// correctly (cap 1 tUSD8, expiry 25 Dec 2026), the old agent's allowance
// reads correctly, and eth_call simulation returns the exact revert names
// the agent relies on.
import {
  CONTRACT_ADDRESS,
  TOKEN_ADDRESS,
  MERCHANT_ADDRESS,
  OLD_AGENT_ADDRESS,
  RPC_URL,
  readChainState,
  simulateSpendRaw,
  fmtUsd8,
  publicClient,
} from '../src/contract.ts';

const NEW_AGENT = '0x0c0AC99c0228b647784099C816A310f9BB0f7457';
const show = (v) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x));
const client = publicClient();

async function simulate(from, to, amount) {
  return simulateSpendRaw(RPC_URL, from, to, amount);
}

const newState = await readChainState(client, NEW_AGENT, MERCHANT_ADDRESS);
console.log('NEW AGENT', NEW_AGENT);
console.log('  version:', newState.version, '| paused:', newState.paused);
console.log('  cap:', fmtUsd8(newState.cap), '| spent:', fmtUsd8(newState.spent), '| remaining:', fmtUsd8(newState.remaining));
console.log('  dailyCap:', fmtUsd8(newState.dailyCap), '| dailySpent24h:', fmtUsd8(newState.dailySpent24h), '| dailyRemaining:', fmtUsd8(newState.dailyRemaining));
console.log('  recipientAllowed:', newState.recipientAllowed, '| revoked:', newState.revoked, '| expiry:', newState.expiry);
console.log('  vault spendable:', fmtUsd8(newState.spendable), '| balance:', fmtUsd8(newState.walletBalance));

const oldState = await readChainState(client, OLD_AGENT_ADDRESS, MERCHANT_ADDRESS);
console.log('OLD AGENT', OLD_AGENT_ADDRESS);
console.log('  cap:', fmtUsd8(oldState.cap), '| remaining:', fmtUsd8(oldState.remaining));
console.log('  dailyCap:', fmtUsd8(oldState.dailyCap), '| dailyRemaining:', fmtUsd8(oldState.dailyRemaining));
console.log('  recipientAllowed:', oldState.recipientAllowed);

// The demo case: old agent tries 0.6 tUSD8 (> 0.5 daily cap) -> ExceedsDailyCap.
const over = await simulate(OLD_AGENT_ADDRESS, MERCHANT_ADDRESS, 600_000n);
console.log('SIM old agent spend 0.6 tUSD8 (over daily cap):', over.name, show(over.args));
// A valid spend from the old agent must NOT revert.
const ok = await simulate(OLD_AGENT_ADDRESS, MERCHANT_ADDRESS, 100_000n);
console.log('SIM old agent spend 0.1 tUSD8 (within caps):', ok.name);
// The new agent has an allowance (cap 1, expiry 25 Dec 2026) and its
// recipient is allowlisted, so a 0.1 tUSD8 spend must NOT revert.
const none = await simulate(NEW_AGENT, MERCHANT_ADDRESS, 100_000n);
console.log('SIM new agent spend 0.1 tUSD8 (within caps):', none.name);

const pass =
  newState.version === '3.0.0' &&
  newState.cap === 1_000_000n &&
  newState.expiry === 1798185600n &&
  newState.recipientAllowed === true &&
  newState.revoked === false &&
  oldState.cap === 1_000_000n &&
  oldState.dailyCap === 500_000n &&
  oldState.recipientAllowed === true &&
  over.name === 'ExceedsDailyCap' &&
  ok.name === 'NoRevert' &&
  none.name === 'NoRevert';
console.log(pass ? 'LIVE CHECKS: ALL PASS' : 'LIVE CHECKS: FAILED');
process.exit(pass ? 0 : 1);
