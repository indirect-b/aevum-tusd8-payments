import { HomeHero } from './HomeHero';
import { FieldBand } from './FieldBand';
import { PermitClaims } from './PermitClaims';
import { ThreeMoves } from './ThreeMoves';
import { RulesChecklist } from './RulesChecklist';
import { RunSheet } from './RunSheet';

type HomeViewProps = {
  vaultBalance: bigint;
  tokenDecimals: number;
  tokenSymbol: string;
  loading: boolean;
  contractAddress: string;
  tokenAddress: string;
  ownerAddress: string | null;
  explorerUrl: string;
  onLaunch: () => void;
};

/**
 * Home: the pinned dolly hero → the field band (light as the
 * transition) → the Permit held full-bleed while its three claims pass
 * over it → three moves (journey) → rules (index) → live run.
 */
export function HomeView({
  vaultBalance,
  tokenDecimals,
  tokenSymbol,
  loading,
  contractAddress,
  tokenAddress,
  ownerAddress,
  explorerUrl,
  onLaunch,
}: HomeViewProps) {
  return (
    <>
      <HomeHero
        vaultBalance={vaultBalance}
        tokenDecimals={tokenDecimals}
        tokenSymbol={tokenSymbol}
        loading={loading}
        contractAddress={contractAddress}
        tokenAddress={tokenAddress}
        ownerAddress={ownerAddress}
        explorerUrl={explorerUrl}
        onLaunch={onLaunch}
      />
      <FieldBand />
      <PermitClaims
        contractAddress={contractAddress}
        tokenAddress={tokenAddress}
        tokenSymbol={tokenSymbol}
        ownerAddress={ownerAddress}
        explorerUrl={explorerUrl}
      />
      <ThreeMoves />
      <RulesChecklist />
      <RunSheet explorerUrl={explorerUrl} />
    </>
  );
}
