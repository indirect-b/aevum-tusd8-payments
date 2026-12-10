import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { ethers } from 'ethers';
import { AEVUM_CHAIN, CONTRACT_ADDRESS, TUSD8_ADDRESS } from '@/constants';
import { AGENT_ALLOWANCE_WALLET_ABI, ERC20_ABI } from '@/abi';
import type { ActivityEvent, AllowanceData, TxStatus } from '@/types';
import { formatAddress, formatDate, formatToken, parseTokenAmount, txErrorMessage } from '@/lib/format';
import { Background } from '@/components/Background';
import { Header } from '@/components/Header';
import { Hero } from '@/components/Hero';
import { StatsRow } from '@/components/StatsRow';
import { OwnerPanel } from '@/components/OwnerPanel';
import { AgentPanel } from '@/components/AgentPanel';
import { LookupPanel } from '@/components/LookupPanel';
import { ActivityPanel } from '@/components/ActivityPanel';
import { TxBanner } from '@/components/TxBanner';
import { SiteTopBar, type SiteView } from '@/components/site/SiteTopBar';
import { SiteFooter } from '@/components/site/SiteFooter';
import { HomeView } from '@/components/site/HomeView';
/* Code-split: the four content pages load on demand, so the first paint stays lean. */
const AboutPage = lazy(() => import('@/components/site/AboutPage').then((m) => ({ default: m.AboutPage })));
const HowPage = lazy(() => import('@/components/site/HowPage').then((m) => ({ default: m.HowPage })));
const VerifyPage = lazy(() => import('@/components/site/VerifyPage').then((m) => ({ default: m.VerifyPage })));
const FaqPage = lazy(() => import('@/components/site/FaqPage').then((m) => ({ default: m.FaqPage })));
import { Loader } from '@/components/Loader';
import { Curtain, type CurtainPhase } from '@/components/Curtain';
import { SideRail } from '@/components/site/SideRail';
import { startDriver } from '@/engine/driver';
import { observeReveals } from '@/engine/reveal';
import { enable as enableAudio, disable as disableAudio, confirm as audioConfirm, dull as audioDull, chime as audioChime, setLoadProgress as audioLoadProgress, crossfadeToBed as audioCrossfadeToBed, getAudioDebug as audioDebug } from '@/audio/breathAudio';

type Eip1193 = ethers.Eip1193Provider & {
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
};

declare global {
  interface Window {
    ethereum?: Eip1193;
  }
}

const EVENT_WINDOW = 5000;
const LOG_CHUNK = 900; // the RPC rejects eth_getLogs ranges over 1000 blocks
const IDLE_TX: TxStatus = { state: 'idle' };
const SOUND_KEY = 'aaw-sound';
const THEME_KEY = 'aaw-theme';
const WALLET_DISCONNECTED_KEY = 'aaw-disconnected';

export default function App() {
  const [account, setAccount] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [ownerAddress, setOwnerAddress] = useState<string | null>(null);
  const [contractBalance, setContractBalance] = useState<bigint>(0n);
  const [walletBalance, setWalletBalance] = useState<bigint>(0n);
  const [nativeBalance, setNativeBalance] = useState('0');
  const [tokenDecimals, setTokenDecimals] = useState(8);
  const [tokenSymbol, setTokenSymbol] = useState('tUSD8');
  const [myAllowance, setMyAllowance] = useState<AllowanceData | null>(null);
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [refreshingEvents, setRefreshingEvents] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [txStatus, setTxStatus] = useState<TxStatus>(IDLE_TX);
  const [view, setView] = useState<SiteView>('home');

  /* Opening sequence: the Loader runs its own timing and calls onDone after its exit. */
  const [booted, setBooted] = useState(false);
  const [curtainPhase, setCurtainPhase] = useState<CurtainPhase>('hidden');

  /* Sound is ON by default, with a visible mute toggle; only a stored "off" mutes it. */
  const [soundOn, setSoundOn] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SOUND_KEY) !== 'off';
    } catch {
      return true;
    }
  });

  /* Theme: dark is the default, light is remembered across reloads. The class
     lives on <html>, so every surface flips through the same variables. */
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('light', theme === 'light');
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* storage unavailable — the theme still works for this visit */
    }
  }, [theme]);

  /* Theme switch: a circular reveal from the centre of the screen. The View
     Transitions API grows a circle from a dot to cover the viewport (700ms) —
     inside is the new theme, outside still the old one. Without View
     Transitions support (or under reduced motion) the theme just swaps. */
  const toggleTheme = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark';
    const apply = () => setTheme(next);
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };
    if (
      !doc.startViewTransition ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      apply();
      return;
    }
    const transition = doc.startViewTransition(apply);
    transition.ready.then(() => {
      document.documentElement.animate(
        {
          clipPath: ['circle(0px at 50% 50%)', 'circle(150vmax at 50% 50%)'],
        },
        {
          duration: 700,
          easing: 'cubic-bezier(0.77, 0, 0.175, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      );
    });
  }, [theme]);

  const viewRef = useRef(view);
  viewRef.current = view;
  const navTimers = useRef<number[]>([]);

  /* Navigate through the curtain: cover the old view, swap, uncover the new
     one. The panel transition is 0.8s, so the timeouts sit just past it.
     Under reduced motion, swap instantly. */
  const navigate = useCallback((next: SiteView) => {
    if (next === viewRef.current) {
      window.scrollTo(0, 0);
      return;
    }
    navTimers.current.forEach((t) => window.clearTimeout(t));
    navTimers.current = [];
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setView(next);
      window.scrollTo(0, 0);
      return;
    }
    setCurtainPhase('covering');
    navTimers.current.push(
      window.setTimeout(() => {
        setView(next);
        window.scrollTo(0, 0);
        setCurtainPhase('uncovering');
        navTimers.current.push(
          window.setTimeout(() => setCurtainPhase('hidden'), 850),
        );
      }, 850),
    );
  }, []);

  const accountRef = useRef<string | null>(null);
  accountRef.current = account;
  const tokenDecimalsRef = useRef(tokenDecimals);
  tokenDecimalsRef.current = tokenDecimals;
  const tokenSymbolRef = useRef(tokenSymbol);
  tokenSymbolRef.current = tokenSymbol;

  const configured = Boolean(CONTRACT_ADDRESS && TUSD8_ADDRESS);
  const wrongNetwork = chainId !== null && chainId !== AEVUM_CHAIN.id;
  const isOwner =
    Boolean(account && ownerAddress) &&
    account!.toLowerCase() === ownerAddress!.toLowerCase();

  /* The hero's line animations are gated on html.is-loaded, added once the loader lifts. */
  useEffect(() => {
    if (booted) document.documentElement.classList.add('is-loaded');
  }, [booted]);

  useEffect(() => startDriver(), []);

  useEffect(() => observeReveals(), [view]);

  const toggleSound = useCallback(() => {
    // Only flip the state (and remember it). The audio syncs in the effect
    // below — never call enable/disable inside this updater: updaters must
    // be pure, and calling them here races the gesture retry (pointerdown on
    // the button fires tryStart() before the click).
    setSoundOn((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_KEY, next ? 'on' : 'off');
      } catch {
        /* storage unavailable — the toggle still works for this visit */
      }
      return next;
    });
  }, []);

  /* The single place that syncs the audio module to soundOn: true → enable,
     false → disable. The mute button only flips state; the effect does the
     muting, so there is exactly one path in and one path out. */
  useEffect(() => {
    if (soundOn) void enableAudio();
    else void disableAudio();
  }, [soundOn]);

  /* Debug handle for QA (headless cannot hear audio): window.__aawAudio()
     reports the AudioContext state and bus gains. Attached in dev AND
     production — the production build is what the user runs. Read-only. */
  useEffect(() => {
    (window as unknown as { __aawAudio?: unknown }).__aawAudio = audioDebug;
  }, []);

  useEffect(() => {
    if (!booted) return;
    audioCrossfadeToBed();
  }, [booted]);

  const prevTxState = useRef(txStatus.state);
  useEffect(() => {
    if (prevTxState.current !== txStatus.state) {
      if (txStatus.state === 'success') audioConfirm();
      if (txStatus.state === 'error') audioDull();
      prevTxState.current = txStatus.state;
    }
  }, [txStatus]);

  const balanceSeen = useRef(false);
  const prevBalance = useRef(contractBalance);
  useEffect(() => {
    if (!balanceSeen.current) {
      balanceSeen.current = true;
      prevBalance.current = contractBalance;
      return;
    }
    if (prevBalance.current !== contractBalance) {
      audioChime();
      prevBalance.current = contractBalance;
    }
  }, [contractBalance]);

  // Reads always go to the QDay RPC directly. The injected wallet provider
  // must NOT be used for reads: if the wallet is on another chain, eth_call
  // hits an address with no code there and ethers throws BAD_DATA.
  const getReadProvider = useCallback((): ethers.Provider => {
    return new ethers.JsonRpcProvider(AEVUM_CHAIN.rpcUrl);
  }, []);

  const getWalletContract = useCallback(
    (runner: ethers.Provider | ethers.Signer) =>
      new ethers.Contract(CONTRACT_ADDRESS, AGENT_ALLOWANCE_WALLET_ABI, runner),
    [],
  );

  const getTokenContract = useCallback(
    (runner: ethers.Provider | ethers.Signer) =>
      new ethers.Contract(TUSD8_ADDRESS, ERC20_ABI, runner),
    [],
  );

  const getSigner = useCallback(async (): Promise<ethers.Signer | null> => {
    if (!window.ethereum) return null;
    const provider = new ethers.BrowserProvider(window.ethereum);
    return provider.getSigner();
  }, []);

  const loadContractInfo = useCallback(async () => {
    if (!configured) return;
    try {
      const provider = getReadProvider();
      const wallet = getWalletContract(provider);
      const token = getTokenContract(provider);

      const owner: string = await wallet.owner();
      setOwnerAddress(owner);

      let decimals = 8;
      try {
        decimals = Number(await token.decimals());
      } catch {
        /* keep fallback */
      }
      setTokenDecimals(decimals);

      try {
        const symbol: string = await token.symbol();
        setTokenSymbol(symbol);
      } catch {
        /* keep fallback */
      }

      const vault: bigint = await token.balanceOf(CONTRACT_ADDRESS);
      setContractBalance(vault);

      const acct = accountRef.current;
      if (acct) {
        const native: bigint = await provider.getBalance(acct);
        setNativeBalance(Number(ethers.formatUnits(native, 18)).toFixed(4));
        const walletBal: bigint = await token.balanceOf(acct);
        setWalletBalance(walletBal);
        const [cap, spent, expiry, revoked]: [bigint, bigint, bigint, boolean] =
          await wallet.allowanceOf(acct);
        const remaining: bigint = await wallet.remaining(acct);
        setMyAllowance({ cap, spent, remaining, expiry, revoked });
      } else {
        setNativeBalance('0');
        setWalletBalance(0n);
        setMyAllowance(null);
      }
    } catch (err) {
      console.error('Failed to load contract info:', err);
    } finally {
      setLoading(false);
    }
  }, [configured, getReadProvider, getTokenContract, getWalletContract]);

  const loadEvents = useCallback(async () => {
    if (!configured) return;
    try {
      const provider = getReadProvider();
      const wallet = getWalletContract(provider);
      const latest = await provider.getBlockNumber();
      const fromBlock = Math.max(0, latest - EVENT_WINDOW);

      const filters = [
        wallet.filters.AllowanceSet(),
        wallet.filters.Spent(),
        wallet.filters.Revoked(),
        wallet.filters.Deposited(),
        wallet.filters.Withdrawn(),
      ];
      // Walk the window in chunks: the RPC caps eth_getLogs at 1000
      // blocks per call, so one query over the whole window fails.
      const all: ethers.EventLog[] = [];
      for (let start = fromBlock; start <= latest; start += LOG_CHUNK) {
        const end = Math.min(start + LOG_CHUNK - 1, latest);
        const groups = await Promise.all(
          filters.map((f) => wallet.queryFilter(f, start, end)),
        );
        all.push(...(groups.flat() as ethers.EventLog[]));
      }
      all.sort((a, b) => b.blockNumber - a.blockNumber || b.index - a.index);

      const parsed: ActivityEvent[] = all.map((log) => {
        const args = log.args as unknown as Record<string, unknown>;
        const txHash = log.transactionHash;
        const blockNumber = log.blockNumber;
        const id = `${txHash}-${log.index}`;
        switch (log.fragment.name) {
          case 'AllowanceSet':
            return {
              id,
              eventName: 'AllowanceSet',
              blockNumber,
              transactionHash: txHash,
              details: `Cap ${formatToken(args.cap as bigint, tokenDecimalsRef.current)} ${tokenSymbolRef.current} for ${formatAddress(args.agent as string)} · expires ${formatDate(args.expiry as bigint)}`,
            };
          case 'Spent':
            return {
              id,
              eventName: 'Spent',
              blockNumber,
              transactionHash: txHash,
              details: `${formatToken(args.amount as bigint, tokenDecimalsRef.current)} ${tokenSymbolRef.current} → ${formatAddress(args.to as string)}`,
            };
          case 'Revoked':
            return {
              id,
              eventName: 'Revoked',
              blockNumber,
              transactionHash: txHash,
              details: `Allowance revoked for ${formatAddress(args.agent as string)}`,
            };
          case 'Deposited':
            return {
              id,
              eventName: 'Deposited',
              blockNumber,
              transactionHash: txHash,
              details: `${formatToken(args.amount as bigint, tokenDecimalsRef.current)} ${tokenSymbolRef.current} from ${formatAddress(args.from as string)}`,
            };
          case 'Withdrawn':
            return {
              id,
              eventName: 'Withdrawn',
              blockNumber,
              transactionHash: txHash,
              details: `${formatToken(args.amount as bigint, tokenDecimalsRef.current)} ${tokenSymbolRef.current} to ${formatAddress(args.to as string)}`,
            };
          default:
            return {
              id,
              eventName: log.fragment.name,
              blockNumber,
              transactionHash: txHash,
              details: '',
            };
        }
      });

      parsed.sort((a, b) => b.blockNumber - a.blockNumber);
      setEvents(parsed.slice(0, 20));
    } catch (err) {
      console.error('Failed to load events:', err);
    } finally {
      setEventsLoading(false);
      setRefreshingEvents(false);
    }
  }, [configured, getReadProvider, getWalletContract]);

  const refreshAll = useCallback(() => {
    void loadContractInfo();
    void loadEvents();
  }, [loadContractInfo, loadEvents]);

  const switchToAevum = useCallback(async (): Promise<boolean> => {
    const eth = window.ethereum;
    if (!eth) return false;
    try {
      await eth.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: AEVUM_CHAIN.hexId }],
      });
      return true;
    } catch (err) {
      const e = err as { code?: number };
      if (e.code === 4902) {
        try {
          await eth.request({
            method: 'wallet_addEthereumChain',
            params: [
              {
                chainId: AEVUM_CHAIN.hexId,
                chainName: AEVUM_CHAIN.name,
                nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 },
                rpcUrls: [AEVUM_CHAIN.rpcUrl],
                blockExplorerUrls: [AEVUM_CHAIN.explorerUrl],
              },
            ],
          });
          return true;
        } catch {
          return false;
        }
      }
      return false;
    }
  }, []);

  const connectWallet = useCallback(async () => {
    const eth = window.ethereum;
    if (!eth) {
      setTxStatus({
        state: 'error',
        title: 'MetaMask not found',
        message: 'Install MetaMask in your browser to connect a wallet.',
      });
      return;
    }
    setConnecting(true);
    try {
      localStorage.removeItem(WALLET_DISCONNECTED_KEY);
    } catch {
      /* storage unavailable — the flag simply does not persist */
    }
    try {
      const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as string[];
      if (accounts.length > 0) {
        setAccount(accounts[0]);
        const provider = new ethers.BrowserProvider(eth);
        const network = await provider.getNetwork();
        const id = Number(network.chainId);
        setChainId(id);
        if (id !== AEVUM_CHAIN.id) await switchToAevum();
      }
    } catch (err) {
      console.error('Connect failed:', err);
      setTxStatus({
        state: 'error',
        title: 'Connection failed',
        message: txErrorMessage(err),
      });
    } finally {
      setConnecting(false);
    }
  }, [switchToAevum]);

  /* Disconnect: revoke the site's permission in the wallet (MetaMask answers
     with accountsChanged and an empty list), then forget the account locally
     and remember the choice so a reload does not silently reconnect. */
  const disconnectWallet = useCallback(async () => {
    const eth = window.ethereum;
    if (eth) {
      try {
        await eth.request({
          method: 'wallet_revokePermissions',
          params: [{ eth_accounts: {} }],
        });
      } catch {
        /* Wallet does not support revoking — the local forget below still applies. */
      }
    }
    try {
      localStorage.setItem(WALLET_DISCONNECTED_KEY, '1');
    } catch {
      /* storage unavailable — the disconnect still holds for this visit */
    }
    setAccount(null);
    setNativeBalance('0');
    setWalletBalance(0n);
    setMyAllowance(null);
  }, []);

  /* Switch wallet: ask the wallet to open its account picker again, so the
     user can pick a different account. Falls back to a plain connect prompt
     on wallets without the permissions request. */
  const switchWallet = useCallback(async () => {
    const eth = window.ethereum;
    if (!eth) return;
    try {
      localStorage.removeItem(WALLET_DISCONNECTED_KEY);
    } catch {
      /* ignore */
    }
    setConnecting(true);
    try {
      await eth.request({
        method: 'wallet_requestPermissions',
        params: [{ eth_accounts: {} }],
      });
    } catch (err) {
      const e = err as { code?: number };
      if (e.code === -32601) {
        /* method not supported — plain connect prompt instead */
        try {
          await eth.request({ method: 'eth_requestAccounts' });
        } catch {
          return;
        }
      } else {
        return; /* user dismissed the prompt — stay on the current account */
      }
    } finally {
      setConnecting(false);
    }
    try {
      const accounts = (await eth.request({ method: 'eth_accounts' })) as string[];
      if (accounts.length > 0) setAccount(accounts[0]);
    } catch {
      /* the accountsChanged event covers this — nothing to do */
    }
  }, []);

  /** Run a write call with banner feedback. Returns true on success. */
  const sendTx = useCallback(
    async (pendingTitle: string, fn: () => Promise<ethers.ContractTransactionResponse>): Promise<boolean> => {
      setTxStatus({ state: 'pending', title: pendingTitle, message: 'Waiting for confirmation…' });
      try {
        const tx = await fn();
        setTxStatus({
          state: 'pending',
          title: pendingTitle,
          message: 'Transaction sent — waiting for confirmation…',
          txHash: tx.hash,
        });
        const receipt = await tx.wait();
        if (receipt && receipt.status === 0) throw new Error('Transaction reverted on-chain.');
        setTxStatus({
          state: 'success',
          title: 'Transaction confirmed',
          message: pendingTitle.replace(/…$/, '') + ' — confirmed on-chain.',
          txHash: tx.hash,
        });
        refreshAll();
        return true;
      } catch (err) {
        setTxStatus({ state: 'error', title: 'Transaction failed', message: txErrorMessage(err) });
        return false;
      }
    },
    [refreshAll],
  );

  const handleDeposit = useCallback(
    async (amountStr: string): Promise<boolean> => {
      const signer = await getSigner();
      if (!signer || !account) return false;
      const amount = parseTokenAmount(amountStr, tokenDecimalsRef.current);
      if (amount === null) {
        setTxStatus({ state: 'error', title: 'Invalid amount', message: 'Enter a valid deposit amount.' });
        return false;
      }
      try {
        const token = getTokenContract(signer);
        const allowance: bigint = await token.allowance(account, CONTRACT_ADDRESS);
        if (allowance < amount) {
          setTxStatus({ state: 'pending', title: 'Approving tUSD8…', message: 'Waiting for confirmation…' });
          const approveTx = await token.approve(CONTRACT_ADDRESS, amount);
          const receipt = await approveTx.wait();
          if (receipt && receipt.status === 0) throw new Error('Approval reverted on-chain.');
        }
        return await sendTx('Depositing…', async () => {
          const wallet = getWalletContract(signer);
          return wallet.deposit(amount);
        });
      } catch (err) {
        setTxStatus({ state: 'error', title: 'Deposit failed', message: txErrorMessage(err) });
        return false;
      }
    },
    [account, getSigner, getTokenContract, getWalletContract, sendTx],
  );

  const handleSetAllowance = useCallback(
    async (agent: string, capStr: string, expirySeconds: number): Promise<boolean> => {
      const signer = await getSigner();
      if (!signer) return false;
      const cap = parseTokenAmount(capStr, tokenDecimalsRef.current);
      if (cap === null) {
        setTxStatus({ state: 'error', title: 'Invalid cap', message: 'Enter a valid cap amount.' });
        return false;
      }
      const expiry = BigInt(Math.floor(Date.now() / 1000) + expirySeconds);
      return sendTx('Setting allowance…', async () => {
        const wallet = getWalletContract(signer);
        return wallet.setAllowance(agent, cap, expiry);
      });
    },
    [getSigner, getWalletContract, sendTx],
  );

  const handleRevoke = useCallback(
    async (agent: string): Promise<boolean> => {
      const signer = await getSigner();
      if (!signer) return false;
      return sendTx('Revoking allowance…', async () => {
        const wallet = getWalletContract(signer);
        return wallet.revoke(agent);
      });
    },
    [getSigner, getWalletContract, sendTx],
  );

  const handleWithdraw = useCallback(
    async (amountStr: string): Promise<boolean> => {
      const signer = await getSigner();
      if (!signer) return false;
      const amount = parseTokenAmount(amountStr, tokenDecimalsRef.current);
      if (amount === null) {
        setTxStatus({ state: 'error', title: 'Invalid amount', message: 'Enter a valid withdraw amount.' });
        return false;
      }
      return sendTx('Withdrawing…', async () => {
        const wallet = getWalletContract(signer);
        return wallet.withdraw(amount);
      });
    },
    [getSigner, getWalletContract, sendTx],
  );

  const handleSpend = useCallback(
    async (to: string, amountStr: string): Promise<boolean> => {
      const signer = await getSigner();
      if (!signer) return false;
      const amount = parseTokenAmount(amountStr, tokenDecimalsRef.current);
      if (amount === null) {
        setTxStatus({ state: 'error', title: 'Invalid amount', message: 'Enter a valid payment amount.' });
        return false;
      }
      return sendTx('Sending payment…', async () => {
        const wallet = getWalletContract(signer);
        return wallet.spend(to, amount);
      });
    },
    [getSigner, getWalletContract, sendTx],
  );

  const handleLookup = useCallback(
    async (address: string): Promise<AllowanceData> => {
      const provider = getReadProvider();
      const wallet = getWalletContract(provider);
      const [cap, spent, expiry, revoked]: [bigint, bigint, bigint, boolean] =
        await wallet.allowanceOf(address);
      const remaining: bigint = await wallet.remaining(address);
      return { cap, spent, remaining, expiry, revoked };
    },
    [getReadProvider, getWalletContract],
  );

  useEffect(() => {
    if (!configured) {
      setLoading(false);
      setEventsLoading(false);
      return;
    }
    void loadEvents();

    const eth = window.ethereum;
    if (!eth) return;

    const detect = async () => {
      try {
        if (localStorage.getItem(WALLET_DISCONNECTED_KEY) === '1') return;
        const accounts = (await eth.request({ method: 'eth_accounts' })) as string[];
        if (accounts.length > 0) {
          setAccount(accounts[0]);
          const provider = new ethers.BrowserProvider(eth);
          const network = await provider.getNetwork();
          setChainId(Number(network.chainId));
        }
      } catch {
        /* wallet not connected — stay read-only */
      }
    };
    void detect();

    const onAccountsChanged = (...args: unknown[]) => {
      const accounts = args[0] as string[];
      setAccount(accounts.length > 0 ? accounts[0] : null);
      void loadContractInfo();
    };
    const onChainChanged = (...args: unknown[]) => {
      const hex = args[0] as string;
      setChainId(parseInt(hex, 16));
      void loadContractInfo();
      void loadEvents();
    };
    eth.on?.('accountsChanged', onAccountsChanged);
    eth.on?.('chainChanged', onChainChanged);
    return () => {
      eth.removeListener?.('accountsChanged', onAccountsChanged);
      eth.removeListener?.('chainChanged', onChainChanged);
    };
  }, [configured, loadContractInfo, loadEvents]);

  useEffect(() => {
    if (configured) void loadContractInfo();
  }, [account, configured, loadContractInfo]);

  if (!configured) {
    return (
      <div className="min-h-screen">
        <Background />
        {!booted && <Loader onDone={() => setBooted(true)} onProgress={(p) => audioLoadProgress(p)} />}
        <Curtain phase={curtainPhase} />
        <div className="relative z-10 flex min-h-screen items-center justify-center px-4">
          <div className="w-full max-w-md border border-border bg-card p-8 shadow-[0_24px_64px_-32px_rgb(0_0_0/0.8)]">
            <h1 className="text-lg font-semibold tracking-tight text-foreground">Contract not configured</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Deploy the contract first and set <code className="font-mono text-[13px]">VITE_CONTRACT_ADDRESS</code>{' '}
              and <code className="font-mono text-[13px]">VITE_TUSD8_ADDRESS</code> in the frontend{' '}
              <code className="font-mono text-[13px]">.env</code> file.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const actionsDisabled = !account || wrongNetwork;

  if (view !== 'app') {
    return (
      <div className="min-h-screen">
        <Background />
        {!booted && <Loader onDone={() => setBooted(true)} onProgress={(p) => audioLoadProgress(p)} />}
        <Curtain phase={curtainPhase} />
        <SideRail soundOn={soundOn} onToggleSound={toggleSound} onHome={() => navigate('home')} />
        <div className="relative z-10 lg:pl-14">
          <SiteTopBar
            view={view}
            onNavigate={navigate}
            onLaunch={() => navigate('app')}
            soundOn={soundOn}
            onToggleSound={toggleSound}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
          {view === 'home' && (
            <HomeView
              vaultBalance={contractBalance}
              tokenDecimals={tokenDecimals}
              tokenSymbol={tokenSymbol}
              loading={loading}
              contractAddress={CONTRACT_ADDRESS}
              tokenAddress={TUSD8_ADDRESS}
              ownerAddress={ownerAddress}
              explorerUrl={AEVUM_CHAIN.explorerUrl}
              onLaunch={() => navigate('app')}
            />
          )}
          <Suspense fallback={<div className="min-h-[60vh]" aria-hidden="true" />}>
            {view === 'about' && <AboutPage />}
            {view === 'how' && <HowPage />}
            {view === 'verify' && (
              <VerifyPage
                contractAddress={CONTRACT_ADDRESS}
                tokenAddress={TUSD8_ADDRESS}
                ownerAddress={ownerAddress}
                explorerUrl={AEVUM_CHAIN.explorerUrl}
              />
            )}
            {view === 'faq' && <FaqPage />}
          </Suspense>
          <SiteFooter
            explorerUrl={AEVUM_CHAIN.explorerUrl}
            contractAddress={CONTRACT_ADDRESS}
            onNavigate={navigate}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <Background />
      {!booted && <Loader onDone={() => setBooted(true)} onProgress={(p) => audioLoadProgress(p)} />}
      <Curtain phase={curtainPhase} />
      <div className="relative z-10">
        <Header
          account={account}
          nativeBalance={nativeBalance}
          wrongNetwork={wrongNetwork}
          connecting={connecting}
          onConnect={() => void connectWallet()}
          onDisconnect={() => void disconnectWallet()}
          onSwitchWallet={() => void switchWallet()}
          onSwitchNetwork={() => void switchToAevum()}
          onHome={() => navigate('home')}
          soundOn={soundOn}
          onToggleSound={toggleSound}
        />

        <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
          <div className="stagger space-y-5">
            <Hero
              vaultBalance={contractBalance}
              tokenDecimals={tokenDecimals}
              tokenSymbol={tokenSymbol}
              contractAddress={CONTRACT_ADDRESS}
              explorerUrl={AEVUM_CHAIN.explorerUrl}
              isOwner={isOwner}
              loading={loading}
            />

            <StatsRow
              connected={Boolean(account)}
              allowance={myAllowance}
              tokenDecimals={tokenDecimals}
              tokenSymbol={tokenSymbol}
              loading={loading}
            />

            <div className="grid gap-5 lg:grid-cols-5">
              <div className="lg:col-span-3">
                {isOwner ? (
                  <OwnerPanel
                    tokenSymbol={tokenSymbol}
                    disabled={actionsDisabled}
                    onDeposit={handleDeposit}
                    onSetAllowance={handleSetAllowance}
                    onRevoke={handleRevoke}
                    onWithdraw={handleWithdraw}
                  />
                ) : (
                  <AgentPanel
                    connected={Boolean(account)}
                    disabled={actionsDisabled}
                    allowance={myAllowance}
                    tokenDecimals={tokenDecimals}
                    tokenSymbol={tokenSymbol}
                    onSpend={handleSpend}
                  />
                )}
              </div>
              <div className="lg:col-span-2">
                {isOwner ? (
                  <AgentPanel
                    connected={Boolean(account)}
                    disabled={actionsDisabled}
                    allowance={myAllowance}
                    tokenDecimals={tokenDecimals}
                    tokenSymbol={tokenSymbol}
                    onSpend={handleSpend}
                  />
                ) : (
                  <LookupPanel
                    tokenDecimals={tokenDecimals}
                    tokenSymbol={tokenSymbol}
                    onLookup={handleLookup}
                  />
                )}
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-5">
              {isOwner && (
                <div className="lg:col-span-2">
                  <LookupPanel
                    tokenDecimals={tokenDecimals}
                    tokenSymbol={tokenSymbol}
                    onLookup={handleLookup}
                  />
                </div>
              )}
              <div className={isOwner ? 'lg:col-span-3' : 'lg:col-span-5'}>
                <ActivityPanel
                  events={events}
                  loading={eventsLoading}
                  refreshing={refreshingEvents}
                  explorerUrl={AEVUM_CHAIN.explorerUrl}
                  onRefresh={() => {
                    setRefreshingEvents(true);
                    void loadEvents();
                  }}
                />
              </div>
            </div>

            <footer className="flex flex-col items-start justify-between gap-2 border-t border-border/70 pt-5 text-[13px] text-muted-foreground sm:flex-row sm:items-center">
              <p>
                Agent Allowance Wallet · Aevum Testnet · Built for the Aevum Builder Challenge
              </p>
              <p className="tabular-nums">
                Wallet holds {formatToken(walletBalance, tokenDecimals)} {tokenSymbol} · All data read live from the
                chain
              </p>
            </footer>
          </div>
        </main>
      </div>

      <TxBanner tx={txStatus} explorerUrl={AEVUM_CHAIN.explorerUrl} onDismiss={() => setTxStatus(IDLE_TX)} />
    </div>
  );
}
