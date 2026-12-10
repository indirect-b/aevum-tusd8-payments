// Generates a NEW Aevum agent wallet and writes the private key to .env.
// Prints ONLY the public address. Never prints the private key.
// Refuses to overwrite an existing .env (regenerating would orphan the
// allowance granted to the previous address).
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { writeFileSync, existsSync, chmodSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = join(root, '.env');

if (existsSync(envPath)) {
  console.error('ERROR: .env already exists — refusing to generate a new wallet.');
  console.error('Delete .env first ONLY if you intend to abandon the current agent address.');
  process.exit(1);
}

const privateKey = generatePrivateKey();
const account = privateKeyToAccount(privateKey);

writeFileSync(
  envPath,
  `# Aevum agent wallet — PRIVATE. Never commit, never print, never share.\n` +
    `# Funded only by allowance on the v3 contract; the owner grants it.\n` +
    `AGENT_ADDRESS=${account.address}\n` +
    `AGENT_PRIVATE_KEY=${privateKey}\n`,
  { mode: 0o600 },
);
chmodSync(envPath, 0o600);

// ONLY the public address is ever printed.
console.log(`AGENT_ADDRESS=${account.address}`);
