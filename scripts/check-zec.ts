// Checks the Zcash side of the recorded run with public data only: BSC testnet, Zama and Zcash testnet.
import { rewardToWords } from '../shared/secret.ts';
import { readReport } from '../web/src/zama.ts';
import { fundedRun, keyOfLastRun, zcashEvidence } from './zcash/evidence.ts';
import { fetchTransaction } from './zcash/lightwalletd.ts';
import { parseViewingKey, paymentsIn, sameKey, viewingKeyOfWords } from './zcash/orchard.ts';

const { contract, trapId, rightReportId } = fundedRun();
const { payments, witnessMask } = zcashEvidence();

async function check() {
  const key = parseViewingKey(await keyOfLastRun());
  console.log(`Trap ${trapId} of ${contract}: viewing key of the reward wallet read on BSC testnet.`);

  for (const id of payments) {
    const { bytes, block } = await fetchTransaction(id);
    const sent = paymentsIn(bytes, key);
    if (sent.length === 0) throw new Error(`This wallet did not send ${id}.`);
    for (const { amount, recipient } of sent) {
      console.log(`Block ${block}: this wallet sent ${Number(amount) / 1e8} ZEC to ${recipient.slice(0, 12)}… (${id})`);
    }
  }

  if (witnessMask === null || rightReportId === undefined) {
    return console.log('Not checked: that the contract gave the 24 words of this wallet. The mask of the witness is not published.');
  }
  const { maskedAnswer } = await readReport(rightReportId);
  const words = rewardToWords(maskedAnswer ^ BigInt(witnessMask));
  if (words === undefined || !sameKey(viewingKeyOfWords(words), key)) throw new Error('The words belong to another wallet.');
  console.log(`Report ${rightReportId}: the answer of the contract opens to 24 words, and they give this same viewing key.`);
}

try {
  await check();
} catch (error) {
  console.error(`FAILED: ${(error as Error).message}`);
  process.exitCode = 1;
}
// The Zama workers would keep the process alive.
process.exit();
