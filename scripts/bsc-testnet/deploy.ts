// Deploys Moletrap on BSC testnet and saves its address for the site and the full-flow script.
import { mkdirSync, writeFileSync } from 'node:fs';

import { record, relay, report, run, viem } from './setup.ts';

await run('deployment', async () => {
  // The contract has no owner: the account that deploys it gets no right.
  const { contract, deploymentTransaction } = await viem.sendDeploymentTransaction('Moletrap', [], {
    client: { wallet: relay },
  });
  const receipt = await record('deploy', deploymentTransaction.hash);
  report.contract = contract.address;
  mkdirSync('deployments', { recursive: true });
  writeFileSync(
    'deployments/bsc-testnet.json',
    `${JSON.stringify({ chainId: 97, address: contract.address, block: Number(receipt.blockNumber) }, null, 2)}\n`,
  );
  console.log(`Moletrap: ${contract.address}`);
});
