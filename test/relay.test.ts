import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { artifacts } from 'hardhat';
import { toFunctionSelector, toEventSelector, type AbiEvent, type AbiFunction } from 'viem';
import { generatePrivateKey } from 'viem/accounts';

import { createRelay } from '../relay/handler.ts';
import { moletrapAbi } from '../shared/moletrap.ts';

const HANDLE = `0x${'11'.repeat(32)}`;
const post = (path: string, body: unknown) =>
  new Request(`http://localhost${path}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

/** These requests are refused before any call to the network. */
describe('relay', () => {
  const relay = createRelay({ RELAY_PRIVATE_KEY: generatePrivateKey() });
  const refused = async (request: Request, status: number, message: RegExp) => {
    const response = await relay(request, crypto.randomUUID());
    assert.equal(response.status, status);
    assert.match(((await response.json()) as { error: string }).error, message);
  };

  it('refuses unknown paths, methods and broken requests', async () => {
    await refused(post('/api/withdraw', {}), 404, /Unknown/);
    await refused(new Request('http://localhost/api/report'), 405, /POST/);
    await refused(post('/api/report', 'not json'), 400, /JSON/);
    await refused(post('/api/report', '[]'), 400, /JSON/);
    await refused(post('/api/report', 'x'.repeat(30_000)), 413, /Too much/);
  });

  it('never forwards a leak without its mask or its proof', async () => {
    const report = { trapId: 0, leak: HANDLE, mask: HANDLE, proof: '0x01' };
    await refused(post('/api/report', { ...report, mask: undefined }), 400, /encrypted value/);
    await refused(post('/api/report', { ...report, leak: '0x12' }), 400, /encrypted value/);
    await refused(post('/api/report', { ...report, proof: '0x' }), 400, /proof/);
    await refused(post('/api/report', { ...report, trapId: -1 }), 400, /number/);
    await refused(post('/api/trap', { partners: [HANDLE] }), 400, /3 partner/);
  });

  it('slows down a visitor who sends too much, not the others', async () => {
    const send = (visitor: string) => relay(post('/api/report', {}), visitor);
    for (let i = 0; i < 12; i++) assert.equal((await send('busy')).status, 400);
    assert.equal((await send('busy')).status, 429);
    assert.equal((await send('calm')).status, 400);
  });

  it('says it when it has no account', async () => {
    const response = await createRelay({})(new Request('http://localhost/api/relay'), 'x');
    assert.equal(response.status, 503);
  });
});

describe('contract description used by the site and the relay', () => {
  it('matches the compiled contract', async () => {
    const { abi } = await artifacts.readArtifact('Moletrap');
    const compiled = new Set<string>();
    for (const item of abi as readonly (AbiFunction | AbiEvent)[]) {
      if (item.type === 'function') compiled.add(toFunctionSelector(item));
      if (item.type === 'event') compiled.add(toEventSelector(item));
    }
    for (const item of moletrapAbi) {
      assert.ok(compiled.has(item.type === 'function' ? toFunctionSelector(item) : toEventSelector(item)), item.name);
    }
  });

  it('points to the deployment of the recorded run', () => {
    const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(read('evidence/full-flow.json').contract, read('deployments/bsc-testnet.json').address);
  });
});
