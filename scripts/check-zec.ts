// Opens the Zcash payments of the recorded run with public data only: BSC testnet and Zcash testnet.
import { fundedRun, keyOfLastRun, payments } from './zcash/evidence.ts';
import { fetchTransaction } from './zcash/lightwalletd.ts';
import { parseViewingKey, paymentsIn } from './zcash/orchard.ts';

const { contract, trapId } = fundedRun();

async function check() {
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
  await check();
} catch (error) {
  console.error(`FAILED: ${(error as Error).message}`);
  process.exitCode = 1;
}
// The Zama workers would keep the process alive.
process.exit();
