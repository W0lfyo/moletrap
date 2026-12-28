// Connects the relay to Node requests: used on this computer and on the public site.
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { createRelay } from './handler.ts';

const MAX_BYTES = 50_000;

export async function answer(
  relay: ReturnType<typeof createRelay>,
  request: IncomingMessage,
  response: ServerResponse,
  visitor: string,
) {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    length += (chunk as Buffer).length;
    if (length > MAX_BYTES) break;
    chunks.push(chunk as Buffer);
  }
  const { method, url } = request;
  const body = method === 'POST' ? Buffer.concat(chunks) : undefined;
  const result = await relay(new Request(new URL(url ?? '/', 'http://relay'), { method, body }), visitor);
  response.writeHead(result.status, Object.fromEntries(result.headers)).end(await result.text());
}
