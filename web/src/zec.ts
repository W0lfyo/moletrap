// Noir Wallet, through its official package. Loaded only when the witness chooses to pay in ZEC.
import { detectProvider, ZcashClient } from '@noir-wallet/sdk/chains/zcash';

export type ZecTransfer = { to: string; amount: string; memo?: string };

/** Asks Noir Wallet for access. Undefined when this browser does not have it. */
export async function connectWallet() {
  const provider = await detectProvider(1_500).catch(() => undefined);
  if (provider === undefined) return undefined;
  const wallet = new ZcashClient(provider);
  const { shielded, accounts } = await wallet.connect();
  // A site cannot change this setting: only the user can.
  if (!shielded?.startsWith('utest')) {
    throw new Error('Noir Wallet is on the main network. Turn on Testnet Mode in its Developer Settings, then try again.');
  }
  return {
    /** How many accounts the user shared with this site. */
    accounts: accounts.length,
    // From the private balance only: a payment from a public address would show who reports.
    pay: (transfer: ZecTransfer) => wallet.sendTransaction({ ...transfer, fundingSource: 'shielded' }),
  };
}
export type Wallet = NonNullable<Awaited<ReturnType<typeof connectWallet>>>;
