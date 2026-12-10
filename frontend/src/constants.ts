export const AEVUM_CHAIN = {
  id: 44005,
  hexId: '0xaba5',
  name: 'Aevum Testnet',
  rpcUrl: 'https://rpc-test.qday.info',
  explorerUrl: 'https://explorer-test.qday.info',
  nativeCurrency: {
    name: 'tQDAY',
    symbol: 'tQDAY',
    decimals: 18
  }
} as const;

export const CONTRACT_ADDRESS: string = (import.meta.env.VITE_CONTRACT_ADDRESS || '').trim();
export const TUSD8_ADDRESS: string = (import.meta.env.VITE_TUSD8_ADDRESS || '').trim();

export const EXPIRY_OPTIONS = [
  { label: '1 Hour', seconds: 3600 },
  { label: '1 Day', seconds: 86400 },
  { label: '7 Days', seconds: 604800 }
] as const;
