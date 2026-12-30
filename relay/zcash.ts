// The payments that the relay receives on the Zcash testnet. It finds them alone: a witness never says "this one is mine".
import { recentTransactions } from '../scripts/zcash/lightwalletd.ts';
import { incomingKey, parseViewingKey, receivedIn, type Received } from '../scripts/zcash/orchard.ts';

export type ZecPayment = Received & { id: string };

/** The last blocks, or as many as asked. */
export type ListPayments = (blocks?: number) => Promise<ZecPayment[]>;

/** Several hours: a testnet block takes between 20 and 75 seconds. */
const BLOCKS = 600;
/** More than a day at the pace of December 2026, one block every 24 seconds. Reading them takes about a minute. */
export const DAY_OF_BLOCKS = 4_000;

/** Returns a function that lists the payments received in the last blocks. Each transaction is opened once. */
export function zecPayments(viewingKey: string): ListPayments {
  const key = incomingKey(parseViewingKey(viewingKey));
  let opened = new Map<string, ZecPayment[]>();
  return async (blocks = BLOCKS) => {
    if (opened.size > 20_000) opened = new Map();
    for (const { id, bytes } of await recentTransactions(blocks, (id) => opened.has(id))) {
      opened.set(id, open(id, bytes, key));
    }
    return [...opened.values()].flat();
  };
}

/** Anyone can write anything in a transaction: one that cannot be read must not hide the others. */
function open(id: string, bytes: Uint8Array, key: bigint): ZecPayment[] {
  try {
    return receivedIn(bytes, key).map((payment, i) => ({ ...payment, id: `${id}:${i}` }));
  } catch {
    return [];
  }
}
