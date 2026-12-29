// Runs the site and the relay on this computer: npm start, then http://localhost:5180
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

import { SECURITY_HEADERS } from './headers.ts';
import { createRelay } from './handler.ts';
import { answer } from './node.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
if (existsSync(join(root, '.env'))) loadEnvFile(join(root, '.env'));

const site = join(root, 'dist');
const port = Number(process.env.PORT ?? 5180);
const relay = createRelay(process.env);
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};

createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${port}`);
  if (url.pathname.startsWith('/api/')) {
    return answer(relay, request, response, request.socket.remoteAddress ?? '');
  }
  const path = decodeURIComponent(url.pathname);
  // The pages have short addresses, as on the public site: /report is report.html.
  const file = normalize(join(site, path === '/' ? 'index.html' : extname(path) === '' ? `${path}.html` : path));
  const content = file.startsWith(site + sep) ? await readFile(file).catch(() => undefined) : undefined;
  if (content === undefined) return void response.writeHead(404).end('Not found');
  response
    .writeHead(200, { ...SECURITY_HEADERS, 'content-type': types[extname(file)] ?? 'application/octet-stream' })
    .end(content);
}).listen(port, '127.0.0.1', () => console.log(`Moletrap: http://localhost:${port}`));
