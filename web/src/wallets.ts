// The BNB Chain wallet of a team or a partner: any wallet that announces itself to web pages (EIP-6963).
import { createWalletClient, custom, getAddress, type Address, type EIP1193Provider, type Hex, type TransactionReceipt } from 'viem';
import { bscTestnet } from 'viem/chains';

import { chain, contract } from './chain.ts';
import { $, el, messageOf } from './ui.ts';

type Found = { name: string; provider: EIP1193Provider };
const announced = new Map<string, Found>();
addEventListener('eip6963:announceProvider', (event) => {
  const { info, provider } = (event as CustomEvent<{ info: { uuid: string; name: string }; provider: EIP1193Provider }>).detail;
  announced.set(info.uuid, { name: info.name, provider });
});

function found(): Found[] {
  dispatchEvent(new Event('eip6963:requestProvider'));
  const older = (window as { ethereum?: EIP1193Provider }).ethereum;
  return announced.size > 0 || older === undefined ? [...announced.values()] : [{ name: 'your wallet', provider: older }];
}

const codeOf = (error: unknown): unknown => {
  const { code, cause } = error as { code?: unknown; cause?: unknown };
  return code ?? (cause ? codeOf(cause) : undefined);
};
const REFUSED = 4001;

async function connect({ provider }: Found) {
  const [account] = await provider.request({ method: 'eth_requestAccounts' });
  const address = getAddress(account);
  const client = createWalletClient({ account: address, chain: bscTestnet, transport: custom(provider) });
  if ((await client.getChainId()) !== bscTestnet.id) {
    await client.switchChain(bscTestnet).catch(async (error: unknown) => {
      if (codeOf(error) === REFUSED) throw error;
      // The wallet does not know BSC testnet yet.
      await client.addChain({ chain: bscTestnet });
      await client.switchChain(bscTestnet);
    });
  }

  /** Tries the call for free, asks the owner to confirm it, then waits for its block. */
  async function send(call: {
    functionName: 'createTrap' | 'postBond' | 'refundBond' | 'withdraw';
    args: readonly unknown[];
    value?: bigint;
  }): Promise<TransactionReceipt> {
    const [now] = await client.getAddresses();
    if (now !== undefined && getAddress(now) !== address) throw new Error('Your wallet is on another account. Connect it again.');
    if ((await chain.getBalance({ address })) <= (call.value ?? 0n)) throw new Error('Not enough test BNB in this account.');
    const { request } = await chain.simulateContract({ ...contract, ...call, account: address } as never).catch((error: Error) => {
      const reason = /custom error '(\w+)|Error: (\w+)\(/.exec(error.message);
      throw reason === null ? error : new Error(`The contract refuses this: ${reason[1] ?? reason[2]}.`);
    });
    const hash: Hex = await client.writeContract(request).catch((error: unknown) => {
      throw codeOf(error) === REFUSED ? new Error('You refused in your wallet. Nothing was sent.') : error;
    });
    const receipt = await chain.waitForTransactionReceipt({ hash, timeout: 90_000 });
    if (receipt.status !== 'success') throw new Error('The transaction failed. Its gas is lost, nothing else moved.');
    return receipt;
  }
  return { address: address as Address, signer: client as never, send };
}
export type BnbWallet = Awaited<ReturnType<typeof connect>>;

/** Fills `wallets` with one button for each wallet of this browser. */
export function askWallet(done: (wallet: BnbWallet) => void) {
  const place = $('wallets');
  const list = found();
  const again = el('button', { type: 'button', className: 'second' }, 'Look again');
  again.addEventListener('click', () => askWallet(done));
  if (list.length === 0) {
    place.replaceChildren(
      el('p', {}, 'No BNB Chain wallet in this browser. Install one, for example Noir Wallet or MetaMask, then look again.'),
      again,
    );
    return;
  }
  const error = el('p', { className: 'error', role: 'alert' });
  const buttons = list.map((wallet) => {
    const button = el('button', { type: 'button' }, `Connect ${wallet.name}`);
    button.addEventListener('click', async () => {
      buttons.forEach((each) => (each.disabled = true));
      error.textContent = '';
      try {
        const connected = await connect(wallet);
        place.replaceChildren(el('p', {}, `${wallet.name[0].toUpperCase()}${wallet.name.slice(1)} is connected: `, el('span', { className: 'number' }, connected.address)));
        done(connected);
      } catch (problem) {
        error.textContent = codeOf(problem) === REFUSED ? 'You refused in your wallet.' : messageOf(problem);
        buttons.forEach((each) => (each.disabled = false));
      }
    });
    return button;
  });
  place.replaceChildren(el('div', { className: 'actions' }, ...buttons), error);
}
