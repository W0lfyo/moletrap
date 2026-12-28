// The money in the reward wallet of a trap: how much a payment put there, and whether it is still there.
import type { RewardState } from '../../shared/reward.ts';
import { fetchTransaction, findSpent } from './lightwalletd.ts';
import { coinsIn, parseViewingKey, partsOf } from './orchard.ts';

/** A team writes this text itself: these limits keep a strange one from taking minutes. */
const MAX_PARTS = 20;
const MAX_BLOCKS = 250_000;
/** The last blocks of a chain can still be replaced: they are read again at the next look. */
const UNSURE_BLOCKS = 20;

/** What is wrong with the wallet of a trap. Any other error comes from the network. */
export class WrongReward extends Error {}

export type Filled = { viewingKey: string; payment: string };

/** Returns a function that looks at the reward again: it then only reads the new blocks. */
export function rewardReader({ viewingKey, payment }: Filled, most = MAX_BLOCKS): () => Promise<RewardState> {
  let known: { coins: ReturnType<typeof coinsIn>; block: number; next: number } | undefined;
  const spent = new Map<string, { payment: string; block: number }>();
  return async () => {
    known ??= await open(viewingKey, payment);
    const { coins, block } = known;
    const found = await findSpent(coins.map((coin) => coin.nullifier), known.next, most);
    if (found === undefined) throw new WrongReward('This payment is too old to be followed here.');
    for (const [nullifier, where] of found.spent) spent.set(nullifier, where);
    known.next = Math.max(known.next, found.last - UNSURE_BLOCKS);
    const sum = (list: typeof coins) => String(list.reduce((total, coin) => total + coin.amount, 0n));
    return {
      filled: sum(coins),
      left: sum(coins.filter((coin) => !spent.has(coin.nullifier))),
      payment,
      block,
      spent: [...spent.values()].sort((a, b) => a.block - b.block)[0],
      checked: { block: found.last, time: new Date().toISOString() },
    };
  };
}

async function open(viewingKey: string, payment: string) {
  const { bytes, block } = await fetchTransaction(payment);
  try {
    if (partsOf(bytes) > MAX_PARTS) throw new Error('This payment has too many parts.');
    const coins = coinsIn(bytes, parseViewingKey(viewingKey));
    if (coins.length === 0) throw new Error('This payment put nothing in this wallet.');
    return { coins, block, next: block };
  } catch (error) {
    throw new WrongReward((error as Error).message);
  }
}
