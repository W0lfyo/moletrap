// Opens the Zcash payments of the recorded runs with public data only: BSC testnet and Zcash testnet.
// With a trap number, it only reads the reward of this trap: npm run check-zec -- 7
import { memoToReport } from '../shared/memo.ts';
import { FUNDED_BY_HAND, ZCASH } from '../shared/moletrap.ts';
import { readRewardText } from '../shared/reward.ts';
import { findReport, getTrap } from '../web/src/chain.ts';
import { readReport } from '../web/src/zama-core.ts';
import { fullLoops, fundedRun, keyOfLastRun, paidReport, payments, type PaidReport } from './zcash/evidence.ts';
import { fetchTransaction } from './zcash/lightwalletd.ts';
import { openDisclosed, parseViewingKey, paymentsIn } from './zcash/orchard.ts';
import { rewardReader } from './zcash/reward.ts';

const { contract, trapId } = fundedRun();

/** From the message of the payment to the verdict of the contract. */
async function checkReport({ zcashPayment, opening, trapId, reportId, leaker }: PaidReport) {
  const { bytes, block } = await fetchTransaction(zcashPayment);
  const payment = openDisclosed(bytes, opening);
  const report = payment && memoToReport(payment.memo);
  if (!report || payment.amount < ZCASH.price) throw new Error(`${zcashPayment} holds no paid report.`);
  const found = await findReport(report.mask);
  if (report.trapId !== trapId || found !== reportId) throw new Error('The report of this payment is not on BSC testnet.');
  const verdict = await readReport(found);
  if (!verdict.settled || verdict.leaker !== leaker) throw new Error('The contract gave another verdict.');
  console.log(`Block ${block}: ${Number(payment.amount) / 1e8} ZEC paid with a report inside. (${zcashPayment})`);
  console.log(`The same encrypted report is report ${found} of trap ${trapId} on BSC testnet: partner ${leaker} is the mole.`);
}

/** The reward of a trap, line by line: the same reading as the site, without its relay. */
async function moneyOf(trapId: number, expected?: string): Promise<string[]> {
  const { text } = await getTrap(trapId);
  const wallet = trapId === FUNDED_BY_HAND.trapId ? { viewingKey: text, payment: FUNDED_BY_HAND.payment } : readRewardText(text);
  if (wallet?.payment === undefined) return [`Trap ${trapId} shows no payment into its reward wallet.`];
  const { filled, left, payment, block, spent, checked } = await rewardReader({ viewingKey: wallet.viewingKey, payment: wallet.payment })();
  const sent = spent ? paymentsIn((await fetchTransaction(spent.payment)).bytes, parseViewingKey(wallet.viewingKey)) : [];
  if (expected !== undefined && !sent.some(({ recipient }) => recipient === expected)) throw new Error('The reward did not go to the recorded address.');
  return [
    `Block ${block}: ${Number(filled) / 1e8} ZEC in the reward wallet of trap ${trapId}. (${payment})`,
    ...sent.map(({ amount, recipient }) => `Block ${spent!.block}: the reward wallet sent ${Number(amount) / 1e8} ZEC to ${recipient.slice(0, 12)}… (${spent!.payment})`),
    `Block ${checked.block}, the last one: ${Number(left) / 1e8} ZEC left in the reward wallet.`,
  ];
}

/** One trap, in the order of the chains: the money of the team, the report, the money of the witness. */
async function checkLoop(loop: ReturnType<typeof fullLoops>[number]) {
  const [filled, ...moved] = await moneyOf(loop.trapId, loop.rewardMoved.recipient);
  console.log(filled);
  await checkReport(loop);
  console.log(moved.join('\n'));
}

async function checkReward() {
  const key = parseViewingKey(await keyOfLastRun());
  console.log(`Trap ${trapId} of ${contract}: viewing key of the reward wallet read on BSC testnet.`);

  for (const id of payments()) {
    const { bytes, block } = await fetchTransaction(id);
    const sent = paymentsIn(bytes, key);
    if (sent.length === 0) throw new Error(`This wallet did not send ${id}.`);
    for (const { amount, recipient } of sent) {
      console.log(`Block ${block}: this wallet sent ${Number(amount) / 1e8} ZEC to ${recipient.slice(0, 12)}… (${id})`);
    }
  }

  console.log('Not checked, and nothing public can prove it: that the contract gave the 24 words of this wallet.');
}

try {
  const trapId = process.argv[2];
  if (trapId !== undefined && !/^\d{1,9}$/.test(trapId)) throw new Error('Give the number of a trap.');
  if (trapId === undefined) {
    const [three, byHand] = fullLoops();
    console.log('The full loop, with three versions to compare:');
    await checkLoop(three);
    console.log('\nThe full loop, by hand with Noir Wallet:');
    await checkLoop(byHand);
    console.log('\nEarlier runs:');
    await checkReport(paidReport());
    await checkReward();
  }
  console.log((await moneyOf(Number(trapId ?? FUNDED_BY_HAND.trapId))).join('\n'));
} catch (error) {
  console.error(`FAILED: ${(error as Error).message}`);
  process.exitCode = 1;
}
// The Zama workers would keep the process alive.
process.exit();
