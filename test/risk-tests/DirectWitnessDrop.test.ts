import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import type { Hex } from 'viem';

import { randomUint256, randomUint32 } from '../random.ts';

describe('DirectWitnessDrop (option A)', async () => {
  const { fhevm, viem } = await network.create();
  const [team, witness, stranger] = await viem.getWalletClients();
  const mark = randomUint32();
  const wrongMark = (mark ^ 1) >>> 0;
  const reward = randomUint256();

  async function deployLoaded() {
    const drop = await viem.deployContract('DirectWitnessDrop');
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
  type Wallet = typeof witness;

  async function claim(drop: Drop, wallet: Wallet, guess: number) {
    const { externalEuint32, inputProof } = await fhevm.helpers.encryptUint32({
      value: guess,
      contractAddress: drop.address,
      userAddress: wallet.account.address,
    });
    return drop.write.claim([externalEuint32, inputProof], { account: wallet.account });
  }

  async function readAnswer(drop: Drop, owner: Wallet, reader: Wallet) {
    return fhevm.helpers.decryptUint256({
      euint256: (await drop.read.answerOf([owner.account.address])) as Hex,
      contractAddress: drop.address,
      userAddress: reader.account.address,
    });
  }

  it('gives the full 256-bit reward to a witness with the right mark', async () => {
    const drop = await deployLoaded();
    await claim(drop, witness, mark);
    assert.equal(await readAnswer(drop, witness, witness), reward);
  });

  it('gives zero to a witness with a wrong mark', async () => {
    const drop = await deployLoaded();
    await claim(drop, stranger, wrongMark);
    assert.equal(await readAnswer(drop, stranger, stranger), 0n);
  });

  it('stops anyone else, team included, from reading the answer of the witness', async () => {
    const drop = await deployLoaded();
    await claim(drop, witness, mark);
    await assert.rejects(readAnswer(drop, witness, stranger), /not authorized/);
    await assert.rejects(readAnswer(drop, witness, team), /not authorized/);
  });

  it('rejects a claim copied from another witness', async () => {
    const drop = await deployLoaded();
    const { externalEuint32, inputProof } = await fhevm.helpers.encryptUint32({
      value: mark,
      contractAddress: drop.address,
      userAddress: witness.account.address,
    });
    await assert.rejects(drop.write.claim([externalEuint32, inputProof], { account: stranger.account }));
  });

  it('stays far below the Zama compute limits', async () => {
    const drop = await deployLoaded();
    const { globalHCU, maxHCUDepth } = await fhevm.computeTransactionHCU(await claim(drop, witness, mark));
    assert.ok(globalHCU < 20_000_000 && maxHCUDepth < 5_000_000);
    console.log(`claim A: ${globalHCU} HCU, depth ${maxHCUDepth}`);
  });
});
