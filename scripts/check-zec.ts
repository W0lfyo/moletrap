// Opens the Zcash payments of the recorded runs with public data only: BSC testnet and Zcash testnet.
// With a trap number, it only reads the reward of this trap: npm run check-zec -- 7
import { memoToReport } from '../shared/memo.ts';
import { FUNDED_BY_HAND, ZCASH } from '../shared/moletrap.ts';
import { readRewardText, writeReward } from '../shared/reward.ts';
import { chain, contract as moletrap, findReport, readReport } from '../web/src/zama.ts';
import { fundedRun, keyOfLastRun, paidReport, payments } from './zcash/evidence.ts';
import { fetchTransaction } from './zcash/lightwalletd.ts';
import { openDisclosed, parseViewingKey, paymentsIn } from './zcash/orchard.ts';
import { rewardReader } from './zcash/reward.ts';

const { contract, trapId } = fundedRun();

/** From the message of the payment to the verdict of the contract. */
async function checkReport() {
  const { zcashPayment, opening, trapId, reportId, leaker } = paidReport();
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

/** The same reading as the site, without its relay. */
async function checkMoney(trapId: number) {
  const trap = await chain.readContract({ ...moletrap, functionName: 'getTrap', args: [BigInt(trapId)] });
  const text = trapId === FUNDED_BY_HAND.trapId ? writeReward({ viewingKey: trap[6], payment: FUNDED_BY_HAND.payment }) : trap[6];
  const wallet = readRewardText(text);
  if (wallet === undefined) return console.log(`Trap ${trapId} shows no payment into its reward wallet.`);
  const { filled, left, payment, block, spent, checked } = await rewardReader(wallet)();
  console.log(`Block ${block}: ${Number(filled) / 1e8} ZEC in the reward wallet of trap ${trapId}. (${payment})`);
  if (spent) console.log(`Block ${spent.block}: money left it. (${spent.payment})`);
  console.log(`Block ${checked.block}, the last one: ${Number(left) / 1e8} ZEC left.`);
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
    await checkReport();
    await checkReward();
  }
  await checkMoney(Number(trapId ?? FUNDED_BY_HAND.trapId));
} catch (error) {
  console.error(`FAILED: ${(error as Error).message}`);
  process.exitCode = 1;
}
// The Zama workers would keep the process alive.
process.exit();
