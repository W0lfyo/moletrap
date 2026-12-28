// Downloads a transaction from a public Zcash testnet server (lightwalletd, gRPC over HTTP/2).
import { connect } from 'node:http2';

const SERVER = 'https://testnet.zec.rocks:443';
const METHOD = '/cash.z.wallet.sdk.rpc.CompactTxStreamer/GetTransaction';

export async function fetchTransaction(id: string): Promise<{ bytes: Uint8Array; block: number }> {
  if (!/^[0-9a-f]{64}$/.test(id)) throw new Error('A Zcash transaction id has 64 characters.');
  // Field 3 of the request is the id, last byte first.
  const query = Buffer.concat([Buffer.from([3 << 3 | 2, 32]), Buffer.from(id, 'hex').reverse()]);
  const frame = Buffer.concat([Buffer.alloc(5), query]);
  frame.writeUInt32BE(query.length, 1);

  const answer = await new Promise<Buffer>((resolve, reject) => {
    const session = connect(SERVER);
    const fail = (reason: string) => {
      session.destroy();
      reject(new Error(`The Zcash testnet server ${reason}.`));
    };
    session.setTimeout(20_000, () => fail('does not answer'));
    session.on('error', () => fail('cannot be reached'));
    const request = session.request({ ':method': 'POST', ':path': METHOD, 'content-type': 'application/grpc', te: 'trailers' });
    const parts: Buffer[] = [];
    let status: unknown;
    const readStatus = (headers: Record<string, unknown>) => (status = headers['grpc-status'] ?? status);
    request.on('response', readStatus).on('trailers', readStatus);
    request.on('data', (part: Buffer) => parts.push(part));
    request.on('end', () => {
      if (status !== undefined && status !== '0') return fail('does not know this transaction');
      session.close();
      resolve(Buffer.concat(parts).subarray(5));
    });
    request.end(frame);
  });

  // The answer has two fields: 1, the bytes of the transaction; 2, its block.
  let position = 0;
  const number = () => {
    let [value, shift] = [0, 0];
    for (;;) {
      const byte = answer[position++];
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
      shift += 7;
    }
  };
  let bytes = new Uint8Array();
  let block = 0;
  while (position < answer.length) {
    const tag = number();
    const value = number();
    if (tag === (2 << 3)) block = value;
    if ((tag & 7) !== 2) continue;
    if (tag >> 3 === 1) bytes = Uint8Array.from(answer.subarray(position, position + value));
    position += value;
  }
  // An unconfirmed transaction has no block, or a huge number that means "none".
  if (block === 0 || block > 2 ** 32) throw new Error('This transaction is not in a block yet.');
  return { bytes, block };
}
