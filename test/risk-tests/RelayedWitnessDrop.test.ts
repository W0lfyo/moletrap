import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import type { Hex } from 'viem';

import { randomUint256, randomUint32 } from '../random.ts';

describe('RelayedWitnessDrop (option B)', async () => {
  const { fhevm, viem } = await network.create();
  const [team, relay, thief] = await viem.getWalletClients();
  const mark = randomUint32();
  const wrongMark = (mark ^ 1) >>> 0;
  const reward = randomUint256();

  async function deployLoaded() {
    const drop = await viem.deployContract('RelayedWitnessDrop');
    const { encryptedValues, inputProof } = await fhevm.client.encryptValues({
      values: [
        { type: 'uint32', value: mark },
        { type: 'uint256', value: reward },
      ],
      contractAddress: drop.address,
      userAddress: team.account.address,
    });
    await drop.write.load([encryptedValues[0], encryptedValues[1], inputProof]);
    return drop;
  }

  type Drop = Awaited<ReturnType<typeof deployLoaded>>;

  /** What the witness prepares offline. The proof names the relay, which sends the transaction. */
  async function prepare(drop: Drop, guess: number, mask: bigint) {
    const { encryptedValues, inputProof } = await fhevm.client.encryptValues({
      values: [
        { type: 'uint32', value: guess },
        { type: 'uint256', value: mask },
      ],
      contractAddress: drop.address,
      userAddress: relay.account.address,
    });
    return [encryptedValues[0], encryptedValues[1], inputProof] as const;
  }

  async function readPublicAnswer(drop: Drop) {
    return fhevm.helpers.decryptPublicUint256({ euint256: (await drop.read.maskedAnswerOf([0n])) as Hex });
  }

  it('publishes an answer that only the holder of the mask can turn into the reward', async () => {
    const drop = await deployLoaded();
    const mask = randomUint256();
    await drop.write.claim(await prepare(drop, mark, mask), { account: relay.account });

    const published = await readPublicAnswer(drop);
    assert.notEqual(published, reward);
    assert.equal(published ^ mask, reward);
  });

  it('gives zero for a wrong mark', async () => {
    const drop = await deployLoaded();
    const mask = randomUint256();
    await drop.write.claim(await prepare(drop, wrongMark, mask), { account: relay.account });
    assert.equal((await readPublicAnswer(drop)) ^ mask, 0n);
  });

  it('stops a relay from swapping the mask of the witness for its own', async () => {
    const drop = await deployLoaded();
    const [guess, , witnessProof] = await prepare(drop, mark, randomUint256());
    const [, relayMask, relayProof] = await prepare(drop, wrongMark, randomUint256());

    await assert.rejects(drop.write.claim([guess, relayMask, witnessProof], { account: relay.account }));
    await assert.rejects(drop.write.claim([guess, relayMask, relayProof], { account: relay.account }));
  });

  it('rejects the same claim sent by an account the witness did not name', async () => {
    const drop = await deployLoaded();
    const claim = await prepare(drop, mark, randomUint256());
    await assert.rejects(drop.write.claim(claim, { account: thief.account }));
  });
});
