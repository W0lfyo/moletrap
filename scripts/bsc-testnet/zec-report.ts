// A report that travels inside a Zcash payment, on both test networks. Two commands, with the payment in between:
//   node scripts/bsc-testnet/zec-report.ts                   opens a trap, prints the message to put in the payment
//   node scripts/bsc-testnet/zec-report.ts <transaction id>  reads the payment as the relay, and sends the report
// ZEC_RELAY_VIEWING_KEY, in .env, is the viewing key of the wallet that receives the payment.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadEnvFile } from 'node:process';

import { toHex, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import { createRelay } from '../../relay/handler.ts';
import { memoToReport, reportToMemo } from '../../shared/memo.ts';
import { DEMO, MOLETRAP } from '../../shared/moletrap.ts';
import { newMask, newWords, packPlan, rewardToWords, wordsToReward } from '../../shared/secret.ts';
import { chain, contract } from '../../web/src/chain.ts';
import { encryptPair, readReport, readVersion } from '../../web/src/zama-core.ts';
import { fetchTransaction } from '../zcash/lightwalletd.ts';
import { incomingKey, parseViewingKey, receivedIn } from '../zcash/orchard.ts';

/** What the witness keeps between the two commands. The wallet is made up and empty. Git ignores this file. */
type Kept = { trapId: number; mole: number; mask: Hex; words: string };
const KEPT = 'zec-report.local.json';
const MOLE = 2;
/** In hundred-millionths of a ZEC. */
const PRICE = 100_000n;

if (existsSync('.env')) loadEnvFile('.env');
const relay = createRelay(process.env);
async function ask<T>(path: string, body?: unknown): Promise<T> {
  const request = new Request(`http://localhost${path}`, body ? { method: 'POST', body: JSON.stringify(body) } : {});
  const response = await relay(request, 'zec-report');
  const answer = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(answer.error);
  return answer;
}

async function prepare() {
  const { relay: address } = await ask<{ relay: Hex }>('/api/relay');
  const partners = Array.from({ length: DEMO.partners }, () => privateKeyToAccount(generatePrivateKey()));
  const plan = { price: 42_000, opening: Math.floor(Date.UTC(2027, 0, 20, 14) / 60_000), supply: 1_000_000 };
  const words = newWords();
  const input = await encryptPair(address, packPlan(plan), wordsToReward(words));
  const { trapId } = await ask<{ trapId: number }>('/api/trap', {
    partners: partners.map((partner) => partner.address),
    secret: input.first,
    reward: input.second,
    proof: input.proof,
  });
  const [, , , version] = await chain.readContract({ ...contract, functionName: 'getPartner', args: [BigInt(trapId), BigInt(MOLE)] });
  const leak = await readVersion({ address: partners[MOLE - 1].address, signer: partners[MOLE - 1] }, version);

  const mask = newMask();
  const report = await encryptPair(address, leak, mask);
  const memo = reportToMemo({ trapId, leak: report.first, mask: report.second, proof: report.proof });
  const kept: Kept = { trapId, mole: MOLE, mask: toHex(mask, { size: 32 }), words };
  writeFileSync(KEPT, JSON.stringify(kept));
  console.log(`Trap ${trapId} is open for an hour. Send ${Number(PRICE) / 1e8} test ZEC with this message (${memo.length} characters):\n\n${memo}\n`);
}

async function deliver(id: string) {
  const kept = JSON.parse(readFileSync(KEPT, 'utf8')) as Kept;
  const viewingKey = process.env.ZEC_RELAY_VIEWING_KEY;
  if (!viewingKey) throw new Error('ZEC_RELAY_VIEWING_KEY is missing in .env.');

  const { bytes, block } = await fetchTransaction(id);
  const received = receivedIn(bytes, incomingKey(parseViewingKey(viewingKey)));
  const payment = received.find(({ memo }) => memoToReport(memo) !== undefined);
  if (payment === undefined) throw new Error('This wallet received no report in this transaction.');
  console.log(`Zcash block ${block}: ${Number(payment.amount) / 1e8} ZEC received, with a report.`);
  if (payment.amount < PRICE) throw new Error('The payment is too small.');

  const { reportId, hash } = await ask<{ reportId: number; hash: Hex }>('/api/report', memoToReport(payment.memo));
  const result = await readReport(reportId);
  const settled = await ask<{ hash: Hex }>('/api/settle', { reportId, leaker: result.leaker, proof: result.proof });
  if (result.leaker !== kept.mole) throw new Error(`Expected partner ${kept.mole}, got ${result.leaker}.`);
  if (rewardToWords(result.maskedAnswer ^ BigInt(kept.mask)) !== kept.words) throw new Error('The witness did not get the 24 words.');
  console.log(`Partner ${result.leaker} is the mole, and the witness got the 24 words.`);

  const evidence = { contract: MOLETRAP, trapId: kept.trapId, reportId, zcashPayment: id, zcashBlock: block, report: hash, settle: settled.hash };
  writeFileSync('evidence/zec-report.json', `${JSON.stringify(evidence, null, 2)}\n`);
}

try {
  await (process.argv[2] ? deliver(process.argv[2]) : prepare());
} catch (error) {
  console.error(`FAILED: ${(error as Error).message}`);
  process.exitCode = 1;
}
// The Zama workers would keep the process alive.
process.exit();
