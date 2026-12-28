// Everything the browser does with Zama: encrypt, read as a partner, read what is public.
import { bscTestnet as zamaBscTestnet, sepolia as zamaSepolia } from '@fhevm/sdk/chains';
import { createFhevmClient, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import {
  ContractFunctionRevertedError,
  createPublicClient,
  fallback,
  http,
  type Address,
  type BaseError,
  type Hex,
  type LocalAccount,
} from 'viem';
import { bscTestnet, sepolia } from 'viem/chains';

import { MOLETRAP, moletrapAbi } from '../../shared/moletrap.ts';

export const chain = createPublicClient({
  chain: bscTestnet,
  transport: fallback([http('https://bsc-testnet-rpc.publicnode.com'), http()]),
});
export const contract = { address: MOLETRAP, abi: moletrapAbi } as const;

let ready: Promise<ReturnType<typeof create>> | undefined;

function create() {
  setFhevmRuntimeConfig({});
  return createFhevmClient({
    chain: zamaBscTestnet,
    publicClient: chain,
    options: {
      // Zama records its public key on Ethereum Sepolia: the browser checks that it received the right one.
      keyVerification: {
        chain: zamaSepolia,
        client: createPublicClient({
          chain: sepolia,
          transport: fallback([http('https://ethereum-sepolia-rpc.publicnode.com'), http()]),
        }),
      },
    },
  });
}

/** Loads Zama once. After a failure, the next call tries again. */
export function zama() {
  ready ??= (async () => {
    const client = create();
    await client.ready;
    return client;
  })().catch((error: unknown) => {
    ready = undefined;
    throw error;
  });
  return ready;
}

/** Zama needs a few seconds after a transaction, and a public service can miss a call. */
async function patiently<T>(action: () => Promise<T>, tries = 3): Promise<T> {
  for (let left = tries - 1; ; left--) {
    try {
      return await action();
    } catch (error) {
      if (left === 0) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
  }
}

/** Encrypts both values in one proof, which only `sender` can use, and only in the Moletrap contract. */
export async function encryptPair(sender: Address, plan: bigint, secret: bigint) {
  const client = await zama();
  const { encryptedValues, inputProof } = await patiently(() =>
    client.encryptValues({
      values: [
        { type: 'uint128', value: plan },
        { type: 'uint256', value: secret },
      ],
      contractAddress: MOLETRAP,
      userAddress: sender,
    }),
  );
  return { first: encryptedValues[0] as Hex, second: encryptedValues[1] as Hex, proof: inputProof as Hex };
}

/** Reads a version as its partner, with a signature and no transaction. */
export async function readVersion(partner: LocalAccount, handle: Hex): Promise<bigint> {
  const client = await zama();
  return patiently(async () => {
    const transportKeyPair = await client.generateTransportKeyPair();
    const signedPermit = await client.signLegacyDecryptionPermit({
      contractAddresses: [MOLETRAP],
      startTimestamp: Math.floor(Date.now() / 1000) - 60,
      durationSeconds: 24 * 60 * 60,
      signerAddress: partner.address,
      signer: partner,
      transportKeyPair,
    });
    const [clear] = await client.decryptValues({
      encryptedValues: [handle],
      contractAddress: MOLETRAP,
      transportKeyPair,
      signedPermit,
    });
    return BigInt(clear.value as bigint);
  });
}

/** The report sent with this mask, or undefined if it never reached the chain. */
export async function findReport(maskHandle: Hex): Promise<number | undefined> {
  try {
    return Number(await chain.readContract({ ...contract, functionName: 'reportOf', args: [maskHandle] }));
  } catch (error) {
    if ((error as BaseError).walk?.((cause) => cause instanceof ContractFunctionRevertedError)) return undefined;
    throw error;
  }
}

/** What anyone can read about a report: the number of the leaker, signed by Zama, and the masked answer. */
export async function readReport(reportId: number) {
  const client = await zama();
  const [, , settled, leaker, maskedAnswer] = await patiently(() =>
    chain.readContract({ ...contract, functionName: 'getReport', args: [BigInt(reportId)] }),
  );
  const [verdict, answer] = await Promise.all([
    patiently(() => client.decryptPublicValuesWithSignatures({ encryptedValues: [leaker] })),
    patiently(() => client.decryptPublicValue({ encryptedValue: maskedAnswer })),
  ]);
  return {
    settled,
    leaker: Number(verdict.clearValues[0].value),
    proof: verdict.checkSignaturesArgs.decryptionProof as Hex,
    maskedAnswer: BigInt(answer.value as bigint),
  };
}
