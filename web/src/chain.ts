// Reads the contract on BSC testnet, from the browser. No Zama here: the pages that only read stay light.
import { ContractFunctionRevertedError, createPublicClient, fallback, http, type Address, type BaseError, type Hex } from 'viem';
import { bscTestnet } from 'viem/chains';

import { BOND_STATUS, MOLETRAP, moletrapAbi } from '../../shared/moletrap.ts';

export const chain = createPublicClient({
  chain: bscTestnet,
  // Large batches: the list of the open traps reads every trap.
  batch: { multicall: { batchSize: 8_192 } },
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

/** The transaction that wrote the result of a report on chain, and whether it burned a bond. Undefined until then. */
export async function findResult(reportId: number): Promise<{ hash: Hex; burned: boolean } | undefined> {
  const [trapId, , settled] = await chain.readContract({ ...contract, functionName: 'getReport', args: [BigInt(reportId)] });
  if (!settled) return undefined;
  const latest = await chain.getBlockNumber({ cacheTime: 0 });
  // A little more than ten minutes: for a page that has just waited for this result.
  const range = { ...contract, fromBlock: latest > 2_000n ? latest - 2_000n : 0n, toBlock: latest } as const;
  const [[result], bonds] = await Promise.all([
    chain.getContractEvents({ ...range, eventName: 'ReportSettled', args: { reportId: BigInt(reportId) } }),
    chain.getContractEvents({ ...range, eventName: 'BondSeized', args: { trapId } }),
  ]);
  return result && { hash: result.transactionHash, burned: bonds.some(({ transactionHash }) => transactionHash === result.transactionHash) };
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

const trapCount = async () => Number(await chain.readContract({ ...contract, functionName: 'trapCount' }));

/** More than the demo account can pay for. A page never reads more, even if someone opens thousands of traps. */
const MOST_TRAPS = 1_000;

/**
 * The open traps, newest first. Every demo opens a trap for an hour, and a team opens one for weeks: the last few are
 * not enough. The tests give their own chain.
 */
export async function openTraps(countTraps = trapCount, read = getTrap): Promise<Trap[]> {
  const count = await countTraps();
  const ids = Array.from({ length: Math.min(count, MOST_TRAPS) }, (_, i) => count - 1 - i);
  return (await Promise.all(ids.map(read))).filter(isOpen);
}
