// Marks drawn by the contract, then the public reveal of the leaker, on BSC testnet.
// The three partners are throwaway accounts with no BNB: reading a version only takes a signature.
import type { Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import { decryptAs, fhevm, record, report, run, stranger as sender, timed, viem } from './setup.ts';

const FIELD = 1n << 40n;
const pack = (...fields: bigint[]) => fields.reduce((sum, field, i) => sum + field * FIELD ** BigInt(i), 0n);
const secret = [42_000n, 29_700_000n, 1_000_000n];

const partners = [1, 2, 3].map(() => privateKeyToAccount(generatePrivateKey()));

await run('marks', async () => {
  const encrypt = (value: bigint) =>
    fhevm.encryptValues({
      values: [{ type: 'uint128', value }],
      contractAddress: contract.address,
      userAddress: sender.account.address,
    });

  const { contract, deploymentTransaction } = await viem.sendDeploymentTransaction(
    'DrawnMarks',
    [partners.map((p) => p.address)],
    { client: { wallet: sender } },
  );
  await record('deploy', deploymentTransaction.hash);
  report.contract = contract.address;

  const input = await timed('encrypt the secret', () => encrypt(pack(...secret)));
  await record('draw', await contract.write.draw([input.encryptedValues[0], input.inputProof]));

  const versions: bigint[] = [];
  for (const [i, partner] of partners.entries()) {
    const handle = (await contract.read.versionOf([BigInt(i)])) as Hex;
    versions.push(await timed(`partner ${i + 1} reads its version`, () => decryptAs(partner, contract.address, handle)));
  }
  const offsets = versions.map((v) => [0n, 1n, 2n].map((i) => Number(((v / FIELD ** i) % FIELD) - secret[Number(i)])));
  if (new Set(versions).size !== 3) throw new Error('Two partners share a version.');
  if (offsets.flat().some((offset) => offset < 0 || offset > 127)) throw new Error('A mark is out of range.');
  report.marksReadByPartners = offsets;
  console.log('marks', offsets);

  const refusal = await decryptAs(sender, contract.address, (await contract.read.versionOf([0n])) as Hex).then(
    () => undefined,
    (error: Error) => error.message.split('\n')[0],
  );
  if (refusal === undefined) throw new Error('The team could read a version.');
  report.teamReadsVersion = `refused: ${refusal}`;

  for (const [label, leaked, expected] of [
    ['unknownVersion', pack(1n, 2n, 3n), 0],
    ['versionOfPartner2', versions[1], 2],
  ] as const) {
    const leak = await encrypt(leaked);
    await record(`${label}Accuse`, await contract.write.accuse([leak.encryptedValues[0], leak.inputProof]));
    const verdict = await timed('public decryption', async () =>
      fhevm.decryptPublicValuesWithSignatures({ encryptedValues: [(await contract.read.verdict()) as Hex] }),
    );
    const number = Number(verdict.clearValues[0].value);
    if (number !== expected) throw new Error(`${label}: unexpected number ${number}`);
    await record(`${label}Reveal`, await contract.write.reveal([number, verdict.checkSignaturesArgs.decryptionProof]));
    if ((await contract.read.leaker()) !== expected) throw new Error('The number was not written on chain.');
    report[`${label}Result`] = number === 0 ? 'nobody' : `partner ${number}`;
  }
});
