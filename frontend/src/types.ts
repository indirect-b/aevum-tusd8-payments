export type AllowanceData = {
  cap: bigint;
  spent: bigint;
  remaining: bigint;
  expiry: bigint;
  revoked: boolean;
};

export type ActivityEvent = {
  id: string;
  eventName: string;
  blockNumber: number;
  transactionHash: string;
  timestamp?: number;
  details: string;
};

export type TxStatus = {
  state: 'idle' | 'pending' | 'success' | 'error';
  title?: string;
  message?: string;
  txHash?: string;
};

/** Human allowance state derived from the on-chain fields. */
export type AllowanceState = 'Active' | 'Expired' | 'Revoked' | 'None';

export function allowanceState(a: AllowanceData | null): AllowanceState {
  if (!a || a.cap === 0n) return 'None';
  if (a.revoked) return 'Revoked';
  const now = BigInt(Math.floor(Date.now() / 1000));
  if (a.expiry !== 0n && now > a.expiry) return 'Expired';
  return 'Active';
}
