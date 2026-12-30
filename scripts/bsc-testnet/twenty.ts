// The largest trap that the contract accepts, on BSC testnet: 20 partners, one report, one mole. It measures what a real launch costs.
import { parseEther, parseEventLogs, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import { DEMO, MOLETRAP } from '../../shared/moletrap.ts';
import { newMask, newWords, packPlan, rewardToWords, wordsToReward } from '../../shared/secret.ts';
import { decryptAs, fhevm, publicClient, record, relay, report, run, timed, viem } from './setup.ts';

const PARTNERS = 20;
/** The last one: the contract compares the leak with the 19 others first. */
const MOLE = 20;
const [BOND, VALUE] = [parseEther('0.00002'), parseEther('0.00001')];

await run('twenty', async () => {
  const { account } = relay;
  const moletrap = await viem.getContractAt('Moletrap', MOLETRAP);
  const partners = Array.from({ length: PARTNERS }, () => privateKeyToAccount(generatePrivateKey()));
  const encrypt = async (plan: bigint, secret: bigint) => {
    const { encryptedValues, inputProof } = await fhevm.encryptValues({
      values: [
        { type: 'uint128', value: plan },
        { type: 'uint256', value: secret },
      ],
      contractAddress: MOLETRAP,
      userAddress: account.address,
    });
    return [encryptedValues[0], encryptedValues[1], inputProof] as const;
  };

  const words = newWords();
  const input = await timed('encrypts the plan and the 24 words', () => encrypt(packPlan(DEMO.plan), wordsToReward(words)));
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 5 * 60);
  const { logs } = await record(
    'createTrap',
    await moletrap.write.createTrap([partners.map(({ address }) => address), BOND, VALUE, deadline, DEMO.rewardWallet, ...input], { account }),
  );
  const [{ args: { trapId } }] = parseEventLogs({ abi: moletrap.abi, eventName: 'TrapCreated', logs });
  report.contract = MOLETRAP;
  report.trapId = Number(trapId);

  let nonce = await publicClient.getTransactionCount({ address: account.address });
  const bonds: Hex[] = [];
  for (let partner = 1; partner <= PARTNERS; partner++) {
    bonds.push(await moletrap.write.postBond([trapId, BigInt(partner)], { account, value: BOND, nonce: nonce++, gas: 300_000n }));
  }
  const receipts = await Promise.all(bonds.map((hash) => publicClient.waitForTransactionReceipt({ hash })));
  if (receipts.some(({ status }) => status !== 'success')) throw new Error('A bond was refused.');
  report.postBonds = { hashes: bonds, gas: receipts.reduce((sum, { gasUsed }) => sum + Number(gasUsed), 0) };

  const [, , , version] = await moletrap.read.getPartner([trapId, BigInt(MOLE)]);
  const leak = await timed('the mole reads its version', () => decryptAs(partners[MOLE - 1], MOLETRAP, version));
  const mask = newMask();
  const sealed = await encrypt(leak, mask);
  const [, , , stake] = await moletrap.read.getTrap([trapId]);
  const sent = await record('reportLeak', await moletrap.write.reportLeak([trapId, ...sealed], { account, value: stake }));
  const [{ args: { reportId } }] = parseEventLogs({ abi: moletrap.abi, eventName: 'LeakReported', logs: sent.logs });
  const [, , , leaker, maskedAnswer] = await moletrap.read.getReport([reportId]);
  const [verdict, answer] = await timed('the result is public', () =>
    Promise.all([
      fhevm.decryptPublicValuesWithSignatures({ encryptedValues: [leaker] }),
      fhevm.decryptPublicValue({ encryptedValue: maskedAnswer }),
    ]),
  );
  const found = Number(verdict.clearValues[0].value);
  if (found !== MOLE) throw new Error(`Expected partner ${MOLE}, got ${found}.`);
  if (rewardToWords(BigInt(answer.value as bigint) ^ mask) !== words) throw new Error('The witness did not get the 24 words.');
  await record('settle', await moletrap.write.settle([reportId, found, verdict.checkSignaturesArgs.decryptionProof], { account }));
  report.reportId = Number(reportId);
  report.result = `partner ${MOLE} of ${PARTNERS}, and the 24 words`;
});
