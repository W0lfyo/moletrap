// The verdict of a report, as Zama signs it for everybody. The relay reads it to write the result of a paid report on chain.
import { bscTestnet as zamaBscTestnet } from '@fhevm/sdk/chains';
import { createFhevmBaseClient, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import type { Hex } from 'viem';

type PublicClient = Parameters<typeof createFhevmBaseClient>[0]['publicClient'];
/** `handle` is the encrypted number of the leaker. */
export type ReadVerdict = (handle: Hex) => Promise<{ leaker: number; proof: Hex }>;

/** Zama needs a few seconds after the report. */
const TRIES = 4;

export function verdictReader(publicClient: PublicClient): ReadVerdict {
  let client: ReturnType<typeof createFhevmBaseClient> | undefined;
  const read = async (handle: Hex) => {
    if (client === undefined) {
      setFhevmRuntimeConfig({});
      client = createFhevmBaseClient({ chain: zamaBscTestnet, publicClient });
    }
    await client.ready;
    const { clearValues, checkSignaturesArgs } = await client.decryptPublicValuesWithSignatures({ encryptedValues: [handle] });
    return { leaker: Number(clearValues[0].value), proof: checkSignaturesArgs.decryptionProof as Hex };
  };
  return async (handle) => {
    for (let left = TRIES - 1; ; left--) {
      try {
        return await read(handle);
      } catch (error) {
        if (left === 0) throw error;
        await new Promise((resolve) => setTimeout(resolve, 2_000));
      }
    }
  };
}
