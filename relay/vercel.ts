// The same relay as a Vercel function. The key is a secret of the project, never in the code.
import type { IncomingMessage, ServerResponse } from 'node:http';

import { createRelay } from './handler.ts';
import { answer } from './node.ts';

const relay = createRelay(process.env);

// Vercel sets this header itself: a visitor cannot choose it.
export default (request: IncomingMessage, response: ServerResponse) =>
  answer(relay, request, response, String(request.headers['x-real-ip'] ?? ''));
