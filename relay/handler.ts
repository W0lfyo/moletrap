// The relay: it pays the gas, so a witness needs no BNB and no account.
// It only ever sees encrypted values. It can refuse a report, but it cannot read it, change it or take the reward.
import {
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  fallback,
  http,
  isAddress,
  isHex,
  parseEventLogs,
  size,
  type Address,
  type BaseError,
  type Hex,
  type TransactionReceipt,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import { createNonceManager, jsonRpc } from 'viem/nonce';

import { memoToReport, reportToMemo, type Report } from '../shared/memo.ts';
import { NotInBlock } from '../scripts/zcash/lightwalletd.ts';
import { rewardReader, WrongReward, type Filled } from '../scripts/zcash/reward.ts';
import { DEMO, FUNDED_BY_HAND, MOLETRAP, moletrapAbi, ZCASH } from '../shared/moletrap.ts';
import { readRewardText, type RewardState } from '../shared/reward.ts';
import { timeForZec } from '../shared/rules.ts';
import { practiceWallet, type PayInPractice } from './practice.ts';
import { verdictReader, type ReadVerdict } from './verdict.ts';
import { DAY_OF_BLOCKS, zecPayments, type ListPayments } from './zcash.ts';

/** The usual price is 0.1 gwei. Above ten times that, the relay waits rather than empty its account. */
const MAX_GAS_PRICE = 1_000_000_000n;
/** Below this, no new trap: what is left lets the open ones finish. */
const RESERVE = 1_000_000_000_000_000n;
const MAX_BODY = 20_000;
const MINUTE = 60_000;
const REQUESTS_PER_MINUTE = 12;
const REWARDS_PER_MINUTE = 30;
/** About a day of Zcash blocks: a team shows its payment right after making it. */
const FRESH_BLOCKS = 5_000;
/** So that one visitor cannot use up the traps of everybody. Counted by each copy of the relay, in memory. */
const TRAPS_PER_VISITOR = 6;
/** For all visitors together, counted on chain. It keeps one visitor from emptying the demo account. */
const TRAPS_PER_HOUR = 30n;
/** The relay pays the gas and the stake of every report, even a wrong one: same two limits. */
const REPORTS_PER_VISITOR = 15;
const REPORTS_PER_HOUR = 60;
/** Free reports stop at 60: a mole could fill the hour with them. The places above are for reports paid in ZEC. */
const REPORTS_PER_HOUR_WITH_PAID = 120;
/**
 * For one trap, in its whole life. The relay pays the stake for the witness, so a guess would be free for whoever sends it:
 * 100 tries against 20 partners find a version less than once in a thousand traps. A report paid in ZEC costs more than its stake.
 */
export const FREE_REPORTS_PER_TRAP = 100;
/** How many reports the relay reads on chain in one call. */
const REPORTS_PER_CALL = 400;
/** The practice wallet holds little: about a hundred payments. */
const PRACTICE_PER_VISITOR = 3;
/** BSC testnet makes a block every 0.45 second. Its public servers search 10,000 blocks at most. */
const BLOCKS_PER_HOUR = 8_000n;

/** The public site runs several copies of the relay, with one account: two can choose the same transaction number. */
const NUMBER_TAKEN = /nonce too low|replacement transaction underpriced/i;
const TRIES = 6;

export type RelayEnv = {
  RELAY_PRIVATE_KEY?: string;
  BSC_TESTNET_RPC_URL?: string;
  RELAY_RESERVE_WEI?: string;
  ZEC_RELAY_VIEWING_KEY?: string;
  ZEC_PRACTICE_WORDS?: string;
};

class Refused extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const reverted = (error: unknown) =>
  (error as BaseError).walk?.((cause) => cause instanceof ContractFunctionRevertedError) != null;

/**
 * `payments` lists what the relay received in ZEC, `look` reads a reward, `payInPractice` pays for a visitor of the demo, and
 * `readVerdict` asks Zama for the result of a report. Only the tests give their own.
 */
export function createRelay(
  env: RelayEnv,
  payments = env.ZEC_RELAY_VIEWING_KEY ? listPayments(env.ZEC_RELAY_VIEWING_KEY) : undefined,
  look: (wallet: Filled, most?: number) => () => Promise<RewardState> = rewardReader,
  payInPractice: PayInPractice | undefined = env.ZEC_PRACTICE_WORDS ? practiceWallet(env.ZEC_PRACTICE_WORDS) : undefined,
  readVerdict?: ReadVerdict,
) {
  const chain = bscTestnet;
  const transport = fallback([
    http(env.BSC_TESTNET_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com'),
    http('https://bsc-testnet-rpc.publicnode.com'),
  ]);
  const publicClient = createPublicClient({ chain, transport, pollingInterval: 700 });
  readVerdict ??= verdictReader(publicClient);
  const key = env.RELAY_PRIVATE_KEY;
  const account = key ? privateKeyToAccount(key as Hex, { nonceManager: createNonceManager({ source: jsonRpc() }) }) : undefined;
  const reserve = BigInt(env.RELAY_RESERVE_WEI || RESERVE);
  const contract = { address: MOLETRAP, abi: moletrapAbi } as const;
  const visits = new Map<string, number[]>();
  const looks = new Map<string, number[]>();
  const opened = new Map<string, number[]>();
  const reported = new Map<string, number[]>();
  const practiced = new Map<string, number[]>();

  function wallet() {
    if (account === undefined) throw new Refused(503, 'This relay has no account.');
    return { account, client: createWalletClient({ account, chain, transport }) };
  }

  async function gasPrice() {
    const price = await publicClient.getGasPrice();
    if (price > MAX_GAS_PRICE) throw new Refused(503, 'BSC testnet is too expensive right now. Try again later.');
    return price;
  }

  type Call = { functionName: 'createTrap' | 'postBond' | 'reportLeak' | 'settle'; args: readonly unknown[]; value?: bigint };
  const requestOf = (call: Call) =>
    ({ ...contract, ...call, account: wallet().account }) as Parameters<typeof publicClient.estimateContractGas>[0];

  /** The gas of a call. Asks the contract for free: it throws when the call would fail. */
  const gasOf = (call: Call) =>
    publicClient.estimateContractGas(requestOf(call)).catch((error: Error) => {
      const reason = /custom error '(\w+)|Error: (\w+)\(/.exec(error.message);
      if (reason === null && !/revert/i.test(error.message)) throw error;
      throw new Refused(400, `The contract refuses this: ${reason?.[1] ?? reason?.[2] ?? 'invalid values'}.`);
    });

  /** Checks the call for free, sends it, then waits for its block. A call that would fail never costs anything. */
  async function send(call: Call, tries = TRIES): Promise<TransactionReceipt> {
    const { client } = wallet();
    const request = requestOf(call);
    const [price, gas] = await Promise.all([gasPrice(), gasOf(call)]);
    const hash = await client
      .writeContract({ ...request, gas: (gas * 12n) / 10n, gasPrice: price } as never)
      .catch((error: Error) => {
        if (NUMBER_TAKEN.test(error.message)) return undefined;
        throw error;
      });
    const receipt = hash && (await publicClient.waitForTransactionReceipt({ hash, timeout: 40_000 }));
    // Taken before this transaction, or after: the receipt is then the one of another visitor. Start again, checks included.
    if (!receipt || receipt.transactionHash !== hash) {
      if (tries === 1) throw new Refused(503, 'Many visitors at the same time. Try again in a few seconds.');
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 500));
      return send(call, tries - 1);
    }
    if (receipt.status !== 'success') throw new Refused(502, `The transaction failed: ${hash}`);
    return receipt;
  }

  /** Opens a demo trap: the relay plays the team and pays the bonds of the three partners. */
  async function openTrap(body: Record<string, unknown>, visitor: string) {
    const partners = body.partners as Address[];
    if (!Array.isArray(partners) || partners.length !== DEMO.partners || !partners.every((p) => isAddress(p))) {
      throw new Refused(400, `The demo needs ${DEMO.partners} partner addresses.`);
    }
    const [secret, reward, proof] = [handle(body.secret), handle(body.reward), bytes(body.proof)];
    if ((await publicClient.getBalance({ address: wallet().account.address })) < reserve) {
      throw new Refused(503, 'The demo account is out of test BNB. The recorded run below still shows everything.');
    }
    await checkDemoRate();
    count(opened, visitor, TRAPS_PER_VISITOR, 60 * MINUTE, 'You opened many traps this hour. Try later: the recorded run below shows everything.');
    const deadline = BigInt(Math.floor(Date.now() / 1000) + DEMO.secondsOpen);
    const created = await send({
      functionName: 'createTrap',
      args: [partners, DEMO.bond, DEMO.rewardValue, deadline, DEMO.rewardWallet, secret, reward, proof],
    });
    const [event] = parseEventLogs({ abi: moletrapAbi, eventName: 'TrapCreated', logs: created.logs });
    const { trapId } = event.args;
    const bonds = await Promise.all(
      partners.map((_, i) => send({ functionName: 'postBond', args: [trapId, BigInt(i + 1)], value: DEMO.bond })),
    );
    return { trapId: Number(trapId), created: created.transactionHash, bonds: bonds.map((bond) => bond.transactionHash) };
  }

  /** A demo trap stays open for an hour: if the 30th last one is still open, 30 were made in an hour. */
  async function checkDemoRate() {
    const count = await publicClient.readContract({ ...contract, functionName: 'trapCount' });
    if (count < TRAPS_PER_HOUR) return;
    const [team, deadline] = await publicClient.readContract({
      ...contract,
      functionName: 'getTrap',
      args: [count - TRAPS_PER_HOUR],
    });
    if (team === wallet().account.address && deadline > BigInt(Math.floor(Date.now() / 1000))) {
      throw new Refused(503, 'Too many traps this hour. Try later: the recorded run below shows everything.');
    }
  }

  /** Counts the reports of this relay on chain, for all traps: a trap opened by a team can stay open for weeks. */
  async function checkReportRate(most: number) {
    const latest = await publicClient.getBlockNumber({ cacheTime: 0 });
    const recent = await publicClient.getContractEvents({
      ...contract,
      eventName: 'LeakReported',
      args: { relay: wallet().account.address },
      fromBlock: latest > BLOCKS_PER_HOUR ? latest - BLOCKS_PER_HOUR : 0n,
      toBlock: latest,
    });
    if (recent.length >= most) {
      throw new Refused(503, 'Too many reports this hour. Try later: the recorded run below shows everything.');
    }
  }

  /** The trap of each report on chain, in order: 0 or more when this relay sent it. What is read once never changes. */
  const traps: number[] = [];

  async function checkFreeReports(trapId: number) {
    for (;;) {
      const first = traps.length;
      const batch = await publicClient.multicall({
        contracts: Array.from({ length: REPORTS_PER_CALL }, (_, i) => ({ ...contract, functionName: 'getReport' as const, args: [BigInt(first + i)] as const })),
        batchSize: 64_000,
      });
      // The first number without a report is the end. Any other failure comes from the network.
      const end = batch.findIndex(({ status }) => status === 'failure');
      if (end >= 0 && !reverted(batch[end].error)) throw batch[end].error;
      // Another visitor may have read the same ones in the meantime.
      if (traps.length !== first) continue;
      const mine = wallet().account.address;
      for (const { result } of batch.slice(0, end < 0 ? undefined : end)) traps.push(result![1] === mine ? Number(result![0]) : -1);
      if (end >= 0) break;
    }
    if (traps.filter((each) => each === trapId).length >= FREE_REPORTS_PER_TRAP) {
      throw new Refused(503, `This trap has had ${FREE_REPORTS_PER_TRAP} reports: a new one must be paid in ZEC. Otherwise, anyone could guess the version of a partner for free.`);
    }
  }

  const reportIn = (body: Record<string, unknown>): Report => ({
    trapId: Number(index(body.trapId)),
    leak: handle(body.leak),
    mask: handle(body.mask),
    proof: bytes(body.proof),
  });

  async function reportLeak(body: Record<string, unknown>, visitor: string) {
    const report = reportIn(body);
    return deliver(report, REPORTS_PER_HOUR, async () => {
      await checkFreeReports(report.trapId);
      count(reported, visitor, REPORTS_PER_VISITOR, 60 * MINUTE, 'You sent many reports this hour. Try later: the recorded run below shows everything.');
    });
  }

  async function deliver({ trapId, leak, mask, proof }: Report, most: number, checkFree = async () => {}) {
    const args = [BigInt(trapId), leak, mask, proof] as const;
    const [, , , stake] = await readTrap(trapId);
    // The relay pays the stake too: it stays out of traps where a wrong report would cost real sums.
    if (stake > DEMO.bond) throw new Refused(400, 'The stake of this trap is too high for this relay.');
    await checkReportRate(most);
    await checkFree();
    const { logs, transactionHash } = await send({ functionName: 'reportLeak', args, value: stake });
    const [event] = parseEventLogs({ abi: moletrapAbi, eventName: 'LeakReported', logs });
    return { reportId: Number(event.args.reportId), hash: transactionHash };
  }

  /** The report made with this mask, or undefined if it never reached the chain. */
  const findReport = (mask: Hex) =>
    publicClient.readContract({ ...contract, functionName: 'reportOf', args: [mask] }).then(Number, (error: unknown) => {
      if (reverted(error)) return undefined;
      throw error;
    });

  /** Writes the result of a report on chain, unless it is already there. */
  async function finish(reportId: number) {
    const [, , settled, handle] = await publicClient.readContract({ ...contract, functionName: 'getReport', args: [BigInt(reportId)] });
    if (settled) return;
    const { leaker, proof } = await readVerdict!(handle);
    await send({ functionName: 'settle', args: [BigInt(reportId), leaker, proof] });
  }

  /** Payments with nothing more to do: their result is on chain, or they are refused for good. */
  const closed = new Set<string>();
  let collecting: Promise<{ sent: number }> | undefined;

  /**
   * Sends the reports that arrived in Zcash payments, and writes their results on chain. The page of every visitor asks for it,
   * without a word about any payment: a witness who has paid can close the page, and never tells the relay which report is its own.
   */
  async function collect(blocks?: number) {
    if (payments === undefined) throw new Refused(503, 'This relay takes no Zcash payment.');
    let sent = 0;
    const waiting: { id: string; reportId: number }[] = [];
    for (const { id, amount, memo } of await payments(blocks)) {
      if (closed.has(id)) continue;
      const report = memoToReport(memo);
      if (report === undefined || amount < ZCASH.price) {
        closed.add(id);
        continue;
      }
      try {
        // The contract takes a mask once: a report that another copy of the relay has sent is already there.
        let reportId = await findReport(report.mask);
        if (reportId === undefined) {
          ({ reportId } = await deliver(report, REPORTS_PER_HOUR_WITH_PAID));
          sent++;
        }
        waiting.push({ id, reportId });
      } catch (error) {
        // The contract said no: it would say it again. Anything else is tried again at the next call.
        if (error instanceof Refused && error.status === 400) closed.add(id);
      }
    }
    for (const { id, reportId } of waiting) {
      await finish(reportId).then(
        () => closed.add(id),
        // Tried again at the next call. No detail: it would link a payment to a report.
        () => console.error('Relay error: a result is not written on chain yet.'),
      );
    }
    return { sent };
  }

  /**
   * Pays the report of a visitor who has no Zcash wallet, in the demo only. The payment is real, and goes the same way as
   * those of a witness: this function does not send the report, `collect` must find it on the Zcash chain.
   */
  async function practice(body: Record<string, unknown>, visitor: string) {
    if (payInPractice === undefined || payments === undefined) throw new Refused(503, 'This relay has no practice wallet.');
    const report = reportIn(body);
    const { trapId, leak, mask, proof } = report;
    const [team, deadline, , stake] = await readTrap(trapId);
    if (team !== wallet().account.address || !timeForZec(Number(deadline))) {
      throw new Refused(400, 'The practice wallet only pays for the traps of the demo, until 15 minutes before their end.');
    }
    // It stops with the free reports: the last places stay for the witnesses who pay themselves.
    await checkReportRate(REPORTS_PER_HOUR);
    // No ZEC for a report that the contract would refuse.
    await gasOf({ functionName: 'reportLeak', args: [BigInt(trapId), leak, mask, proof], value: stake });
    count(practiced, visitor, PRACTICE_PER_VISITOR, 60 * MINUTE, 'The practice wallet paid three times for you this hour. Report for free instead.');
    try {
      return { payment: await payInPractice(reportToMemo(report), trapId) };
    } catch (error) {
      console.error('Relay error: the practice wallet,', error instanceof Error ? error.message : 'unknown');
      throw new Refused(503, 'The practice wallet cannot pay right now. Report for free instead.');
    }
  }

  async function settle(body: Record<string, unknown>) {
    const { logs, transactionHash } = await send({
      functionName: 'settle',
      args: [index(body.reportId), Number(index(body.leaker)), bytes(body.proof)],
    });
    const seized = parseEventLogs({ abi: moletrapAbi, eventName: 'BondSeized', logs });
    return { hash: transactionHash, seizedFrom: seized.length > 0 ? Number(seized[0].args.partner) : null };
  }

  /** One reader for each trap: it remembers the blocks it has read. */
  const readers = new Map<number, () => Promise<RewardState>>();
  const looking = new Map<number, Promise<RewardState>>();

  /** The money in the reward wallet of a trap, from public data only. `null` when the trap shows no wallet. */
  async function reward(trapId: number): Promise<{ reward: RewardState | null }> {
    let reader = readers.get(trapId);
    if (reader === undefined) {
      const text = (await readTrap(trapId))[6];
      const { viewingKey, payment } =
        trapId === FUNDED_BY_HAND.trapId ? { viewingKey: text, payment: FUNDED_BY_HAND.payment } : (readRewardText(text) ?? {});
      if (viewingKey === undefined || payment === undefined) return { reward: null };
      if (readers.size > 500) readers.clear();
      readers.set(trapId, (reader = look({ viewingKey, payment })));
    }
    let answer = looking.get(trapId);
    if (answer === undefined) looking.set(trapId, (answer = reader().finally(() => looking.delete(trapId))));
    return { reward: await answer.catch(refuse) };
  }
  const refuse = (error: Error) => {
    if (error instanceof WrongReward || error instanceof NotInBlock) throw new Refused(400, error.message);
    throw new Refused(502, 'The Zcash testnet server did not answer. Try again.');
  };

  /** For a team that has just filled a wallet, before its trap exists. `null` until the payment is in a block. */
  async function funded(body: Record<string, unknown>): Promise<{ reward: RewardState | null }> {
    const { viewingKey, payment } = readRewardText(`${body.viewingKey} ${body.payment}`) ?? {};
    if (viewingKey === undefined || payment === undefined) throw new Refused(400, 'A viewing key and a Zcash transaction are needed.');
    const reward = await look({ viewingKey, payment }, FRESH_BLOCKS)().catch((error: Error) =>
      error instanceof NotInBlock ? null : refuse(error),
    );
    return { reward };
  }

  const readTrap = (trapId: number) =>
    publicClient
      .readContract({ ...contract, functionName: 'getTrap', args: [BigInt(trapId)] })
      .catch((error: Error) => {
        throw error.name === 'ContractFunctionExecutionError' && /revert/i.test(error.message)
          ? new Refused(400, 'This trap does not exist.')
          : error;
      });

  /** One search at a time, whatever the number of visitors who ask. */
  const collectOnce = (blocks?: number) => (collecting ??= collect(blocks).finally(() => (collecting = undefined)));

  const actions: Record<string, (body: Record<string, unknown>, visitor: string) => Promise<object>> = {
    '/api/trap': openTrap,
    '/api/report': reportLeak,
    '/api/settle': settle,
    '/api/funded': funded,
    '/api/practice': practice,
    '/api/zcash': () => collectOnce(),
  };

  function count(times: Map<string, number[]>, visitor: string, most: number, period: number, refusal: string) {
    const now = Date.now();
    const recent = (times.get(visitor) ?? []).filter((time) => now - time < period);
    if (recent.length >= most) throw new Refused(429, refusal);
    if (times.size > 5_000) times.clear();
    times.set(visitor, [...recent, now]);
  }

  return async function handle(request: Request, visitor: string): Promise<Response> {
    try {
      const { pathname, searchParams } = new URL(request.url);
      if (pathname === '/api/relay' && request.method === 'GET') {
        return json(200, { relay: wallet().account.address, contract: MOLETRAP, zcash: payments !== undefined, practice: payments !== undefined && payInPractice !== undefined });
      }
      if (pathname === '/api/reward' && request.method === 'GET') {
        const trapId = searchParams.get('trap') ?? '';
        if (!/^\d{1,9}$/.test(trapId)) throw new Refused(400, 'A trap number is missing.');
        count(looks, visitor, REWARDS_PER_MINUTE, MINUTE, 'Too many tries. Wait a minute.');
        return json(200, await reward(Number(trapId)), REWARD_CACHE);
      }
      if (pathname === '/api/zcash' && request.method === 'GET') {
        // Vercel calls this once a day: a payment is found even when nobody opens the site.
        count(visits, visitor, REQUESTS_PER_MINUTE, MINUTE, 'Too many tries. Wait a minute.');
        return json(200, await collectOnce(DAY_OF_BLOCKS));
      }
      const action = actions[pathname];
      if (action === undefined) throw new Refused(404, 'Unknown address.');
      if (request.method !== 'POST') throw new Refused(405, 'Use POST.');
      count(visits, visitor, REQUESTS_PER_MINUTE, MINUTE, 'Too many tries. Wait a minute.');
      const text = await request.text();
      if (text.length > MAX_BODY) throw new Refused(413, 'Too much data.');
      return json(200, await action(parse(text), visitor));
    } catch (error) {
      if (error instanceof Refused) return json(error.status, { error: error.message });
      // Never log the request: it links a visitor to a report.
      console.error('Relay error:', error instanceof Error ? error.name : 'unknown');
      return json(502, { error: 'BSC testnet did not answer. Try again.' });
    }
  };
}

/** A damaged viewing key only turns off the payments: the rest of the relay does not need it. */
function listPayments(viewingKey: string): ListPayments | undefined {
  try {
    return zecPayments(viewingKey);
  } catch {
    console.error('Relay error: ZEC_RELAY_VIEWING_KEY cannot be read.');
    return undefined;
  }
}

function parse(text: string): Record<string, unknown> {
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body === 'object' && body !== null && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // Falls through to the refusal.
  }
  throw new Refused(400, 'The request is not valid JSON.');
}

function handle(value: unknown): Hex {
  if (!isHex(value) || size(value) !== 32) throw new Refused(400, 'An encrypted value is missing.');
  return value;
}

function bytes(value: unknown): Hex {
  if (!isHex(value) || size(value) === 0) throw new Refused(400, 'A proof is missing.');
  return value;
}

function index(value: unknown): bigint {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Refused(400, 'A number is missing.');
  return BigInt(value as number);
}

/** The public site keeps an answer for a minute, then shows it while it asks again: a long search never makes a visitor wait twice. */
const REWARD_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=86400';

const json = (status: number, body: object, cache = 'no-store') =>
  Response.json(body, { status, headers: { 'cache-control': cache, 'referrer-policy': 'no-referrer' } });
