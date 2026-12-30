// The practice wallet of the demo. Shows its accounts, and creates it the first time. The 24 words stay in .env.
//   npm run practice-wallet            the address to fill from a faucet, and the money of each account
//   npm run practice-wallet -- share   shares the money of account 0 between the accounts that pay
import { appendFileSync, existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';

import { openPractice } from '../relay/practice.ts';
import { PRACTICE } from '../shared/moletrap.ts';
import { newWords } from '../shared/secret.ts';
import { formatUnits } from 'viem';

if (existsSync('.env')) loadEnvFile('.env');
if (!process.env.ZEC_PRACTICE_WORDS) {
  process.env.ZEC_PRACTICE_WORDS = newWords();
  appendFileSync('.env', `\nZEC_PRACTICE_WORDS=${process.env.ZEC_PRACTICE_WORDS}\n`, { mode: 0o600 });
  console.log('New practice wallet: its words are in .env, and nowhere else.');
}

const zec = (amount: bigint) => `${formatUnits(amount, 8)} ZEC`;
/** More than the fee of a payment to all the accounts. */
const FEE = 100_000n;
const indexes = Array.from({ length: PRACTICE.accounts + 1 }, (_, i) => i);

await openPractice(process.env.ZEC_PRACTICE_WORDS, indexes, async (accounts) => {
  const [first, ...others] = accounts;
  console.log(`Fill this address with test ZEC: ${await first.address()}`);
  const balances = await Promise.all(accounts.map((account) => account.balance()));
  balances.forEach(({ ready, total }, i) => console.log(`Account ${i}: ${zec(total)}${ready < total ? `, ${zec(ready)} ready` : ''}`));
  if (process.argv[2] !== 'share') return;
  const amount = (balances[0].ready - FEE) / BigInt(others.length);
  if (amount < 1_000_000n) throw new Error('Account 0 holds too little to share.');
  const [one, ...rest] = await Promise.all(others.map(async (account) => ({ to: await account.address(), amount })));
  console.log(`${zec(amount)} to each account that pays: ${await first.pay([one, ...rest])}`);
});
process.exit(0);
