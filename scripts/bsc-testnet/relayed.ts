// Option B on BSC testnet: the relay (here the stranger) pays the gas, the witness needs no BNB.
import type { Hex } from 'viem';

import { randomUint256, randomUint32 } from '../../test/random.ts';
import { encrypt, fhevm, record, report, saveReport, stranger, team, timed, viem } from './setup.ts';

const relay = stranger;
const mark = randomUint32();
const wrongMark = (mark ^ 1) >>> 0;
const reward = randomUint256();

const { contract, deploymentTransaction } = await viem.sendDeploymentTransaction('RelayedWitnessDrop');
await record('deploy', deploymentTransaction.hash);
report.contract = contract.address;
console.log(`Contract: ${contract.address}`);

const secrets = await timed('encrypt mark and reward', () =>
  encrypt(contract.address, team.account.address, mark, reward),
);
await record(
  'load',
  await contract.write.load([secrets.encryptedValues[0], secrets.encryptedValues[1], secrets.inputProof]),
);

for (const [claimId, { name, guess, expected }] of [
  { name: 'rightWitness', guess: mark, expected: reward },
  { name: 'wrongWitness', guess: wrongMark, expected: 0n },
].entries()) {
  const mask = randomUint256();
  const input = await timed(`${name} encrypts`, () => encrypt(contract.address, relay.account.address, guess, mask));
  await record(
    `${name}Claim`,
    await contract.write.claim([input.encryptedValues[0], input.encryptedValues[1], input.inputProof], {
      account: relay.account,
    }),
  );

  const start = performance.now();
  const published = await fhevm.decryptPublicValue({
    encryptedValue: (await contract.read.maskedAnswerOf([BigInt(claimId)])) as Hex,
  });
  const seconds = Number(((performance.now() - start) / 1000).toFixed(1));
  const answer = BigInt(published.value as bigint) ^ mask;

  if (answer !== expected) throw new Error(`${name}: unexpected answer`);
  if (published.value === reward) throw new Error('The reward was published without its mask.');
  report[`${name}Result`] = { answer: answer === 0n ? 'zero' : 'full 256-bit reward', decryptionSeconds: seconds };
  console.log(`${name}: OK, unmasks ${answer === 0n ? 'zero' : 'the full 256-bit reward'} in ${seconds} s`);
}

saveReport('relayed');
