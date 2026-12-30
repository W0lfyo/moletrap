// The wallet that pays in the demo. Nothing here reaches the Zcash network.
import assert from 'node:assert/strict';
import { createServer } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';

import { practiceWallet, type openPractice } from '../relay/practice.ts';
import { openBridge } from '../scripts/zcash/bridge.ts';
import { PRACTICE, ZCASH } from '../shared/moletrap.ts';

describe('practice wallet', () => {
  /** A made-up wallet: these accounts have no money ready. */
  function made(busy: number[]) {
    const tried: number[] = [];
    const sent: unknown[] = [];
    let open = 0;
    const wallet = (async (_words: string, [index]: number[], work: (accounts: unknown[]) => Promise<unknown>) => {
      assert.equal(++open, 1, 'two payments at the same time');
      tried.push(index);
      await new Promise((resolve) => setTimeout(resolve, 5));
      const pay = async (transfers: unknown) => (busy.includes(index) ? undefined : (sent.push(transfers), `paid by ${index}`));
      const result = await work([{ pay }]);
      open--;
      return result;
    }) as unknown as typeof openPractice;
    return { pay: practiceWallet('words', wallet), tried, sent };
  }

  it('pays our relay, and nobody else', async () => {
    const { pay, sent } = made([]);
    await pay('a report', 12);
    assert.deepEqual(sent, [[{ to: ZCASH.address, amount: ZCASH.price, memo: 'a report' }]]);
  });

  it('changes account with each trap, and never uses the one that holds the reserve', async () => {
    const { pay, tried } = made([]);
    for (let trap = 0; trap <= PRACTICE.accounts; trap++) await pay('a report', trap);
    assert.deepEqual(tried, [1, 2, 3, 4, 5, 6, 7, 8, 1]);
  });

  it('tries two other accounts when one is busy, then gives up', async () => {
    const { pay, tried } = made([8, 1]);
    assert.equal(await pay('a report', 7), 'paid by 2');
    assert.deepEqual(tried, [8, 1, 2]);
    await assert.rejects(made([1, 2, 3]).pay('a report', 0), /busy or empty/);
  });

  it('makes one payment at a time, and goes on after a failure', async () => {
    const { pay } = made([1, 2, 3]);
    const [first, second] = await Promise.allSettled([pay('a report', 0), pay('a report', 4)]);
    assert.equal(first.status, 'rejected');
    assert.deepEqual(second, { status: 'fulfilled', value: 'paid by 5' });
  });
});

describe('bridge to the Zcash server', () => {
  const message = (bytes: Buffer) => Buffer.concat([Buffer.from([0, 0, 0, 0, bytes.length]), bytes]);

  /** A made-up server, in plain gRPC. */
  async function ask(method: string, answer: Buffer[], status: string) {
    let received = Buffer.alloc(0);
    const server = createServer();
    server.on('stream', async (stream, headers) => {
      assert.equal(headers['content-type'], 'application/grpc');
      for await (const part of stream) received = Buffer.concat([received, part]);
      stream.respond({ ':status': 200, 'content-type': 'application/grpc' }, { waitForTrailers: true });
      stream.on('wantTrailers', () => stream.sendTrailers({ 'grpc-status': status }));
      for (const part of answer) stream.write(part);
      stream.end();
    });
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const bridge = openBridge(url);
    try {
      const body = message(Buffer.from('question')).toString('base64');
      const response = await bridge.fetch(`${url}/service/${method}`, { method: 'POST', body });
      return { received, answer: Buffer.from(await response.text(), 'base64') };
    } finally {
      bridge.close();
      server.close();
    }
  }
  const end = (status: string) => Buffer.concat([Buffer.from([0x80, 0, 0, 0, 13 + status.length + 1]), Buffer.from(`grpc-status:${status}\r\n`)]);

  it('carries the messages both ways, cut anywhere, and puts the status at the end', async () => {
    const whole = message(Buffer.from('a long answer, from the server'));
    const { received, answer } = await ask('GetBlock', [whole.subarray(0, 7), whole.subarray(7, 8), whole.subarray(8)], '0');
    assert.deepEqual(received, message(Buffer.from('question')));
    assert.deepEqual(answer, Buffer.concat([whole, end('0')]));
  });

  it('reports a transaction that does not exist as the server does', async () => {
    assert.deepEqual((await ask('GetTransaction', [], '5')).answer, end('5'));
  });

  it('gives the version that the library knows, and only there', async () => {
    const info = message(Buffer.from('\x92\x01\x06v0.7.0', 'latin1'));
    const known = message(Buffer.from('\x92\x01\x06v0.6.0', 'latin1'));
    assert.deepEqual((await ask('GetLightdInfo', [info], '0')).answer, Buffer.concat([known, end('0')]));
    assert.deepEqual((await ask('GetBlock', [info], '0')).answer, Buffer.concat([info, end('0')]));
  });
});
