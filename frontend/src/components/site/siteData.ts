/**
 * Real, verifiable facts about the deployed project — every address, hash,
 * block or number cited on the site comes from here, nothing is invented.
 * The values below are the live v2 deployment, verified on-chain from the
 * creation-tx receipt. FORGE_TESTS is the single source of truth for the
 * test count; don't hardcode it anywhere else (see FaqPage).
 */
export const DEPLOY_TX =
  '0x363e48ef58db6e72f98859f9d7cb81c9ab5ae517e47dd6dfd156c503571ab9b2';
export const DEPLOY_BLOCK = 4495675;
export const DEPLOY_DATE = '30 Nov 2026';
export const FORGE_TESTS = '139/139';

/** Deployer wallet — the contract owner at deploy time. Fallback for the Owner field until the live RPC owner() read returns, so the hero never sits on a perpetual "Loading…". Live value always wins when present. */
export const DEPLOYER_ADDRESS = '0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34';

export const REPO_URL = 'https://github.com/indirect-b/aevum-tusd8-payments';
export const DORAHACKS_URL = 'https://dorahacks.io/hackathon/qday/detail';
export const QDAY_URL = 'https://qday.io/builder-challenge';
