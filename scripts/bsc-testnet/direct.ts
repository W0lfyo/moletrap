// Option A on BSC testnet: the right witness reads 256 bits, the wrong one reads zero.
import type { Address, Hex } from 'viem';

import { randomUint256, randomUint32 } from '../../test/random.ts';
import { decryptAs, encrypt, record, report, saveReport, stranger, team, timed, viem, witness } from './setup.ts';

const mark = randomUint32();
const wrongMark = (mark ^ 1) >>> 0;
const reward = randomUint256();

const { contract, deploymentTransaction } = await viem.sendDeploymentTransaction('DirectWitnessDrop');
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

const answerOf = async (owner: Address) => (await contract.read.answerOf([owner])) as Hex;

for (const { name, wallet, guess, expected } of [
  { name: 'rightWitness', wallet: witness, guess: mark, expected: reward },
  { name: 'wrongWitness', wallet: stranger, guess: wrongMark, expected: 0n },
]) {
  const address = wallet.account.address;
  const input = await timed(`${name} encrypts`, () => encrypt(contract.address, address, guess));
  await record(
    `${name}Claim`,
    await contract.write.claim([input.encryptedValues[0], input.inputProof], { account: wallet.account }),
  );

  const start = performance.now();
  const answer = await decryptAs(wallet, contract.address, await answerOf(address));
  const seconds = Number(((performance.now() - start) / 1000).toFixed(1));

  if (answer !== expected) throw new Error(`${name}: unexpected answer`);
  report[`${name}Result`] = { answer: answer === 0n ? 'zero' : 'full 256-bit reward', decryptionSeconds: seconds };
  console.log(`${name}: OK, reads ${answer === 0n ? 'zero' : 'the full 256-bit reward'} in ${seconds} s`);
}

const refused = await decryptAs(stranger, contract.address, await answerOf(witness.account.address)).then(
  () => false,
  (error: Error) => error.message.split('\n')[0],
);
if (refused === false) throw new Error('The stranger could read the answer of the witness.');
report.strangerReadsWitnessAnswer = `refused: ${refused}`;
console.log(`stranger reading the answer of the witness: refused (${refused})`);

saveReport('direct');
