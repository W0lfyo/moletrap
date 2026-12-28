// Gives back the bonds of the closed demo traps to the account that paid them. Anyone could do it.
import { readFileSync } from 'node:fs';

import type { Address, Hex } from 'viem';

import { publicClient, record, relay, run, viem } from './setup.ts';

const POSTED = 1;

await run('refund-demo', async () => {
  const { address } = JSON.parse(readFileSync('deployments/bsc-testnet.json', 'utf8')) as { address: Address };
  const moletrap = await viem.getContractAt('Moletrap', address);
  const { account } = relay;
  const now = BigInt(Math.floor(Date.now() / 1000));

  const refunds: [string, Hex][] = [];
  let nonce = await publicClient.getTransactionCount({ address: account.address });
  for (let trapId = 0n; trapId < (await moletrap.read.trapCount()); trapId++) {
    const [, deadline, , , openReports, partners] = await moletrap.read.getTrap([trapId]);
    if (deadline >= now || openReports > 0n) continue;
    for (let partner = 1n; partner <= partners; partner++) {
      const [, payer, status] = await moletrap.read.getPartner([trapId, partner]);
      if (status !== POSTED || payer.toLowerCase() !== account.address.toLowerCase()) continue;
      const hash = await moletrap.write.refundBond([trapId, partner], { account, nonce: nonce++, gas: 120_000n });
      refunds.push([`trap${trapId}Partner${partner}`, hash]);
    }
  }
  for (const [name, hash] of refunds) await record(name, hash);
  if (refunds.length > 0) await record('withdraw', await moletrap.write.withdraw({ account }));
  console.log(`${refunds.length} bonds given back.`);
});
