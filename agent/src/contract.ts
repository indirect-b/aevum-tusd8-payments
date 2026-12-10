// On-chain interface to the Aevum v3 wallet (QDay testnet, chain 44005).
// ABIs below are copied verbatim from src/AgentAllowanceWallet.sol.
import {
  createPublicClient,
  http,
  decodeErrorResult,
  encodeFunctionData,
  parseAbi,
  type Address,
  type PublicClient,
} from 'viem';

export const CHAIN_ID = 44005;
export const RPC_URL = 'https://rpc-test.qday.info';
export const CONTRACT_ADDRESS = '0x944dd3db4a2dc5A2457e3f86209F11c982594814' as Address;
export const TOKEN_ADDRESS = '0x456569838f1d43009A91ebA4263147Afd7233483' as Address;
export const TOKEN_DECIMALS = 6;
export const MERCHANT_ADDRESS = '0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34' as Address;
export const OWNER_ADDRESS = '0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34' as Address;
export const OLD_AGENT_ADDRESS = '0x10dD5Ae1c4DA948c3B6CfD35933e19Bc5f321520' as Address;
export const EXPIRY = 1796976000; // 2026-12-11 11:30 Tehran (hackathon deadline)
export const EXPLORER_TX = 'https://explorer-test.qday.info/tx/';

const walletAbi = parseAbi([
  'function paused() view returns (bool)',
  'function owner() view returns (address)',
  'function token() view returns (address)',
  'function VERSION() view returns (string)',
  'function allowanceOf(address agent) view returns (uint256 cap, uint256 spent, uint256 expiry, bool revoked)',
  'function remaining(address agent) view returns (uint256)',
  'function walletBalance() view returns (uint256)',
  'function spendableBalance() view returns (uint256)',
  'function dailyCapOf(address agent, address token) view returns (uint256)',
  'function dailySpentLast24h(address agent, address token) view returns (uint256)',
  'function isRecipientAllowed(address agent, address token, address recipient) view returns (bool)',
  'function allowedRecipients(address agent, address recipient) view returns (bool)',
  'function spend(address to, uint256 amount)',
  'function spendToken(address token, address to, uint256 amount)',
  'error ExceedsDailyCap(uint256 spentLast24h, uint256 dailyCap, uint256 requested)',
  'error ExceedsCap(uint256 remaining, uint256 requested)',
  'error RecipientNotAllowed(address recipient)',
  'error AllowanceRevoked()',
  'error AllowanceExpired()',
  'error NoAllowance()',
  'error ContractPaused()',
  'error InsufficientBalance(uint256 available, uint256 requested)',
  'error ZeroAmount()',
  'error ZeroAddress()',
]);

export const walletAbiConst = walletAbi;

export interface ChainState {
  now: number;
  paused: boolean;
  version: string;
  owner: Address;
  cap: bigint;
  spent: bigint;
  remaining: bigint;
  expiry: bigint;
  revoked: boolean;
  dailyCap: bigint;
  dailySpent24h: bigint;
  dailyRemaining: bigint;
  recipientAllowed: boolean;
  spendable: bigint;
  walletBalance: bigint;
}

export function publicClient(rpcUrl: string = RPC_URL): PublicClient {
  return createPublicClient({
    chain: {
      id: CHAIN_ID,
      name: 'QDay Testnet',
      nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 },
      rpcUrls: { default: { http: [rpcUrl] } },
    },
    transport: http(rpcUrl),
  });
}

/** Every number the agent's decisions depend on, in one parallel batch. */
export async function readChainState(
  client: PublicClient,
  agent: Address,
  recipient: Address,
): Promise<ChainState> {
  const [
    paused,
    version,
    owner,
    allowance,
    remaining,
    dailyCap,
    dailySpent24h,
    recipientAllowed,
    spendable,
    walletBalance,
  ] = await Promise.all([
    client.readContract({ address: CONTRACT_ADDRESS, abi: walletAbi, functionName: 'paused' }),
    client.readContract({ address: CONTRACT_ADDRESS, abi: walletAbi, functionName: 'VERSION' }),
    client.readContract({ address: CONTRACT_ADDRESS, abi: walletAbi, functionName: 'owner' }),
    client.readContract({ address: CONTRACT_ADDRESS, abi: walletAbi, functionName: 'allowanceOf', args: [agent] }),
    client.readContract({ address: CONTRACT_ADDRESS, abi: walletAbi, functionName: 'remaining', args: [agent] }),
    client.readContract({ address: CONTRACT_ADDRESS, abi: walletAbi, functionName: 'dailyCapOf', args: [agent, TOKEN_ADDRESS] }),
    client.readContract({ address: CONTRACT_ADDRESS, abi: walletAbi, functionName: 'dailySpentLast24h', args: [agent, TOKEN_ADDRESS] }),
    client.readContract({ address: CONTRACT_ADDRESS, abi: walletAbi, functionName: 'isRecipientAllowed', args: [agent, TOKEN_ADDRESS, recipient] }),
    client.readContract({ address: CONTRACT_ADDRESS, abi: walletAbi, functionName: 'spendableBalance' }),
    client.readContract({ address: CONTRACT_ADDRESS, abi: walletAbi, functionName: 'walletBalance' }),
  ]);
  const [cap, spent, expiry, revoked] = allowance as [bigint, bigint, bigint, boolean];
  const dailyCapBig = dailyCap as bigint;
  const dailySpentBig = dailySpent24h as bigint;
  const dailyRemaining = dailyCapBig > dailySpentBig ? dailyCapBig - dailySpentBig : 0n;
  return {
    now: Math.floor(Date.now() / 1000),
    paused: paused as boolean,
    version: version as string,
    owner: owner as Address,
    cap, spent, remaining: remaining as bigint, expiry, revoked,
    dailyCap: dailyCapBig,
    dailySpent24h: dailySpentBig,
    dailyRemaining,
    recipientAllowed: recipientAllowed as boolean,
    spendable: spendable as bigint,
    walletBalance: walletBalance as bigint,
  };
}

/** Decode an eth_call revert into a readable error name + args. */
export function decodeRevert(data: string): { name: string; args: unknown[] } {
  try {
    const decoded = decodeErrorResult({ abi: walletAbi, data: data as `0x${string}` });
    return { name: decoded.errorName ?? 'Unknown', args: [...(decoded.args ?? [])] as unknown[] };
  } catch {
    return { name: 'UnknownRevert', args: [data.slice(0, 66)] };
  }
}

/**
 * Simulate spend() with a raw eth_call. QDay's RPC puts the revert data in
 * the JSON-RPC error object, which viem's client.call drops — raw fetch is
 * the only way to get the exact custom error name. Read-only, no gas.
 */
export async function simulateSpendRaw(
  rpcUrl: string,
  agent: Address,
  to: Address,
  amount: bigint,
): Promise<{ name: string; args: unknown[] }> {
  const data = encodeFunctionData({
    abi: walletAbi,
    functionName: 'spend',
    args: [to, amount],
  });
  try {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_call',
        params: [{ from: agent, to: CONTRACT_ADDRESS, data }, 'latest'],
      }),
    });
    const json = (await res.json()) as {
      error?: { message?: string; data?: string };
      result?: string;
    };
    if (!json.error) return { name: 'NoRevert', args: [] };
    const errData = json.error.data;
    if (typeof errData === 'string' && errData.startsWith('0x')) return decodeRevert(errData);
    const msg = json.error.message ?? '';
    for (const name of [
      'ExceedsDailyCap',
      'ExceedsCap',
      'RecipientNotAllowed',
      'AllowanceRevoked',
      'AllowanceExpired',
      'NoAllowance',
      'ContractPaused',
      'InsufficientBalance',
      'ZeroAmount',
      'ZeroAddress',
    ]) {
      if (msg.includes(name)) return { name, args: [] };
    }
    return { name: 'UnknownRevert', args: [msg.slice(0, 200)] };
  } catch (err) {
    return { name: 'SimulateFailed', args: [err instanceof Error ? err.message : String(err)] };
  }
}

/** "0.1 tUSD8" style formatting for base-unit amounts (6 decimals). */
export function fmtUsd8(amount: bigint): string {
  const whole = amount / 1_000_000n;
  const frac = amount % 1_000_000n;
  if (frac === 0n) return `${whole} tUSD8`;
  return `${whole}.${frac.toString().padStart(6, '0').replace(/0+$/, '')} tUSD8`;
}

/** Parse a decimal tUSD8 string ("0.1") into base units. Returns null if invalid. */
export function parseUsd8(s: string): bigint | null {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(s.trim());
  if (!m) return null;
  return BigInt(m[1]) * 1_000_000n + BigInt((m[2] ?? '').padEnd(6, '0') || '0');
}

export function shortAddr(a: string): string {
  return a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}
