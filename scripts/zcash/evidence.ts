// The run with a funded Zcash wallet: what was recorded, and the viewing key that the contract keeps.
import { readFileSync } from 'node:fs';

import type { Address, Hex } from 'viem';

import { chain, contract } from '../../web/src/zama.ts';

const read = (file: string) => JSON.parse(readFileSync(`evidence/${file}.json`, 'utf8'));

export const fundedRun = () => read('funded-run') as { contract: Address; trapId: number; rightReportId?: number };

/** `witnessMask` is published once the wallet is empty: it opens the 24 words that the contract gave. */
export const zcashEvidence = () => read('zcash') as { payments: string[]; witnessMask: Hex | null };

/** The viewing key of the reward, as anyone reads it on BSC testnet. */
export async function keyOfLastRun(): Promise<string> {
  const { contract: address, trapId } = fundedRun();
  const trap = await chain.readContract({ ...contract, address, functionName: 'getTrap', args: [BigInt(trapId)] });
  return trap[6];
}
