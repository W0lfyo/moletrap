// The whole story on BSC testnet: trap, bonds, versions, leak, two reports, bond seized, 24 words, refunds.
// The partners are throwaway accounts with no BNB: the relay account pays their bonds.
import { readFileSync } from 'node:fs';

import { parseEther, parseEventLogs, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import { newMask, packPlan, rewardToWords, unpackPlan, wordsToReward } from '../../shared/secret.ts';
import { decryptAs, fhevm, publicClient, record, relay, report, run, team, timed, viem } from './setup.ts';

const SECONDS_OPEN = 90;
const BOND = parseEther('0.00002');
const REWARD_VALUE = parseEther('0.00001');
const COST_OF_A_TRAP = parseEther('0.00015');
const plan = { price: 42_000, opening: Math.floor(Date.UTC(2027, 0, 20, 14) / 60_000), supply: 1_000_000 };

const payer = relay;
const partners = [1, 2, 3].map(() => privateKeyToAccount(generatePrivateKey()));
const MOLE = 2;

type Reward = { words: string; mask: bigint };

export const tellStory = (name: string, words: string, rewardWallet: string, onReward?: (reward: Reward) => void) =>
  run(name, async () => {
    const { address } = JSON.parse(readFileSync('deployments/bsc-testnet.json', 'utf8')) as { address: Address };
    const moletrap = await viem.getContractAt('Moletrap', address);
    report.contract = address;

    const encrypt = (sender: Address, planNumber: bigint, secretNumber: bigint) =>
      fhevm.encryptValues({
        values: [
          { type: 'uint128', value: planNumber },
          { type: 'uint256', value: secretNumber },
        ],
        contractAddress: address,
        userAddress: sender,
      });

    // 1. The team opens the trap. Without enough test BNB, the relay account plays the team, as on the site.
    const teamCanPay = (await publicClient.getBalance({ address: team.account.address })) >= COST_OF_A_TRAP;
    const { account: opener } = teamCanPay ? team : relay;
    report.trapOpenedBy = teamCanPay ? 'team account' : 'relay account';
    const input = await timed('team encrypts the plan and the 24 words', () =>
      encrypt(opener.address, packPlan(plan), wordsToReward(words)),
    );
    const deadline = BigInt(Math.floor(Date.now() / 1000) + SECONDS_OPEN);
    const trapId = await moletrap.read.trapCount();
    await record(
      'createTrap',
      await moletrap.write.createTrap(
        [
          partners.map((partner) => partner.address),
          BOND,
          REWARD_VALUE,
          deadline,
          rewardWallet,
          input.encryptedValues[0],
          input.encryptedValues[1],
          input.inputProof,
        ],
        { account: opener },
      ),
    );
    report.trapId = Number(trapId);
    const [, , , stake] = await moletrap.read.getTrap([trapId]);

    // 2. The three bonds are posted, and the contract draws a version for each partner.
    let nonce = await publicClient.getTransactionCount({ address: payer.account.address });
    const bonds: Hex[] = [];
    for (const partner of [1n, 2n, 3n]) {
      bonds.push(await moletrap.write.postBond([trapId, partner], { account: payer.account, value: BOND, nonce: nonce++ }));
    }
    for (const [i, hash] of bonds.entries()) await record(`postBond${i + 1}`, hash);

    // 3. The mole reads its version and leaks it.
    const [, , , version] = await moletrap.read.getPartner([trapId, BigInt(MOLE)]);
    const leak = await timed('the mole reads its version', () => decryptAs(partners[MOLE - 1], address, version));
    const marks = Object.entries(unpackPlan(leak)).map(([name, value]) => value - plan[name as keyof typeof plan]);
    if (marks.some((mark) => mark < 0 || mark > 127)) throw new Error('A mark is out of range.');
    report.marksOfTheMole = marks;

    // 4. The relay sends two reports for two witnesses: a wrong one, then the right one.
    const masks = [newMask(), newMask()];
    const [wrong, right] = await timed('the witnesses encrypt', async () => [
      await encrypt(relay.account.address, packPlan(plan), masks[0]),
      await encrypt(relay.account.address, leak, masks[1]),
    ]);
    const sent: Hex[] = [];
    nonce = await publicClient.getTransactionCount({ address: relay.account.address });
    for (const { encryptedValues, inputProof } of [wrong, right]) {
      sent.push(
        await moletrap.write.reportLeak([trapId, encryptedValues[0], encryptedValues[1], inputProof], {
          account: relay.account,
          value: stake,
          nonce: nonce++,
          gas: 1_000_000n,
        }),
      );
    }
    const reports: bigint[] = [];
    for (const [i, hash] of sent.entries()) {
      const { logs } = await record(i === 0 ? 'wrongReport' : 'rightReport', hash);
      const [event] = parseEventLogs({ abi: moletrap.abi, eventName: 'LeakReported', logs });
      reports.push(event.args.reportId);
    }
    report.rightReportId = Number(reports[1]);

    // 5. Anyone reads the public results: the number of the leaker, and the masked answer.
    const results = await timed('both results are public', () =>
      Promise.all(
        reports.map(async (reportId, i) => {
          const [, , , leaker, maskedAnswer] = await moletrap.read.getReport([reportId]);
          const [verdict, answer] = await Promise.all([
            fhevm.decryptPublicValuesWithSignatures({ encryptedValues: [leaker] }),
            fhevm.decryptPublicValue({ encryptedValue: maskedAnswer }),
          ]);
          return {
            reportId,
            leaker: Number(verdict.clearValues[0].value),
            proof: verdict.checkSignaturesArgs.decryptionProof,
            words: rewardToWords(BigInt(answer.value as bigint) ^ masks[i]),
          };
        }),
      ),
    );
    if (results[0].leaker !== 0 || results[0].words !== undefined) throw new Error('The wrong report got something.');
    if (results[1].leaker !== MOLE) throw new Error(`Expected partner ${MOLE}, got ${results[1].leaker}.`);
    if (results[1].words !== words) throw new Error('The witness did not get the 24 words of the team.');
    onReward?.({ words: results[1].words, mask: masks[1] });
    report.wrongReportResult = 'nobody, no words';
    report.rightReportResult = `partner ${MOLE}, and the 24 words the team had encrypted`;

    // 6. The results are written on chain: the bond of the mole is burned, the team earns nothing.
    nonce = await publicClient.getTransactionCount({ address: relay.account.address });
    const settlements: Hex[] = [];
    for (const { reportId, leaker, proof } of results) {
      settlements.push(await moletrap.write.settle([reportId, leaker, proof], { account: relay.account, nonce: nonce++ }));
    }
    await record('settleWrongReport', settlements[0]);
    await record('settleRightReport', settlements[1]);
    const [, , seized] = await moletrap.read.getPartner([trapId, BigInt(MOLE)]);
    if (seized !== 2) throw new Error('The bond was not seized.');
    if ((await moletrap.read.credits([team.account.address])) !== 0n) throw new Error('The team earned something.');

    // 7. After the deadline, the two honest partners are refunded.
    const wait = Number(deadline) + 3 - Date.now() / 1000;
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    nonce = await publicClient.getTransactionCount({ address: payer.account.address });
    const refunds: Hex[] = [];
    for (const partner of [1n, 3n]) {
      refunds.push(
        await moletrap.write.refundBond([trapId, partner], { account: payer.account, nonce: nonce++, gas: 120_000n }),
      );
    }
    await record('refundPartner1', refunds[0]);
    await record('refundPartner3', refunds[1]);
    await record('payerWithdraws', await moletrap.write.withdraw({ account: payer.account }));
  });
