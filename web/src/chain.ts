// Reads the contract on BSC testnet, from the browser. No Zama here: the pages that only read stay light.
import { ContractFunctionRevertedError, createPublicClient, fallback, http, type Address, type BaseError, type Hex } from 'viem';
import { bscTestnet } from 'viem/chains';

import { BOND_STATUS, MOLETRAP, moletrapAbi } from '../../shared/moletrap.ts';

export const chain = createPublicClient({
  chain: bscTestnet,
  batch: { multicall: true },
  transport: fallback([http('https://bsc-testnet-rpc.publicnode.com'), http()]),
});
export const contract = { address: MOLETRAP, abi: moletrapAbi } as const;

const reverted = (error: unknown) =>
  (error as BaseError).walk?.((cause) => cause instanceof ContractFunctionRevertedError) != null;

/** The report sent with this mask, or undefined if it never reached the chain. */
export async function findReport(maskHandle: Hex): Promise<number | undefined> {
  try {
    return Number(await chain.readContract({ ...contract, functionName: 'reportOf', args: [maskHandle] }));
  } catch (error) {
    if (reverted(error)) return undefined;
    throw error;
  }
}

export type Trap = {
  id: number;
  team: Address;
  /** In seconds. */
  deadline: number;
  bond: bigint;
  stake: bigint;
  openReports: number;
  partners: number;
  /** The public text about the reward. */
  text: string;
};
export type Partner = { number: number; account: Address; payer: Address; status: (typeof BOND_STATUS)[number]; version: Hex };

export const isOpen = (trap: Trap) => trap.deadline * 1000 > Date.now();

export async function getTrap(id: number): Promise<Trap> {
  try {
    const [team, deadline, bond, stake, openReports, partners, text] = await chain.readContract({
      ...contract,
      functionName: 'getTrap',
      args: [BigInt(id)],
    });
    return { id, team, deadline: Number(deadline), bond, stake, openReports: Number(openReports), partners: Number(partners), text };
  } catch (error) {
    if (reverted(error)) throw new Error(`There is no trap ${id}.`);
    throw error;
  }
}

export const getPartners = (trap: Trap): Promise<Partner[]> =>
  Promise.all(
    Array.from({ length: trap.partners }, async (_, i) => {
      const [account, payer, status, version] = await chain.readContract({
        ...contract,
        functionName: 'getPartner',
        args: [BigInt(trap.id), BigInt(i + 1)],
      });
      return { number: i + 1, account, payer, status: BOND_STATUS[status], version };
    }),
  );

/** The open traps among the last ones, newest first. */
export async function openTraps(last = 40): Promise<Trap[]> {
  const count = Number(await chain.readContract({ ...contract, functionName: 'trapCount' }));
  const ids = Array.from({ length: Math.min(count, last) }, (_, i) => count - 1 - i);
  return (await Promise.all(ids.map(getTrap))).filter(isOpen);
}
