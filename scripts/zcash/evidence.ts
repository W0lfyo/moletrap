// The recorded runs with ZEC, and the viewing key that the contract keeps.
import { readFileSync } from 'node:fs';

import type { Address } from 'viem';

import { chain, contract } from '../../web/src/chain.ts';
import type { Disclosure } from './orchard.ts';

const read = (file: string) => JSON.parse(readFileSync(`evidence/${file}.json`, 'utf8'));

export const fundedRun = () => read('funded-run') as { contract: Address; trapId: number };

/** The Zcash transactions that this wallet sent. */
export const payments = () => (read('zcash') as { payments: string[] }).payments;

/** A report sent from the site inside a ZEC payment, with what opens this payment and no other. */
export type PaidReport = { trapId: number; reportId: number; leaker: number; zcashPayment: string; opening: Disclosure };
export const paidReport = () => read('zec-site') as PaidReport;

/**
 * Traps with everything: the team fills the reward, a witness pays its report in ZEC, then moves the reward.
 * The first one had three versions to compare. The second one was played by hand, from the site, with Noir Wallet.
 */
export const fullLoops = () => ['zec-three', 'zec-loop'].map((file) => read(file) as PaidReport & { rewardMoved: { recipient: string } });

/** The viewing key of the reward, as anyone reads it on BSC testnet. */
export async function keyOfLastRun(): Promise<string> {
  const { contract: address, trapId } = fundedRun();
  const trap = await chain.readContract({ ...contract, address, functionName: 'getTrap', args: [BigInt(trapId)] });
  return trap[6];
}
