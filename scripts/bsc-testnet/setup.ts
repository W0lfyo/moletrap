// Shared by the BSC testnet scripts: real Zama relayer, real transactions, no mock.
import { mkdirSync, writeFileSync } from 'node:fs';

import { bscTestnet as zamaBscTestnet, sepolia as zamaSepolia } from '@fhevm/sdk/chains';
import { createFhevmClient, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import { network } from 'hardhat';
import { createPublicClient, formatEther, http, type Address, type Hex, type LocalAccount, type WalletClient } from 'viem';
import { bscTestnet, sepolia } from 'viem/chains';

const { viem } = await network.create({ network: 'bscTestnet' });
const [team, witness, stranger, relay] = await viem.getWalletClients();
const publicClient = await viem.getPublicClient({ pollingInterval: 1_000 });

setFhevmRuntimeConfig({});
const fhevm = createFhevmClient({
  chain: zamaBscTestnet,
  publicClient: createPublicClient({ chain: bscTestnet, transport: http(process.env.BSC_TESTNET_RPC_URL) }),
  options: {
    // Zama records its public key on Ethereum only. The client reads it there, for free, to check
    // that the relayer serves the right key.
    keyVerification: {
      chain: zamaSepolia,
      client: createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL) }),
    },
  },
});
await timed('Zama client ready', () => fhevm.ready);

export { fhevm, publicClient, relay, stranger, team, viem, witness };

/** Everything worth keeping as evidence. No key and no secret value goes in here. */
export const report: Record<string, unknown> = { date: new Date().toISOString(), chainId: 97 };

export async function timed<T>(label: string, action: () => Promise<T>): Promise<T> {
  const start = performance.now();
  const result = await action();
  console.log(`${label}: ${((performance.now() - start) / 1000).toFixed(1)} s`);
  return result;
}

/** Waits for the transaction, then records its hash, its gas and its cost. */
export async function record(label: string, hash: Hex) {
  const start = performance.now();
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  const seconds = Number(((performance.now() - start) / 1000).toFixed(1));
  if (receipt.status !== 'success') throw new Error(`${label} reverted: ${hash}`);
  const cost = formatEther(receipt.gasUsed * receipt.effectiveGasPrice);
  report[label] = { hash, gas: Number(receipt.gasUsed), costInTestBnb: cost, confirmationSeconds: seconds };
  console.log(`${label}: ${receipt.gasUsed} gas, ${cost} tBNB, confirmed in ${seconds} s, ${hash}`);
  return receipt;
}

export async function encrypt(contractAddress: Address, userAddress: Address, uint32: number, uint256?: bigint) {
  const values: { type: string; value: number | bigint }[] = [{ type: 'uint32', value: uint32 }];
  if (uint256 !== undefined) values.push({ type: 'uint256', value: uint256 });
  return fhevm.encryptValues({ values, contractAddress, userAddress });
}

/** Decrypts a value as its reader, with a permit signed by that reader. */
export async function decryptAs(
  reader: WalletClient | LocalAccount,
  contractAddress: Address,
  handle: Hex,
): Promise<bigint> {
  const signerAddress = 'address' in reader ? reader.address : reader.account?.address;
  if (signerAddress === undefined) throw new Error('The wallet has no account.');
  const transportKeyPair = await fhevm.generateTransportKeyPair();
  const signedPermit = await fhevm.signLegacyDecryptionPermit({
    contractAddresses: [contractAddress],
    startTimestamp: Math.floor(Date.now() / 1000) - 60,
    durationSeconds: 24 * 60 * 60,
    signerAddress,
    signer: reader,
    transportKeyPair,
  });
  const [clear] = await fhevm.decryptValues({
    encryptedValues: [handle],
    contractAddress,
    transportKeyPair,
    signedPermit,
  });
  return BigInt(clear.value as bigint);
}

/** Runs a script and stops at the first error: the Zama workers would keep the process alive. */
export async function run(name: string, script: () => Promise<void>): Promise<never> {
  try {
    await script();
  } catch (error) {
    console.error(`FAILED: ${String(error).slice(0, 600)}`);
    process.exit(1);
  }
  return saveReport(name);
}

/** Writes the evidence, then exits: the Zama workers would keep the process alive. */
export function saveReport(name: string): never {
  mkdirSync('evidence', { recursive: true });
  writeFileSync(`evidence/${name}.json`, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Saved evidence/${name}.json`);
  process.exit(0);
}
