import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';

import { artifacts } from 'hardhat';
import {
  decodeFunctionData,
  encodeFunctionResult,
  toEventSelector,
  toFunctionSelector,
  type AbiEvent,
  type AbiFunction,
  type Hex,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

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

/** A made-up network: 40 traps exist, and every transaction would fail. Nothing leaves this computer. */
describe('relay, limits of the demo account', () => {
  const key = generatePrivateKey();
  const team = privateKeyToAccount(key).address;
  const trap = {
    partners: Array.from({ length: 3 }, () => privateKeyToAccount(generatePrivateKey()).address),
    secret: HANDLE,
    reward: HANDLE,
    proof: '0x01',
  };

  async function openTrap(network: { balance: bigint; deadlineIn: number }, visitors = ['visitor']) {
    const asked: bigint[] = [];
    const answer = (method: string, params: [{ data: Hex }]) => {
      if (method === 'eth_getBalance') return `0x${network.balance.toString(16)}`;
      if (method === 'eth_gasPrice') return '0x5f5e100';
      if (method !== 'eth_call') return undefined;
      const call = decodeFunctionData({ abi: moletrapAbi, data: params[0].data });
      if (call.functionName === 'trapCount') {
        return encodeFunctionResult({ abi: moletrapAbi, functionName: 'trapCount', result: 40n });
      }
      asked.push(call.args![0] as bigint);
      const deadline = BigInt(Math.floor(Date.now() / 1000) + network.deadlineIn);
      return encodeFunctionResult({
        abi: moletrapAbi,
        functionName: 'getTrap',
        result: [team, deadline, 1n, 1n, 0n, 3n, ''],
      });
    };
    const server = createServer(async (request, response) => {
      let text = '';
      for await (const part of request) text += part;
      const { id, method, params } = JSON.parse(text);
      const result = answer(method, params);
      const body = result ? { result } : { error: { code: 3, message: 'execution reverted' } };
      response.setHeader('content-type', 'application/json').end(JSON.stringify({ jsonrpc: '2.0', id, ...body }));
    });
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const relay = createRelay({ RELAY_PRIVATE_KEY: key, BSC_TESTNET_RPC_URL: url });
      let response!: Response;
      for (const visitor of visitors) response = await relay(post('/api/trap', trap), visitor);
      return { status: response.status, error: ((await response.json()) as { error: string }).error, asked };
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }

  it('stops at 30 traps an hour, and starts again when the 30th last one is closed', async () => {
    const busy = await openTrap({ balance: 10n ** 18n, deadlineIn: 60 });
    assert.deepEqual(busy.asked, [10n]);
    assert.equal(busy.status, 503);
    assert.match(busy.error, /Too many traps this hour/);

    const calm = await openTrap({ balance: 10n ** 18n, deadlineIn: -60 });
    assert.equal(calm.status, 400);
    assert.match(calm.error, /The contract refuses this/);
  });

  it('gives 6 traps an hour to a visitor, without blocking the others', async () => {
    const network = { balance: 10n ** 18n, deadlineIn: -60 };
    const greedy = Array.from({ length: 7 }, () => 'greedy');
    assert.equal((await openTrap(network, greedy.slice(1))).status, 400);
    const seventh = await openTrap(network, greedy);
    assert.equal(seventh.status, 429);
    assert.match(seventh.error, /You opened many traps/);
    assert.equal((await openTrap(network, [...greedy, 'calm'])).status, 400);
  });

  it('keeps a reserve for the traps already open', async () => {
    const poor = await openTrap({ balance: 10n ** 15n - 1n, deadlineIn: -60 });
    assert.equal(poor.status, 503);
    assert.match(poor.error, /out of test BNB/);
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
