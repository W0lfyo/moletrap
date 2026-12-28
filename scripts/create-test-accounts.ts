// Creates four throwaway accounts for BSC testnet and writes their keys to .env.
// Prints the public addresses only.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const roles = ['TEAM', 'WITNESS', 'STRANGER', 'RELAY'];

if (existsSync('.env')) {
  console.error('.env already exists: nothing was changed.');
  process.exit(1);
}

let env = readFileSync('.env.example', 'utf8');
for (const role of roles) {
  const key = generatePrivateKey();
  env = env.replace(`${role}_PRIVATE_KEY=`, `${role}_PRIVATE_KEY=${key}`);
  console.log(`${role.padEnd(8)} ${privateKeyToAccount(key).address}`);
}
writeFileSync('.env', env, { flag: 'wx', mode: 0o600 });
console.log('Keys saved in .env (ignored by git).');
