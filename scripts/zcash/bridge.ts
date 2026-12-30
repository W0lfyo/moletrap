// Lets the zcash.js library talk to the public Zcash testnet server.
// The library speaks gRPC-Web when it is given a `fetch`, and this server only speaks plain gRPC: this one translates.
import { connect } from 'node:http2';

/**
 * The library knows the version 0.6 of the server's language, and the server speaks 0.7, which adds fields that we do not use.
 * The number is the field 18 of its presentation, six characters long.
 */
const VERSION = { start: Buffer.from([0x92, 0x01, 0x06]), known: Buffer.from('v0.6.0') };

/** One connection, for one use of the wallet. */
export function openBridge(server: string) {
  const session = connect(server);
  // The failure is reported by the calls. Without this line, it would also stop the program.
  session.on('error', () => undefined);

  const fetch = async (address: string | URL | Request, { body, signal }: RequestInit = {}): Promise<Response> => {
    const path = new URL(address instanceof Request ? address.url : address).pathname;
    const headers = { ':method': 'POST', ':path': path, 'content-type': 'application/grpc', te: 'trailers' };
    const request = session.request(headers, { signal: signal ?? undefined });
    let status: unknown;
    const readStatus = (headers: Record<string, unknown>) => (status = headers['grpc-status'] ?? status);
    const opened = new Promise<void>((resolve, reject) => {
      request.on('response', (headers) => {
        readStatus(headers);
        resolve();
      });
      request.on('error', reject).on('close', () => reject(new Error('The Zcash testnet server closed the connection.')));
    });
    request.on('trailers', readStatus);
    request.end(Buffer.from(await new Response(body).text(), 'base64'));
    await opened;

    /** The answer is text in base 64, cut every three bytes. Its status comes last, as a message of its own. */
    async function* answer() {
      let rest = Buffer.alloc(0);
      for await (const part of request) {
        const known = path.endsWith('/GetLightdInfo') ? withKnownVersion(part) : part;
        const all = Buffer.concat([rest, known]);
        const whole = all.length - (all.length % 3);
        rest = all.subarray(whole);
        if (whole > 0) yield Buffer.from(all.toString('base64', 0, whole));
      }
      const end = Buffer.from(`grpc-status:${status ?? 2}\r\n`);
      yield Buffer.from(Buffer.concat([rest, Buffer.from([0x80, 0, 0, 0, end.length]), end]).toString('base64'));
    }
    const parts = answer();
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const { done, value } = await parts.next();
        if (done) controller.close();
        else controller.enqueue(new Uint8Array(value));
      },
      cancel: () => request.close(),
    });
    return new Response(stream, { headers: { 'content-type': 'application/grpc-web-text+proto' } });
  };
  return { fetch, close: () => session.destroy() };
}

function withKnownVersion(part: Buffer): Buffer {
  const at = part.indexOf(VERSION.start);
  if (at < 0 || part[at + VERSION.start.length] !== 'v'.charCodeAt(0)) return part;
  const copy = Buffer.from(part);
  VERSION.known.copy(copy, at + VERSION.start.length);
  return copy;
}
