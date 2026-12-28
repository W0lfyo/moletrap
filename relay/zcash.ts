// The payments that the relay receives on the Zcash testnet. It finds them alone: a witness never says "this one is mine".
import { recentTransactions } from '../scripts/zcash/lightwalletd.ts';
import { incomingKey, parseViewingKey, receivedIn, type Received } from '../scripts/zcash/orchard.ts';

export type ZecPayment = Received & { id: string };

/** More than an hour of blocks, the life of a demo trap: a testnet block takes between 30 and 75 seconds. */
const BLOCKS = 150;

/** Returns a function that lists the payments received in the last blocks. Each transaction is opened once. */
export function zecPayments(viewingKey: string): () => Promise<ZecPayment[]> {
  const key = incomingKey(parseViewingKey(viewingKey));
  let opened = new Map<string, ZecPayment[]>();
  return async () => {
    if (opened.size > 5_000) opened = new Map();
    for (const { id, bytes } of await recentTransactions(BLOCKS, (id) => opened.has(id))) {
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
