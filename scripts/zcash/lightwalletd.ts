// Downloads transactions from a public Zcash testnet server (lightwalletd, gRPC over HTTP/2).
import { connect, type ClientHttp2Session } from 'node:http2';

const SERVER = 'https://testnet.zec.rocks:443';
const SERVICE = '/cash.z.wallet.sdk.rpc.CompactTxStreamer';

/** The transaction may come later, or not exist at all. */
export class NotInBlock extends Error {}

/** Opens one connection for all the calls of `work`. */
async function connected<T>(work: (ask: ReturnType<typeof asker>) => Promise<T>): Promise<T> {
  const session = connect(SERVER);
  // The failure is reported by the calls. Without this line, it would also stop the program.
  session.on('error', () => undefined);
  try {
    return await work(asker(session));
  } finally {
    session.destroy();
  }
}

/** Calls the server, and returns the messages of its answer. */
const asker = (session: ClientHttp2Session) => (method: string, query: Uint8Array) =>
  new Promise<Uint8Array[]>((resolve, reject) => {
    const fail = (reason: string) => reject(new Error(`The Zcash testnet server ${reason}.`));
    const request = session.request({ ':method': 'POST', ':path': `${SERVICE}/${method}`, 'content-type': 'application/grpc', te: 'trailers' });
    const parts: Buffer[] = [];
    let status: unknown;
    const readStatus = (headers: Record<string, unknown>) => (status = headers['grpc-status'] ?? status);
    request.setTimeout(20_000, () => {
      fail('does not answer');
      request.close();
    });
    request.on('error', () => fail('cannot be reached'));
    request.on('response', readStatus).on('trailers', readStatus);
    request.on('data', (part: Buffer) => parts.push(part));
    request.on('end', () => {
      if (status !== undefined && status !== '0') return reject(new NotInBlock('The Zcash testnet server does not know this transaction.'));
      const all = Buffer.concat(parts);
      const messages: Uint8Array[] = [];
      // Each message comes after one byte and its length on four bytes.
      for (let at = 0; at + 5 <= all.length; ) {
        const end = at + 5 + all.readUInt32BE(at + 1);
        messages.push(Uint8Array.from(all.subarray(at + 5, end)));
        at = end;
      }
      resolve(messages);
    });
    const frame = Buffer.concat([Buffer.alloc(5), query]);
    frame.writeUInt32BE(query.length, 1);
    request.end(frame);
  });

type Ask = ReturnType<typeof asker>;

/** Numbers and bytes of a protobuf message, with the number of their field. */
function* fieldsOf(message: Uint8Array): Generator<[field: number, value: number | Uint8Array]> {
  let position = 0;
  const number = () => {
    let [value, shift] = [0, 0];
    for (;;) {
      const byte = message[position++];
      if (byte === undefined) throw new Error('The answer of the Zcash testnet server is cut.');
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
      shift += 7;
    }
  };
  while (position < message.length) {
    const tag = number();
    const value = number();
    if ((tag & 7) === 2) yield [tag >> 3, message.slice(position, (position += value))];
    else yield [tag >> 3, value];
  }
}
const field = <T extends number | Uint8Array>(message: Uint8Array, wanted: number) =>
  [...fieldsOf(message)].find(([field]) => field === wanted)?.[1] as T | undefined;

function numberField(field: number, value: number): number[] {
  const bytes = [field << 3];
  for (; value > 127; value = Math.floor(value / 128)) bytes.push((value % 128) | 128);
  return [...bytes, value];
}
const bytesField = (field: number, bytes: ArrayLike<number>) => [(field << 3) | 2, bytes.length, ...Array.from(bytes)];

/** `id` in the order of the chain: last byte first. */
async function download(ask: Ask, id: Uint8Array): Promise<{ bytes: Uint8Array; block: number }> {
  const [answer] = await ask('GetTransaction', Uint8Array.from(bytesField(3, id)));
  const block = field<number>(answer, 2) ?? 0;
  // An unconfirmed transaction has no block, or a huge number that means "none".
  if (block === 0 || block > 2 ** 32) throw new NotInBlock('This transaction is not in a block yet.');
  return { bytes: field<Uint8Array>(answer, 1) ?? new Uint8Array(), block };
}

export async function fetchTransaction(id: string) {
  if (!/^[0-9a-f]{64}$/.test(id)) throw new Error('A Zcash transaction id has 64 characters.');
  return connected((ask) => download(ask, Buffer.from(id, 'hex').reverse()));
}

/** Private payments of the newest format, in the compact blocks of the server. */
const [TRANSACTIONS, PRIVATE_PARTS] = [7, 9];

const rangeOf = (first: number, last: number) =>
  Uint8Array.from([first, last].flatMap((height, i) => bytesField(i + 1, numberField(1, height))));
/** The id of a transaction in a compact block, as explorers write it. */
const idOf = (transaction: Uint8Array) => Buffer.from(field<Uint8Array>(transaction, 2)!).reverse().toString('hex');
const transactionsOf = (block: Uint8Array) =>
  [...fieldsOf(block)].filter(([field]) => field === TRANSACTIONS).map(([, transaction]) => transaction as Uint8Array);

const BLOCKS_PER_CALL = 5_000;
const DOWNLOADS = 40;

/**
 * Where these nullifiers appear on chain, from a block to the last one. No nullifier is sent to the server.
 * Undefined when there are more than `most` blocks to read.
 */
export async function findSpent(nullifiers: string[], first: number, most: number) {
  return connected(async (ask) => {
    const [tip] = await ask('GetLatestBlock', new Uint8Array());
    const last = field<number>(tip, 1)!;
    if (last - first > most) return undefined;
    const spent = new Map<string, { payment: string; block: number }>();
    const starts = Array.from({ length: Math.max(0, Math.ceil((last + 1 - first) / BLOCKS_PER_CALL)) }, (_, i) => first + i * BLOCKS_PER_CALL);
    const work = async () => {
      for (let start = starts.shift(); start !== undefined; start = starts.shift()) {
        for (const block of await ask('GetBlockRange', rangeOf(start, Math.min(start + BLOCKS_PER_CALL - 1, last)))) {
          for (const transaction of transactionsOf(block)) {
            for (const [kind, part] of fieldsOf(transaction)) {
              if (kind !== PRIVATE_PARTS) continue;
              const nullifier = Buffer.from(field<Uint8Array>(part as Uint8Array, 1)!).toString('hex');
              if (nullifiers.includes(nullifier)) spent.set(nullifier, { payment: idOf(transaction), block: field<number>(block, 2)! });
            }
          }
        }
      }
    };
    await Promise.all([work(), work(), work()]);
    return { last, spent };
  });
}

/**
 * Every transaction with private payments in the last blocks, except those that `known` accepts.
 * All of them are downloaded, so the server does not learn which ones matter to us.
 */
export async function recentTransactions(blocks: number, known: (id: string) => boolean) {
  return connected(async (ask) => {
    const [tip] = await ask('GetLatestBlock', new Uint8Array());
    const last = field<number>(tip, 1)!;
    const ids = (await ask('GetBlockRange', rangeOf(last - blocks + 1, last)))
      .flatMap(transactionsOf)
      .filter((transaction) => field(transaction, PRIVATE_PARTS) !== undefined)
      .map((transaction) => field<Uint8Array>(transaction, 2)!)
      .map((bytes) => ({ bytes, id: Buffer.from(bytes).reverse().toString('hex') }))
      .filter(({ id }) => !known(id));
    const found: { id: string; bytes: Uint8Array; block: number }[] = [];
    // Among thousands of questions, the server refuses one from time to time: it answers the second time.
    const patiently = (id: Uint8Array) =>
      download(ask, id).catch(() => new Promise((resolve) => setTimeout(resolve, 1_000)).then(() => download(ask, id)));
    const work = async () => {
      for (let next = ids.pop(); next !== undefined; next = ids.pop()) found.push({ id: next.id, ...(await patiently(next.bytes)) });
    };
    await Promise.all(Array.from({ length: DOWNLOADS }, work));
    return found;
  });
}
