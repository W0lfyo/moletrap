import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import { parseEther, type Hex } from 'viem';

import { REPORT_COUNT_SLOT } from '../shared/moletrap.ts';
import { newMask, newWords, packPlan, rewardToWords, unpackPlan, wordsToReward } from '../shared/secret.ts';

const PLAN = { price: 42_000, opening: 30_000_000, supply: 1_000_000 };
const BOND = parseEther('1');
const REWARD_VALUE = parseEther('0.5');
const DAY = 24 * 60 * 60;
const [MISSING, POSTED, SEIZED, REFUNDED] = [0, 1, 2, 3];
const NOBODY = 0;
const BURNED = '0x000000000000000000000000000000000000dEaD';

describe('Moletrap', async () => {
  const { fhevm, networkHelpers, viem } = await network.create();
  const [team, relay, ann, bob, cleo, stranger] = await viem.getWalletClients();
  const partners = [ann, bob, cleo];
  const accounts = partners.map((partner) => partner.account.address);
  const publicClient = await viem.getPublicClient();
  type Wallet = typeof team;
  const burned = () => publicClient.getBalance({ address: BURNED });

  const encryptFor = async (contractAddress: Hex, sender: Wallet, plan: bigint, secret: bigint) => {
    const { encryptedValues, inputProof } = await fhevm.client.encryptValues({
      values: [
        { type: 'uint128', value: plan },
        { type: 'uint256', value: secret },
      ],
      contractAddress,
      userAddress: sender.account.address,
    });
    return [encryptedValues[0], encryptedValues[1], inputProof] as [Hex, Hex, Hex];
  };

  async function openTrap({ bonds = 3, moletrap = undefined as Moletrap | undefined } = {}) {
    const contract = moletrap ?? (await viem.deployContract('Moletrap'));
    const words = newWords();
    const deadline = BigInt((await networkHelpers.time.latest()) + DAY);
    const trapId = await contract.read.trapCount();
    const input = await encryptFor(contract.address, team, packPlan(PLAN), wordsToReward(words));
    await contract.write.createTrap([accounts, BOND, REWARD_VALUE, deadline, 'viewing key', ...input]);
    for (let partner = 1; partner <= bonds; partner++) {
      await contract.write.postBond([trapId, BigInt(partner)], {
        account: partners[partner - 1].account,
        value: BOND,
      });
    }
    const stake = (await contract.read.getTrap([trapId]))[3];
    return { contract, trapId, words, deadline, stake };
  }
  type Moletrap = Awaited<ReturnType<typeof viem.deployContract<'Moletrap'>>>;
  type Open = Awaited<ReturnType<typeof openTrap>>;

  const statusOf = async ({ contract, trapId }: Open, partner: number) =>
    (await contract.read.getPartner([trapId, BigInt(partner)]))[2];

  async function readVersion({ contract, trapId }: Open, partner: number, reader = partners[partner - 1]) {
    const [, , , euint128] = await contract.read.getPartner([trapId, BigInt(partner)]);
    return fhevm.helpers.decryptUint128({
      euint128: euint128 as Hex,
      contractAddress: contract.address,
      userAddress: reader.account.address,
    });
  }

  /** Sends a report as the relay, and returns what the public can read about it. */
  async function send({ contract, trapId, stake }: Open, input: [Hex, Hex, Hex], sender = relay) {
    const reportId = BigInt((await contract.getEvents.LeakReported({}, { fromBlock: 0n })).length);
    const hash = await contract.write.reportLeak([trapId, ...input], { account: sender.account, value: stake });
    const [, , , leaker, maskedAnswer] = await contract.read.getReport([reportId]);
    const verdict = await fhevm.helpers.decryptPublicUint8WithSignatures({ euint8: leaker as Hex });
    return {
      hash,
      reportId,
      leaker: Number(verdict.clearValue),
      proof: verdict.checkSignaturesArgs.decryptionProof as Hex,
      published: await fhevm.helpers.decryptPublicUint256({ euint256: maskedAnswer as Hex }),
    };
  }

  /** Everything a witness does: encrypt the leak with a new mask, hand it over, unmask the answer. */
  async function report(open: Open, leak: bigint) {
    const mask = newMask();
    const result = await send(open, await encryptFor(open.contract.address, relay, leak, mask));
    return { ...result, words: rewardToWords(result.published ^ mask) };
  }

  const settle = ({ contract }: Open, { reportId, leaker, proof }: Awaited<ReturnType<typeof send>>) =>
    contract.write.settle([reportId, leaker, proof], { account: stranger.account });

  it('runs the whole story: bonds, leak, report, bond seized, 24 words to the witness', async () => {
    const open = await openTrap();
    const leak = await readVersion(open, 2);
    const before = await burned();

    const result = await report(open, leak);
    assert.equal(result.leaker, 2);
    assert.equal(result.words, open.words);

    await settle(open, result);
    assert.equal(await statusOf(open, 2), SEIZED);
    assert.equal((await burned()) - before, BOND);
    assert.equal(await open.contract.read.credits([team.account.address]), 0n);
    assert.equal(await open.contract.read.credits([relay.account.address]), open.stake);

    await networkHelpers.time.increaseTo(open.deadline + 1n);
    await open.contract.write.refundBond([open.trapId, 1n]);
    await open.contract.write.refundBond([open.trapId, 3n]);
    await assert.rejects(open.contract.write.refundBond([open.trapId, 2n]), /BondNotPending/);

    for (const [wallet, amount] of [[ann, BOND], [cleo, BOND], [relay, open.stake]] as const) {
      await viem.assertions.balancesHaveChanged(
        open.contract.write.withdraw({ account: wallet.account }),
        [{ address: open.contract.address, amount: -amount }],
      );
    }
    assert.equal(await publicClient.getBalance({ address: open.contract.address }), 0n);
  });

  describe('versions', () => {
    it('gives every partner its own version, close to the secret', async () => {
      const open = await openTrap();
      const versions = await Promise.all([1, 2, 3].map((partner) => readVersion(open, partner)));
      assert.equal(new Set(versions).size, 3);
      for (const version of versions.map(unpackPlan)) {
        for (const field of ['price', 'opening', 'supply'] as const) {
          assert.ok(version[field] >= PLAN[field] && version[field] < PLAN[field] + 128);
        }
      }
    });

    it('hides a version from the team, the payer and the other partners', async () => {
      const open = await openTrap({ bonds: 1 });
      await open.contract.write.postBond([open.trapId, 2n], { account: stranger.account, value: BOND });
      await assert.rejects(readVersion(open, 1, team), /not authorized/);
      await assert.rejects(readVersion(open, 1, bob), /not authorized/);
      await assert.rejects(readVersion(open, 2, stranger), /not authorized/);
      await readVersion(open, 2, bob);
    });
  });

  describe('rule 1: a leaker cannot win by reporting itself', () => {
    it('refuses a bond below twice the declared reward', async () => {
      const contract = await viem.deployContract('Moletrap');
      const deadline = BigInt((await networkHelpers.time.latest()) + DAY);
      const input = await encryptFor(contract.address, team, packPlan(PLAN), 1n);
      await assert.rejects(
        contract.write.createTrap([accounts, BOND, BOND / 2n + 1n, deadline, '', ...input]),
        /BondTooLow/,
      );
    });
  });

  describe('rule 2: guessing does not pay', () => {
    it('prices a guess at ten times its average gain', async () => {
      const { contract, stake } = await openTrap({ bonds: 1 });
      const tries = (await contract.read.VERSIONS()) / 3n;
      assert.ok(stake * tries >= 9n * (BOND + REWARD_VALUE));
    });

    it('burns the stake of a wrong report, and keeps every bond in place', async () => {
      const open = await openTrap();
      const before = await burned();
      const result = await report(open, packPlan(PLAN) + 200n);
      assert.equal(result.leaker, NOBODY);
      assert.equal(result.words, undefined);
      await settle(open, result);
      assert.equal((await burned()) - before, open.stake);
      assert.equal(await open.contract.read.credits([team.account.address]), 0n);
      for (const partner of [1, 2, 3]) assert.equal(await statusOf(open, partner), POSTED);
    });

    it('gives the team nothing for accusing an honest partner', async () => {
      const open = await openTrap();
      // Bob confirmed his price and his opening to the team, which tried the 128 supplies left. This is the right one.
      const lastTry = await readVersion(open, 2);
      const before = await burned();
      await settle(open, await report(open, lastTry));
      assert.equal(await statusOf(open, 2), SEIZED);
      assert.equal(await open.contract.read.credits([team.account.address]), 0n);
      assert.equal((await burned()) - before, BOND);
    });

    it('refuses a report without the exact stake', async () => {
      const open = await openTrap();
      const input = await encryptFor(open.contract.address, relay, 1n, newMask());
      await assert.rejects(
        open.contract.write.reportLeak([open.trapId, ...input], { account: relay.account, value: open.stake - 1n }),
        /WrongAmount/,
      );
    });
  });

  describe('rule 3: one reward, and the bonds come back', () => {
    it('gives the words to the first right report only, even before any result is public', async () => {
      const open = await openTrap();
      const first = await report(open, await readVersion(open, 1));
      const second = await report(open, await readVersion(open, 1));
      const third = await report(open, await readVersion(open, 3));
      assert.equal(first.words, open.words);
      assert.equal(second.words, undefined);
      assert.equal(third.words, undefined);

      for (const result of [third, second, first]) await settle(open, result);
      assert.deepEqual(await Promise.all([1, 2, 3].map((p) => statusOf(open, p))), [SEIZED, POSTED, SEIZED]);
      assert.equal(await open.contract.read.credits([team.account.address]), 0n);
      assert.equal(await open.contract.read.credits([relay.account.address]), 3n * open.stake);
    });

    it('stores its number of reports where the relay reads it', async () => {
      const open = await openTrap();
      const stored = () => publicClient.getStorageAt({ address: open.contract.address, slot: REPORT_COUNT_SLOT });
      assert.equal(BigInt((await stored())!), 0n);
      await report(open, 1n);
      await report(open, 2n);
      assert.equal(BigInt((await stored())!), 2n);
    });

    it('lets a witness find its report again after closing the page', async () => {
      const open = await openTrap();
      const mask = newMask();
      const input = await encryptFor(open.contract.address, relay, await readVersion(open, 1), mask);
      await assert.rejects(open.contract.read.reportOf([input[1]]), /UnknownReport/);
      await report(open, 1n);
      const { reportId } = await send(open, input);
      assert.equal(await open.contract.read.reportOf([input[1]]), reportId);
      const [, , , , maskedAnswer] = await open.contract.read.getReport([reportId]);
      const published = await fhevm.helpers.decryptPublicUint256({ euint256: maskedAnswer as Hex });
      assert.equal(rewardToWords(published ^ mask), open.words);
    });

    it('does not let a wrong report use up the reward', async () => {
      const open = await openTrap();
      await report(open, 1n);
      assert.equal((await report(open, await readVersion(open, 1))).words, open.words);
    });

    it('refunds nobody before the deadline or while a report is open', async () => {
      const open = await openTrap();
      const result = await report(open, await readVersion(open, 1));
      await assert.rejects(open.contract.write.refundBond([open.trapId, 1n]), /DeadlineNotPassed/);
      await networkHelpers.time.increaseTo(open.deadline + 1n);
      await assert.rejects(open.contract.write.refundBond([open.trapId, 1n]), /ReportsStillOpen/);
      await settle(open, result);
      await assert.rejects(open.contract.write.refundBond([open.trapId, 1n]), /BondNotPending/);
      await open.contract.write.refundBond([open.trapId, 2n]);
      assert.equal(await statusOf(open, 2), REFUNDED);
    });

    it('frees the bonds after 7 days if a report was never settled, and never pays twice', async () => {
      const open = await openTrap();
      const result = await report(open, await readVersion(open, 1));
      await networkHelpers.time.increaseTo(open.deadline + 7n * BigInt(DAY) + 1n);
      await open.contract.write.refundBond([open.trapId, 1n]);
      await settle(open, result);
      assert.equal(await statusOf(open, 1), REFUNDED);
      assert.equal(await open.contract.read.credits([team.account.address]), 0n);
    });

    it('sends the refund to the account that paid', async () => {
      const open = await openTrap({ bonds: 0 });
      await open.contract.write.postBond([open.trapId, 1n], { account: stranger.account, value: BOND });
      await networkHelpers.time.increaseTo(open.deadline + 1n);
      await open.contract.write.refundBond([open.trapId, 1n]);
      assert.equal(await open.contract.read.credits([stranger.account.address]), BOND);
      assert.equal(await open.contract.read.credits([ann.account.address]), 0n);
    });
  });

  describe('rule 4: only the number of the leaker becomes public', () => {
    it('keeps every version private after a right report', async () => {
      const open = await openTrap();
      await settle(open, await report(open, await readVersion(open, 2)));
      for (const partner of [1n, 2n, 3n]) {
        const [, , , version] = await open.contract.read.getPartner([open.trapId, partner]);
        await assert.rejects(fhevm.helpers.decryptPublicUint128({ euint128: version as Hex }), /not allowed for public decryption/);
      }
    });

    it('refuses a false number, a missing proof and a second settlement', async () => {
      const open = await openTrap();
      const result = await report(open, await readVersion(open, 2));
      await assert.rejects(settle(open, { ...result, leaker: 1 }), /KMSInvalidSigner/);
      await assert.rejects(settle(open, { ...result, proof: '0x' }), /EmptyDecryptionProof/);
      await settle(open, result);
      await assert.rejects(settle(open, result), /AlreadySettled/);
    });

    it('refuses the proof of another report', async () => {
      const open = await openTrap();
      const right = await report(open, await readVersion(open, 2));
      const wrong = await report(open, 1n);
      await assert.rejects(settle(open, { ...wrong, leaker: 2, proof: right.proof }), /KMSInvalidSigner/);
    });
  });

  describe('rule 5: a relay pays the gas and can steal nothing', () => {
    it('never publishes the words', async () => {
      const open = await openTrap();
      const { published } = await report(open, await readVersion(open, 1));
      assert.notEqual(published, wordsToReward(open.words));
    });

    it('refuses the same report twice, which would reveal the mask', async () => {
      const open = await openTrap();
      const input = await encryptFor(open.contract.address, relay, await readVersion(open, 1), newMask());
      await send(open, input);
      await assert.rejects(send(open, input), /MaskAlreadyUsed/);
    });

    it('refuses to try the report on another trap first, which would also reveal the mask', async () => {
      const open = await openTrap();
      const decoy = await openTrap({ moletrap: open.contract });
      const mask = newMask();
      const input = await encryptFor(open.contract.address, relay, await readVersion(open, 1), mask);
      assert.equal((await send(decoy, input)).published, mask);
      await assert.rejects(send(open, input), /MaskAlreadyUsed/);
    });

    it('refuses a report whose mask was swapped', async () => {
      const open = await openTrap();
      const [leak, , proof] = await encryptFor(open.contract.address, relay, await readVersion(open, 1), newMask());
      const [, ownMask, ownProof] = await encryptFor(open.contract.address, relay, 1n, newMask());
      await assert.rejects(send(open, [leak, ownMask, proof]), /InvalidInputHandle/);
      await assert.rejects(send(open, [leak, ownMask, ownProof]), /InvalidInputHandle/);
    });

    it('refuses the leak in the place of the mask, which would publish it', async () => {
      const open = await openTrap();
      const [leak, mask, proof] = await encryptFor(open.contract.address, relay, await readVersion(open, 1), newMask());
      await assert.rejects(send(open, [mask, leak, proof]), /InvalidType/);
    });

    it('refuses a report without a proof, or sent by an account the witness did not name', async () => {
      const open = await openTrap();
      const input = await encryptFor(open.contract.address, relay, await readVersion(open, 1), newMask());
      await assert.rejects(send(open, [input[0], input[1], '0x']), /ProofRequired/);
      await assert.rejects(send(open, input, stranger), /InvalidSigner/);
    });
  });

  describe('limits', () => {
    it('closes at the deadline, and refuses wrong bonds', async () => {
      const open = await openTrap({ bonds: 1 });
      const { contract, trapId } = open;
      await assert.rejects(contract.write.postBond([trapId, 1n], { value: BOND }), /BondNotPending/);
      await assert.rejects(contract.write.postBond([trapId, 2n], { value: BOND - 1n }), /WrongAmount/);
      await assert.rejects(contract.write.postBond([trapId, 4n], { value: BOND }), /UnknownPartner/);
      await assert.rejects(contract.write.postBond([trapId + 1n, 1n], { value: BOND }), /UnknownTrap/);
      const input = await encryptFor(contract.address, relay, 1n, newMask());
      await networkHelpers.time.increaseTo(open.deadline + 1n);
      await assert.rejects(send(open, input), /DeadlinePassed/);
      await assert.rejects(contract.write.postBond([trapId, 2n], { value: BOND }), /DeadlinePassed/);
    });

    it('refuses a report while no bond is posted', async () => {
      const open = await openTrap({ bonds: 0 });
      assert.equal(await statusOf(open, 1), MISSING);
      const input = await encryptFor(open.contract.address, relay, 1n, newMask());
      await assert.rejects(send(open, input), /NoBondPosted/);
    });

    it('stays below the Zama limits with 20 partners', async () => {
      const contract = await viem.deployContract('Moletrap');
      const deadline = BigInt((await networkHelpers.time.latest()) + DAY);
      const input = await encryptFor(contract.address, team, packPlan(PLAN), 1n);
      const twenty = Array.from({ length: 20 }, () => ann.account.address);
      await contract.write.createTrap([twenty, BOND, REWARD_VALUE, deadline, '', ...input]);
      for (let partner = 1n; partner <= 20n; partner++) {
        await contract.write.postBond([0n, partner], { value: BOND });
      }
      const open = { contract, trapId: 0n, words: '', deadline, stake: (await contract.read.getTrap([0n]))[3] };
      const { hash, leaker } = await report(open, await readVersion(open, 20, ann));
      assert.equal(leaker, 20);
      const { globalHCU, maxHCUDepth } = await fhevm.computeTransactionHCU(hash);
      const { gasUsed } = await publicClient.getTransactionReceipt({ hash });
      console.log(`report with 20 partners: ${globalHCU} HCU, depth ${maxHCUDepth}, ${gasUsed} gas`);
      assert.ok(globalHCU < 20_000_000 && maxHCUDepth < 5_000_000);
    });
  });
});

describe('secret', () => {
  it('turns 24 words into one number and back', () => {
    const words = newWords();
    assert.equal(words.split(' ').length, 24);
    assert.equal(rewardToWords(wordsToReward(` ${words.toUpperCase()} `)), words);
    assert.equal(rewardToWords(0n), undefined);
    assert.throws(() => wordsToReward('abandon '.repeat(12)));
  });

  it('packs a plan and refuses numbers that do not fit', () => {
    assert.deepEqual(unpackPlan(packPlan(PLAN)), PLAN);
    assert.throws(() => packPlan({ ...PLAN, price: 1.5 }), RangeError);
    assert.throws(() => packPlan({ ...PLAN, supply: 2 ** 40 }), RangeError);
  });
});
