// The practice wallet: in the demo, it pays the report of a visitor who has no Zcash wallet. Test ZEC only.
// Its 24 words are a secret of the server. It is rebuilt from the chain at each payment: nothing is stored.
import type { createWalletClient } from '@zcashlabs/zcash.js';

import { openBridge } from '../scripts/zcash/bridge.ts';
import { PRACTICE, ZCASH } from '../shared/moletrap.ts';

const SERVER = 'https://testnet.zec.rocks';
/** Test money: one block is enough to spend it again. */
const CONFIRMATIONS = { trusted: 1, untrusted: 1, allowZeroConfirmationShielding: false };
/** After this many blocks, about 50 minutes, a payment that no block took is void. */
const EXPIRY_BLOCKS = 40;

type Wallet = Awaited<ReturnType<typeof createWalletClient>>;
type Transfer = { to: string; amount: bigint; memo?: string };
type Transfers = readonly [Transfer, ...Transfer[]];

/** Pays our relay with this message, and gives the Zcash transaction. `turn` chooses the account that pays first. */
export type PayInPractice = (memo: string, turn: number) => Promise<string>;

/** Only the tests give their own `open`. */
export function practiceWallet(words: string, open: typeof openPractice = openPractice): PayInPractice {
  let last: Promise<unknown> = Promise.resolve();
  const pay = async (memo: string, turn: number) => {
    // An account waits for a block between two payments: when one is busy or empty, the next one pays.
    for (let i = 0; i < 3; i++) {
      const index = 1 + ((turn + i) % PRACTICE.accounts);
      const payment = await open(words, [index], ([account]) =>
        account.pay([{ to: ZCASH.address, amount: ZCASH.price, memo }]),
      );
      if (payment !== undefined) return payment;
    }
    throw new Error('Every account of the practice wallet is busy or empty.');
  };
  // One at a time: a payment takes all the computing power of the server for a few seconds.
  return (memo, turn) => {
    const mine = last.catch(() => undefined).then(() => pay(memo, turn));
    last = mine;
    return mine;
  };
}

export type PracticeAccount = {
  index: number;
  address: () => Promise<string>;
  balance: () => Promise<{ ready: bigint; total: bigint }>;
  /** Undefined when this account has no money ready: spent by a payment that waits for its block, or never received. */
  pay: (transfers: Transfers) => Promise<string | undefined>;
};

/** Reads the chain since the block of `PRACTICE`, then opens these accounts of the wallet. */
export async function openPractice<T>(words: string, indexes: number[], work: (accounts: PracticeAccount[]) => Promise<T>): Promise<T> {
  // 30 MB: loaded only by the server that pays.
  const zcash = await import('@zcashlabs/zcash.js');
  const bridge = openBridge(SERVER);
  const toClose: (() => unknown)[] = [bridge.close];
  try {
    const light = await zcash.createLightClient(SERVER, {
      network: 'testnet',
      transportOptions: { fetch: bridge.fetch, timeoutMs: 20_000 },
    });
    const wallet = await zcash.createWalletClient({
      network: light.network,
      storage: { kind: 'memory' },
      light,
      broadcaster: light,
      confirmations: CONFIRMATIONS,
      observation: { pollIntervalMs: 5_000, maxBufferedUpdates: 16 },
      recovery: { mode: 'offline' },
      transactionPolicy: {
        spendPools: ['ironwood'],
        transparent: 'disallow',
        changePool: 'ironwood',
        feeRule: 'zip317-standard',
        confirmations: CONFIRMATIONS,
        expiry: { kind: 'offset', blocks: EXPIRY_BLOCKS },
        lockExpiryBlocks: 20,
        shieldingThreshold: 10_000n,
        freshness: { mode: 'catch-up', maxLagBlocks: 2, timeoutMs: 20_000 },
      },
    });
    toClose.unshift(() => wallet.close());
    const birthday = await zcash.resolveBirthday({ light, firstScanHeight: PRACTICE.since });
    const accounts: PracticeAccount[] = [];
    for (const index of indexes) {
      const mnemonic = new TextEncoder().encode(words);
      const { account, signer } = await wallet.accounts.import({ mnemonic, accountIndex: zcash.accountIndex(index), birthday });
      const binding = await wallet.accounts.attachSigner({ accountId: account.id, signer });
      toClose.unshift(() => signer.dispose());
      toClose.unshift(() => binding.dispose());
      accounts.push(accountOf(wallet, account.id, index));
    }
    const { targetReached } = await wallet.sync();
    if (!targetReached) throw new Error('The Zcash testnet server did not send every block.');
    return await work(accounts);
  } finally {
    for (const close of toClose) await Promise.resolve(close()).catch(() => undefined);
  }
}

const paymentOf = ({ to, amount, memo }: Transfer) => ({ to, amount, ...(memo === undefined ? {} : { memo: { text: memo } }) });

function accountOf(wallet: Wallet, accountId: Parameters<Wallet['getBalance']>[0]['accountId'], index: number): PracticeAccount {
  return {
    index,
    address: async () => {
      const request = { format: 'unified', transparent: 'omit', sapling: 'omit', ironwood: 'require' } as const;
      return (await wallet.addresses.next({ accountId, request })).address;
    },
    balance: async () => {
      const { amounts } = await wallet.getBalance({ accountId });
      return { ready: amounts?.ironwood.spendable ?? 0n, total: amounts?.total ?? 0n };
    },
    pay: async ([first, ...others]) => {
      const payments = [paymentOf(first), ...others.map(paymentOf)] as const;
      let pending;
      try {
        pending = await wallet.send({ accountId, payments, idempotencyKey: crypto.randomUUID() });
      } catch (error) {
        if ((error as { code?: string }).code === 'INSUFFICIENT_FUNDS') return undefined;
        throw error;
      }
      const { steps } = await pending.snapshot();
      const outcomes = steps.flatMap(({ attempts }) => attempts.map(({ outcome }) => outcome));
      // The network refuses money that another payment, not in a block yet, is already spending.
      if (outcomes.includes('rejected')) return undefined;
      const payment = steps.at(-1)?.txid;
      if (!payment || !outcomes.includes('acknowledged')) throw new Error('The Zcash testnet server did not take the payment.');
      return payment;
    },
  };
}
