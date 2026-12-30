import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, type TestContext } from 'node:test';

import { artifacts } from 'hardhat';
import {
  decodeFunctionData,
  encodeEventTopics,
  encodeFunctionResult,
  keccak256,
  multicall3Abi,
  numberToHex,
  parseTransaction,
  toEventSelector,
  toFunctionSelector,
  type AbiEvent,
  type AbiFunction,
  type Address,
  type Hex,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import { createRelay, FREE_REPORTS_PER_TRAP } from '../relay/handler.ts';
import type { PayInPractice } from '../relay/practice.ts';
import type { ReadVerdict } from '../relay/verdict.ts';
import { DAY_OF_BLOCKS, type ZecPayment } from '../relay/zcash.ts';
import { NotInBlock } from '../scripts/zcash/lightwalletd.ts';
import { WrongReward, type Filled } from '../scripts/zcash/reward.ts';
import { memoToReport, reportToMemo } from '../shared/memo.ts';
import { FUNDED_BY_HAND, MOLETRAP, moletrapAbi, ZCASH } from '../shared/moletrap.ts';
import { writeReward, type RewardState } from '../shared/reward.ts';
import real from './zcash-coins.json' with { type: 'json' };

const HANDLE = `0x${'11'.repeat(32)}`;
/** The first bytes of an error of the contract: what a node answers for a report that does not exist. */
const UNKNOWN_REPORT = toFunctionSelector('UnknownReport()');
/** The answer to many calls at once, one result for each: undefined when the contract refuses. */
const MANY = toFunctionSelector('aggregate3((address,bool,bytes)[])');
const answerAll = (data: Hex, one: (data: Hex) => Hex | undefined) => {
  const { args } = decodeFunctionData({ abi: multicall3Abi, data });
  const calls = args![0] as unknown as readonly { callData: Hex }[];
  const result = calls.map(({ callData }) => one(callData)).map((found) => ({ success: found !== undefined, returnData: found ?? UNKNOWN_REPORT }));
  return encodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', result });
};
const reportAnswer = (trapId: number, relay: Address, settled = true) =>
  encodeFunctionResult({ abi: moletrapAbi, functionName: 'getReport', result: [BigInt(trapId), relay, settled, HANDLE as Hex, HANDLE as Hex] });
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

  it('works without Zcash when its viewing key is missing or damaged', async () => {
    for (const ZEC_RELAY_VIEWING_KEY of [undefined, 'uviewtest1damaged']) {
      const relay = createRelay({ RELAY_PRIVATE_KEY: generatePrivateKey(), ZEC_RELAY_VIEWING_KEY });
      const info = await relay(new Request('http://localhost/api/relay'), 'x');
      assert.equal(((await info.json()) as { zcash: boolean }).zcash, false);
      assert.equal((await relay(post('/api/zcash', {}), 'x')).status, 503);
    }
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

  const report = { trapId: 39, leak: HANDLE, mask: HANDLE, proof: '0x01' };
  /** What a network answers before a call that would succeed. */
  const ACCEPTS: Record<string, object | string> = {
    eth_chainId: '0x61',
    eth_getTransactionCount: '0x1',
    eth_getBlockByNumber: { number: '0xf4240', hash: HANDLE, timestamp: '0x1', gasLimit: '0x1', gasUsed: '0x0', transactions: [] },
    eth_estimateGas: '0x5208',
  };
  /**
   * `accepts`: the contract would take a report. `owner`: who opened the trap, the relay itself in the demo.
   * `past`: the trap and the sender of every report already on chain.
   */
  type Network = { balance: bigint; deadlineIn: number; reports?: number; accepts?: boolean; owner?: Address; past?: [trapId: number, relay: Address][] };
  const openTrap = (network: Network, visitors?: string[]) => ask('/api/trap', trap, network, visitors);
  const sendReport = (network: Network, visitors?: string[]) => ask('/api/report', report, network, visitors);

  async function ask(path: string, body: object, network: Network, visitors = ['visitor'], between = () => {}, payments?: ZecPayment[], pay?: PayInPractice) {
    const asked: (bigint | string)[] = [];
    const answer = (method: string, params: [{ data: Hex; topics: Hex[]; fromBlock: Hex; toBlock: Hex }]) => {
      if (method === 'eth_getBalance') return `0x${network.balance.toString(16)}`;
      if (method === 'eth_gasPrice') return '0x5f5e100';
      if (method === 'eth_blockNumber') return '0xf4240';
      if (network.accepts && method in ACCEPTS) return ACCEPTS[method];
      if (method === 'eth_getLogs') {
        // Only the reports sent by this relay, over an hour of blocks.
        const topics = encodeEventTopics({ abi: moletrapAbi, eventName: 'LeakReported', args: { relay: team } });
        assert.deepEqual([...params[0].topics], topics);
        assert.equal(BigInt(params[0].toBlock) - BigInt(params[0].fromBlock), 8_000n);
        asked.push('reports of the last hour');
        const place = { address: MOLETRAP, blockHash: HANDLE, blockNumber: '0x1', transactionHash: HANDLE, transactionIndex: '0x0', removed: false };
        const [event] = topics;
        return Array.from({ length: network.reports ?? 0 }, (_, i) => ({
          ...place,
          logIndex: `0x${i.toString(16)}`,
          data: '0x',
          topics: [event, HANDLE, HANDLE, topics[3]],
        }));
      }
      if (method !== 'eth_call') return undefined;
      const past = (data: Hex) => {
        const found = network.past?.[Number(decodeFunctionData({ abi: moletrapAbi, data }).args![0])];
        return found && reportAnswer(...found);
      };
      if (params[0].data.startsWith(MANY)) return answerAll(params[0].data, past);
      const call = decodeFunctionData({ abi: moletrapAbi, data: params[0].data });
      if (call.functionName === 'reportOf') return undefined;
      if (call.functionName === 'trapCount') {
        return encodeFunctionResult({ abi: moletrapAbi, functionName: 'trapCount', result: 40n });
      }
      asked.push(call.args![0] as bigint);
      const deadline = BigInt(Math.floor(Date.now() / 1000) + network.deadlineIn);
      return encodeFunctionResult({
        abi: moletrapAbi,
        functionName: 'getTrap',
        result: [network.owner ?? team, deadline, 1n, 1n, 0n, 3n, ''],
      });
    };
    const server = createServer(async (request, response) => {
      let text = '';
      for await (const part of request) text += part;
      const { id, method, params } = JSON.parse(text);
      const result = answer(method, params);
      const body = result ? { result } : { error: network.accepts ? { code: -32601, message: 'method not found' } : { code: 3, message: 'execution reverted' } };
      response.setHeader('content-type', 'application/json').end(JSON.stringify({ jsonrpc: '2.0', id, ...body }));
    });
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const relay = createRelay({ RELAY_PRIVATE_KEY: key, BSC_TESTNET_RPC_URL: url }, payments && (async () => payments), undefined, pay);
      let response!: Response;
      for (const visitor of visitors) {
        response = await relay(post(path, body), visitor);
        between();
      }
      const answer = (await response.json()) as { error: string; payment?: string };
      return { status: response.status, ...answer, asked };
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

  it('stops at 60 reports an hour, for the demo traps and for those that stay open for weeks', async () => {
    for (const deadlineIn of [60, 30 * 86_400]) {
      const busy = await sendReport({ balance: 10n ** 18n, deadlineIn, reports: 60 });
      assert.deepEqual(busy.asked, [39n, 'reports of the last hour']);
      assert.equal(busy.status, 503);
      assert.match(busy.error, /Too many reports this hour/);

      const calm = await sendReport({ balance: 10n ** 18n, deadlineIn, reports: 59 });
      assert.equal(calm.status, 400);
      assert.match(calm.error, /The contract refuses this/);
    }
  });

  it('sends 15 reports an hour for a visitor, without blocking the others', async (test) => {
    // Only the clock moves, so that the limit of 12 requests a minute stays out of the way.
    test.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const network = { balance: 10n ** 18n, deadlineIn: -7200 };
    const minute = () => test.mock.timers.tick(61_000);
    const last = await ask('/api/report', report, network, Array.from({ length: 16 }, () => 'greedy'), minute);
    assert.equal(last.status, 429);
    assert.match(last.error, /You sent many reports/);
    const visitors = [...Array.from({ length: 16 }, () => 'greedy'), 'calm'];
    assert.equal((await ask('/api/report', report, network, visitors, minute)).status, 400);
  });

  it('sends 100 free reports for a trap in its whole life, so that nobody guesses a version for free', async () => {
    const stranger = privateKeyToAccount(generatePrivateKey()).address;
    const network = { balance: 10n ** 18n, deadlineIn: 30 * 86_400 };
    // Those of the other traps and of the other relays do not count, even when there are hundreds.
    const others = Array.from({ length: 450 }, (_, i): [number, Address] => (i % 2 ? [39, stranger] : [7, team]));
    const mine = Array.from({ length: FREE_REPORTS_PER_TRAP }, (): [number, Address] => [39, team]);
    const last = await sendReport({ ...network, past: [...others, ...mine.slice(1)] });
    assert.equal(last.status, 400);
    assert.match(last.error, /The contract refuses this/);
    const full = await sendReport({ ...network, past: [...others, ...mine] });
    assert.equal(full.status, 503);
    assert.match(full.error, /must be paid in ZEC/);
    // 2,097,152 versions: fewer than one chance in a thousand to hit one of 20 partners.
    assert.ok((FREE_REPORTS_PER_TRAP * 20) / 2 ** 21 < 1 / 1_000);
  });

  /** As long as a real one, and for the values of `report`. */
  const proof = `0x0203${HANDLE.slice(2).repeat(2)}${'22'.repeat(196)}` as Hex;

  /** A payment with a report for this trap, as the relay reads it. */
  function payment(trapId: number, amount = ZCASH.price, text?: string): ZecPayment {
    const memo = new Uint8Array(512);
    memo.set(new TextEncoder().encode(text ?? reportToMemo({ trapId, leak: HANDLE as Hex, mask: HANDLE as Hex, proof })));
    return { id: `payment ${trapId}`, amount, memo };
  }

  it('sends the reports paid in ZEC, and drops for good what it cannot send', async () => {
    const paid = [payment(1, ZCASH.price - 1n), payment(2, ZCASH.price, 'thanks!'), payment(3), payment(4)];
    const answer = await ask('/api/zcash', {}, { balance: 10n ** 18n, deadlineIn: -60 }, ['a', 'b'], undefined, paid);
    assert.equal(answer.status, 200);
    // Too small, then not a report: no call. The refusal of trap 3 does not stop trap 4, and the second visit asks nothing.
    const count = 'reports of the last hour';
    assert.deepEqual(answer.asked, [3n, count, 4n, count]);
  });

  it('still sends a paid report when free ones have used up the hour', async () => {
    const network = { balance: 10n ** 18n, deadlineIn: 60, reports: 60 };
    assert.equal((await sendReport(network)).status, 503);
    // The made-up contract refuses it: the relay did try, so the second visit asks nothing.
    const answer = await ask('/api/zcash', {}, network, ['a', 'b'], undefined, [payment(3)]);
    assert.deepEqual(answer.asked, [3n, 'reports of the last hour']);
  });

  it('sends a paid report when the trap has had all its free ones', async () => {
    const past = Array.from({ length: FREE_REPORTS_PER_TRAP }, (): [number, Address] => [3, team]);
    const answer = await ask('/api/zcash', {}, { balance: 10n ** 18n, deadlineIn: 60, past }, ['a', 'b'], undefined, [payment(3)]);
    assert.deepEqual(answer.asked, [3n, 'reports of the last hour']);
  });

  it('keeps a payment for later when even the places of the paid reports are taken', async () => {
    const network = { balance: 10n ** 18n, deadlineIn: 60, reports: 120 };
    const answer = await ask('/api/zcash', {}, network, ['a', 'b'], undefined, [payment(3)]);
    const count = 'reports of the last hour';
    assert.deepEqual(answer.asked, [3n, count, 3n, count]);
  });

  const demo = { balance: 10n ** 18n, deadlineIn: 3_600, accepts: true };
  /** Asks the practice wallet to pay, and lists what it paid. */
  async function practice(network: Network, visitors = ['visitor'], fails = false) {
    const paid: { memo: string; turn: number }[] = [];
    const pay = async (memo: string, turn: number) => {
      if (fails) throw new Error('empty');
      paid.push({ memo, turn });
      return 'a Zcash transaction';
    };
    return { ...(await ask('/api/practice', { ...report, proof }, network, visitors, undefined, [], pay)), paid };
  }

  it('pays in practice ZEC for a visitor of the demo, with the report inside the payment', async () => {
    const { status, payment, paid, asked } = await practice(demo);
    assert.equal(status, 200);
    assert.equal(payment, 'a Zcash transaction');
    assert.deepEqual(paid.map(({ memo }) => memoToReport(new TextEncoder().encode(memo))), [{ ...report, proof }]);
    assert.deepEqual(paid.map(({ turn }) => turn), [39]);
    // Nothing is sent to the contract: only the payment, once on the Zcash chain, can bring the report.
    assert.deepEqual(asked, [39n, 'reports of the last hour']);
  });

  it('never spends practice ZEC outside the demo, too late, or for a report that cannot arrive', async () => {
    const stranger = privateKeyToAccount(generatePrivateKey()).address;
    const refusals: [Network, number, RegExp][] = [
      [{ ...demo, owner: stranger }, 400, /only pays for the traps of the demo/],
      [{ ...demo, deadlineIn: 14 * 60 }, 400, /only pays for the traps of the demo/],
      [{ ...demo, accepts: false }, 400, /The contract refuses this/],
      // The places above 60 stay for the witnesses who pay themselves.
      [{ ...demo, reports: 60 }, 503, /Too many reports this hour/],
    ];
    for (const [network, status, message] of refusals) {
      const answer = await practice(network);
      assert.equal(answer.status, status);
      assert.match(answer.error, message);
      assert.deepEqual(answer.paid, []);
    }
  });

  it('pays three times an hour for a visitor, without blocking the others', async () => {
    const greedy = Array.from({ length: 4 }, () => 'greedy');
    const fourth = await practice(demo, greedy);
    assert.equal(fourth.status, 429);
    assert.equal(fourth.paid.length, 3);
    assert.equal((await practice(demo, [...greedy, 'calm'])).status, 200);
  });

  it('proposes the free way when the practice wallet is empty, or missing', async () => {
    const empty = await practice(demo, undefined, true);
    assert.equal(empty.status, 503);
    assert.match(empty.error, /Report for free instead/);
    const missing = await ask('/api/practice', { ...report, proof }, demo, undefined, undefined, []);
    assert.equal(missing.status, 503);
    assert.match(missing.error, /no practice wallet/);
  });

  it('keeps a reserve for the traps already open', async () => {
    const poor = await openTrap({ balance: 10n ** 15n - 1n, deadlineIn: -60 });
    assert.equal(poor.status, 503);
    assert.match(poor.error, /out of test BNB/);
  });
});

/**
 * The public site runs a copy of the relay for each address, all with the same account. A made-up chain with a waiting
 * list: as a real one, it takes a transaction number once. Nothing leaves this computer.
 */
describe('relay, several copies at once', () => {
  const key = generatePrivateKey();
  const relayAddress = privateKeyToAccount(key).address;
  const report = { trapId: 1, leak: HANDLE, mask: HANDLE, proof: '0x01' };

  /** `lost`: how many transactions the chain accepts, then drops for another one with the same number. */
  async function reportFrom(copies: number, test: TestContext, { refusal = 'nonce too low', lost = 0, broken = '' } = {}) {
    let next = 100;
    let sent = 0;
    const mined = new Map<Hex, { hash: Hex; reportId: bigint }>();
    const receipt = ({ hash, reportId }: { hash: Hex; reportId: bigint }) => ({
      status: '0x1', transactionHash: hash, transactionIndex: '0x0', blockHash: HANDLE, blockNumber: '0x1', from: relayAddress, to: MOLETRAP,
      cumulativeGasUsed: '0x1', gasUsed: '0x1', effectiveGasPrice: '0x1', contractAddress: null, logsBloom: `0x${'00'.repeat(256)}`, type: '0x0',
      logs: [{
        address: MOLETRAP, blockHash: HANDLE, blockNumber: '0x1', transactionHash: hash, transactionIndex: '0x0', logIndex: '0x0', removed: false, data: '0x',
        topics: encodeEventTopics({ abi: moletrapAbi, eventName: 'LeakReported', args: { trapId: 1n, reportId, relay: relayAddress } }),
      }],
    });
    const trap = encodeFunctionResult({ abi: moletrapAbi, functionName: 'getTrap', result: [relayAddress, 9_999_999_999n, 1n, 1n, 0n, 3n, ''] });
    const answers: Record<string, (params: Hex[]) => unknown> = {
      eth_chainId: () => '0x61',
      eth_blockNumber: () => '0xf4240',
      eth_gasPrice: () => '0x5f5e100',
      eth_estimateGas: () => '0xb4fd6',
      eth_getLogs: () => [],
      eth_getTransactionCount: () => numberToHex(next),
      eth_getBlockByNumber: () => ({ number: '0xf4240', hash: HANDLE, timestamp: '0x1', gasLimit: '0x1', gasUsed: '0x0', transactions: [] }),
      // No report on chain yet.
      eth_call: ([call]) => {
        const { data } = call as unknown as { data: Hex };
        return data.startsWith(MANY) ? answerAll(data, () => undefined) : trap;
      },
      eth_getTransactionReceipt: ([hash]) => receipt(mined.get(hash)!),
      eth_sendRawTransaction: ([raw]) => {
        sent++;
        if (broken !== '') throw new Error(broken);
        const nonce = parseTransaction(raw).nonce ?? 0;
        if (nonce !== next) throw new Error(refusal);
        const hash = keccak256(raw);
        // The receipt of the transaction that took its place, as viem gives it.
        mined.set(hash, lost-- > 0 ? { hash: keccak256(hash), reportId: 999n } : { hash, reportId: BigInt(nonce) });
        next++;
        return hash;
      },
    };
    test.mock.method(globalThis, 'fetch', async (_: unknown, { body }: { body: string }) => {
      // Long enough for every copy to ask for its number before the first one sends.
      await new Promise((resolve) => setTimeout(resolve, 10));
      const { id, method, params } = JSON.parse(body);
      try {
        if (answers[method] === undefined) return Response.json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'the method does not exist' } });
        return Response.json({ jsonrpc: '2.0', id, result: answers[method](params) });
      } catch (error) {
        return Response.json({ jsonrpc: '2.0', id, error: { code: -32000, message: (error as Error).message } });
      }
    });
    const responses = await Promise.all(
      Array.from({ length: copies }, (_, i) => createRelay({ RELAY_PRIVATE_KEY: key })(post('/api/report', report), `visitor ${i}`)),
    );
    return Promise.all(responses.map(async (response) => ({ sent, status: response.status, ...((await response.json()) as { reportId?: number }) })));
  }

  it('takes another number when a second copy was faster', async (test) => {
    for (const refusal of ['nonce too low', 'replacement transaction underpriced']) {
      const answers = await reportFrom(3, test, { refusal });
      assert.deepEqual(answers.map(({ status }) => status), [200, 200, 200], refusal);
      assert.deepEqual(answers.map(({ reportId }) => reportId).sort(), [100, 101, 102], refusal);
      test.mock.restoreAll();
    }
  });

  it('never gives a visitor the report of another one, when its transaction was replaced', async (test) => {
    const [answer] = await reportFrom(1, test, { lost: 1 });
    assert.deepEqual([answer.status, answer.reportId], [200, 101]);
  });

  it('does not insist when the refusal has another reason', async (test) => {
    const [answer] = await reportFrom(1, test, { broken: 'insufficient funds' });
    assert.equal(answer.status, 502);
    // Once for each of its two servers.
    assert.equal(answer.sent, 2);
  });
});

/** A made-up chain that keeps the reports it takes, and their results. Zama and Zcash are replaced. */
describe('relay, reports paid in ZEC', () => {
  const key = generatePrivateKey();
  const relayAddress = privateKeyToAccount(key).address;
  const values = [HANDLE, `0x${'33'.repeat(32)}`] as [Hex, Hex];
  const proof = `0x0203${values.map((value) => value.slice(2)).join('')}${'22'.repeat(196)}` as Hex;
  const memo = new Uint8Array(512);
  memo.set(new TextEncoder().encode(reportToMemo({ trapId: 1, leak: values[0], mask: values[1], proof })));
  const paid: ZecPayment = { id: 'a payment', amount: ZCASH.price, memo };

  function network(test: TestContext) {
    const state = { reports: [] as Hex[], settled: [] as [reportId: bigint, leaker: number][], calls: [] as string[], windows: [] as (number | undefined)[] };
    const receipts = new Map<Hex, unknown>();
    const word = (value: bigint | number) => numberToHex(value, { size: 32 });
    const mine = (raw: Hex) => {
      const { data } = parseTransaction(raw);
      const hash = keccak256(raw);
      const call = decodeFunctionData({ abi: moletrapAbi, data: data! });
      state.calls.push(call.functionName);
      const args = call.args as unknown as [bigint, Hex, Hex] & [bigint, number, Hex];
      let topics: unknown[] = [];
      if (call.functionName === 'reportLeak') {
        topics = encodeEventTopics({ abi: moletrapAbi, eventName: 'LeakReported', args: { trapId: args[0], reportId: BigInt(state.reports.length), relay: relayAddress } });
        state.reports.push(args[2]);
      } else {
        state.settled.push([args[0], Number(args[1])]);
      }
      const place = { address: MOLETRAP, blockHash: HANDLE, blockNumber: '0x1', transactionHash: hash, transactionIndex: '0x0', logIndex: '0x0', removed: false, data: '0x' };
      receipts.set(hash, {
        status: '0x1', transactionHash: hash, transactionIndex: '0x0', blockHash: HANDLE, blockNumber: '0x1', from: relayAddress, to: MOLETRAP,
        cumulativeGasUsed: '0x1', gasUsed: '0x1', effectiveGasPrice: '0x1', contractAddress: null, logsBloom: `0x${'00'.repeat(256)}`, type: '0x0',
        logs: topics.length > 0 ? [{ ...place, topics }] : [],
      });
      return hash;
    };
    const read = (data: Hex) => {
      const call = decodeFunctionData({ abi: moletrapAbi, data });
      if (call.functionName === 'getTrap') {
        return encodeFunctionResult({ abi: moletrapAbi, functionName: 'getTrap', result: [relayAddress, 9_999_999_999n, 1n, 1n, 0n, 3n, ''] });
      }
      if (call.functionName === 'reportOf') {
        const index = state.reports.indexOf(call.args[0]);
        return index < 0 ? undefined : word(index);
      }
      const id = Number(call.args![0]);
      return state.reports[id] === undefined ? undefined : reportAnswer(1, relayAddress, state.settled.some(([settled]) => settled === BigInt(id)));
    };
    const answers: Record<string, (params: never[]) => unknown> = {
      eth_chainId: () => '0x61',
      eth_blockNumber: () => '0xf4240',
      eth_gasPrice: () => '0x5f5e100',
      eth_estimateGas: () => '0xb4fd6',
      eth_getLogs: () => [],
      eth_getTransactionCount: () => numberToHex(state.calls.length),
      eth_getBlockByNumber: () => ({ number: '0xf4240', hash: HANDLE, timestamp: '0x1', gasLimit: '0x1', gasUsed: '0x0', transactions: [] }),
      eth_call: ([{ data }]: { data: Hex }[]) => read(data),
      eth_getTransactionReceipt: ([hash]: Hex[]) => receipts.get(hash),
      eth_sendRawTransaction: ([raw]: Hex[]) => mine(raw),
    };
    test.mock.method(globalThis, 'fetch', async (_: unknown, { body }: { body: string }) => {
      const { id, method, params } = JSON.parse(body);
      if (answers[method] === undefined) return Response.json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'the method does not exist' } });
      const result = answers[method](params as never[]);
      if (result === undefined) return Response.json({ jsonrpc: '2.0', id, error: { code: 3, message: 'execution reverted', data: UNKNOWN_REPORT } });
      return Response.json({ jsonrpc: '2.0', id, result });
    });
    const list = async (blocks?: number) => (state.windows.push(blocks), [paid]);
    /** A new copy of the relay, which remembers nothing. */
    const copy = (verdict: ReadVerdict) => createRelay({ RELAY_PRIVATE_KEY: key }, list, undefined, undefined, verdict);
    return { state, copy };
  }
  const partner2: ReadVerdict = async () => ({ leaker: 2, proof: '0x99' });

  it('sends the report and writes its result alone, once, whoever asks', async (test) => {
    const { state, copy } = network(test);
    const relay = copy(partner2);
    const first = await relay(post('/api/zcash', {}), 'a visitor');
    assert.deepEqual([first.status, await first.json()], [200, { sent: 1 }]);
    assert.deepEqual(state.reports, [values[1]]);
    assert.deepEqual(state.settled, [[0n, 2]]);
    // The same copy, then another one: nothing is left to do, and nothing is paid twice.
    assert.deepEqual(await (await relay(post('/api/zcash', {}), 'another')).json(), { sent: 0 });
    assert.deepEqual(await (await copy(partner2)(post('/api/zcash', {}), 'another')).json(), { sent: 0 });
    assert.deepEqual(state.calls, ['reportLeak', 'settle']);
  });

  it('writes the result later when Zama was not ready, without sending the report again', async (test) => {
    const { state, copy } = network(test);
    test.mock.method(console, 'error', () => {});
    const late = await copy(async () => { throw new Error('not ready'); })(post('/api/zcash', {}), 'a visitor');
    assert.deepEqual([late.status, await late.json()], [200, { sent: 1 }]);
    assert.deepEqual(state.settled, []);
    await copy(partner2)(post('/api/zcash', {}), 'another');
    assert.deepEqual(state.calls, ['reportLeak', 'settle']);
  });

  it('looks at a whole day of blocks when Vercel wakes it up', async (test) => {
    const { state, copy } = network(test);
    const relay = copy(partner2);
    const answer = await relay(new Request('http://localhost/api/zcash'), 'the clock');
    assert.deepEqual(await answer.json(), { sent: 1 });
    await relay(post('/api/zcash', {}), 'a visitor');
    assert.deepEqual(state.windows, [DAY_OF_BLOCKS, undefined]);
  });
});

/** A made-up network where every trap has the same public text. The Zcash side is replaced too. */
describe('relay, reward of a trap', () => {
  const state: RewardState = { filled: '5', left: '5', payment: 'ab'.repeat(32), block: 1, checked: { block: 2, time: '' } };
  const wallet = { viewingKey: real.viewingKey, payment: state.payment };

  async function ask(text: string, paths: string[], look: (wallet: Filled, most?: number) => () => Promise<RewardState>) {
    const server = createServer(async (request, response) => {
      let body = '';
      for await (const part of request) body += part;
      const result = encodeFunctionResult({
        abi: moletrapAbi,
        functionName: 'getTrap',
        result: [privateKeyToAccount(generatePrivateKey()).address, 1n, 1n, 1n, 0n, 3n, text],
      });
      response.setHeader('content-type', 'application/json').end(JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(body).id, result }));
    });
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const relay = createRelay({ BSC_TESTNET_RPC_URL: url }, undefined, look);
      const responses = await Promise.all(paths.map((path) => relay(new Request(`http://localhost${path}`), 'visitor')));
      return Promise.all(responses.map(async (response) => ({
        status: response.status,
        cache: response.headers.get('cache-control'),
        body: (await response.json()) as { reward?: RewardState | null; error?: string },
      })));
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }

  it('reads the wallet written in the trap, and makes one reader for a trap', async () => {
    const made: Filled[] = [];
    const look = (wallet: Filled) => (made.push(wallet), async () => state);
    const [first] = await ask(writeReward({ ...wallet, name: 'Launch of MOLE' }), ['/api/reward?trap=3'], look);
    assert.deepEqual(first.body.reward, state);
    assert.match(first.cache!, /s-maxage=60/);
    assert.deepEqual(made, [wallet]);
  });

  it('knows the payment of the trap that was filled by hand', async () => {
    const made: Filled[] = [];
    await ask(real.viewingKey, [`/api/reward?trap=${FUNDED_BY_HAND.trapId}`], (wallet) => (made.push(wallet), async () => state));
    assert.deepEqual(made, [{ viewingKey: real.viewingKey, payment: FUNDED_BY_HAND.payment }]);
  });

  it('says when a trap shows no wallet, or a wrong one, and never keeps an error', async () => {
    const unused = () => assert.fail('nothing to look at');
    const [empty, ...wrong] = await ask('Demo wallet', ['/api/reward?trap=3', '/api/reward', '/api/reward?trap=-1'], unused);
    assert.deepEqual(empty.body, { reward: null });
    const [unfilled] = await ask(writeReward({ viewingKey: real.viewingKey, name: 'A try' }), ['/api/reward?trap=3'], unused);
    assert.deepEqual(unfilled.body, { reward: null });
    for (const answer of wrong) assert.equal(answer.status, 400);

    const failing = (error: Error) => () => () => Promise.reject(error);
    const [bad] = await ask(writeReward(wallet), ['/api/reward?trap=3'], failing(new WrongReward('Nothing in this wallet.')));
    assert.deepEqual([bad.status, bad.cache, bad.body.error], [400, 'no-store', 'Nothing in this wallet.']);
    const [down] = await ask(writeReward(wallet), ['/api/reward?trap=3'], failing(new Error('socket')));
    assert.equal(down.status, 502);
  });

  it('checks a payment before the trap exists, and says when it is not in a block yet', async () => {
    const check = async (look: (wallet: Filled, most?: number) => () => Promise<RewardState>, body: object = wallet) => {
      const response = await createRelay({}, undefined, look)(post('/api/funded', body), 'visitor');
      return [response.status, await response.json()];
    };
    const asked: unknown[] = [];
    assert.deepEqual(await check((...args) => (asked.push(args), async () => state)), [200, { reward: state }]);
    // Only recent blocks: this question must not cost minutes of reading.
    assert.deepEqual(asked, [[wallet, 5_000]]);
    assert.deepEqual(await check(() => () => Promise.reject(new NotInBlock())), [200, { reward: null }]);
    assert.deepEqual(await check(() => () => Promise.reject(new WrongReward('Nothing.'))), [400, { error: 'Nothing.' }]);
    for (const body of [{}, { ...wallet, payment: '-' }, { ...wallet, viewingKey: 'uview1' }]) {
      assert.equal((await check(() => assert.fail('nothing to look at'), body))[0], 400);
    }
  });

  it('answers 30 looks a minute for a visitor', async () => {
    const answers = await ask('Demo wallet', Array.from({ length: 31 }, () => '/api/reward?trap=3'), () => async () => state);
    assert.deepEqual(answers.map(({ status }) => status).filter((status) => status !== 200), [429]);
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
