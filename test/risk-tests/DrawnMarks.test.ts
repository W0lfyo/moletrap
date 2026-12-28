import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import type { Hex } from 'viem';

const FIELD = 1n << 40n;
const MARK = 0x7fn;
const pack = (...fields: bigint[]) => fields.reduce((sum, field, i) => sum + field * FIELD ** BigInt(i), 0n);
const unpack = (packed: bigint) => [0n, 1n, 2n].map((i) => (packed / FIELD ** i) % FIELD);

describe('DrawnMarks', async () => {
  const { fhevm, viem } = await network.create();
  const [team, ann, bob, cleo] = await viem.getWalletClients();
  const partners = [ann, bob, cleo];
  const secret = [42_000n, 29_700_000n, 1_000_000n];

  async function drawn() {
    const contract = await viem.deployContract('DrawnMarks', [partners.map((p) => p.account.address)]);
    const { externalEuint128, inputProof } = await fhevm.helpers.encryptUint128({
      value: pack(...secret),
      contractAddress: contract.address,
      userAddress: team.account.address,
    });
    const hash = await contract.write.draw([externalEuint128, inputProof]);
    return { contract, hash };
  }
  type Contract = Awaited<ReturnType<typeof drawn>>['contract'];

  const read = async (contract: Contract, partner: number, reader: typeof team) =>
    fhevm.helpers.decryptUint128({
      euint128: (await contract.read.versionOf([BigInt(partner)])) as Hex,
      contractAddress: contract.address,
      userAddress: reader.account.address,
    });

  async function accuse(contract: Contract, leaked: bigint) {
    const { externalEuint128, inputProof } = await fhevm.helpers.encryptUint128({
      value: leaked,
      contractAddress: contract.address,
      userAddress: team.account.address,
    });
    const hash = await contract.write.accuse([externalEuint128, inputProof]);
    const { clearValue, checkSignaturesArgs } = await fhevm.helpers.decryptPublicUint8WithSignatures({
      euint8: (await contract.read.verdict()) as Hex,
    });
    return { hash, number: Number(clearValue), proof: checkSignaturesArgs.decryptionProof };
  }

  it('gives each partner a different version, close to the secret', async () => {
    const { contract } = await drawn();
    const versions = await Promise.all(partners.map((p, i) => read(contract, i, p)));
    assert.equal(new Set(versions).size, 3);
    for (const version of versions) {
      unpack(version).forEach((field, i) => assert.ok(field >= secret[i] && field <= secret[i] + MARK));
    }
  });

  it('hides every version from the team and from the other partners', async () => {
    const { contract } = await drawn();
    await assert.rejects(read(contract, 0, team), /not authorized/);
    await assert.rejects(read(contract, 0, bob), /not authorized/);
  });

  it('reveals the number of the leaker and nothing else', async () => {
    const { contract } = await drawn();
    const { number, proof } = await accuse(contract, await read(contract, 1, bob));
    assert.equal(number, 2);
    await contract.write.reveal([number, proof]);
    assert.equal(await contract.read.leaker(), 2);
    for (const i of [0n, 1n, 2n]) {
      await assert.rejects(
        fhevm.helpers.decryptPublicUint128({ euint128: (await contract.read.versionOf([i])) as Hex }),
      );
    }
  });

  it('refuses a false number, even with a real proof', async () => {
    const { contract } = await drawn();
    const { proof } = await accuse(contract, await read(contract, 1, bob));
    await assert.rejects(contract.write.reveal([1, proof]));
    await assert.rejects(contract.write.reveal([2, '0x']));
  });

  it('answers 0 for a version that belongs to nobody, and stays below the Zama limits', async () => {
    const { contract, hash } = await drawn();
    const { number, hash: accuseHash } = await accuse(contract, pack(1n, 2n, 3n));
    assert.equal(number, 0);
    for (const [name, h] of [['draw', hash], ['accuse', accuseHash]] as const) {
      const { globalHCU, maxHCUDepth } = await fhevm.computeTransactionHCU(h);
      console.log(`${name}: ${globalHCU} HCU, depth ${maxHCUDepth}`);
      assert.ok(globalHCU < 20_000_000 && maxHCUDepth < 5_000_000);
    }
  });
});
