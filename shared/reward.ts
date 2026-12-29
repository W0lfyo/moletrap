// What a trap says about its reward, in the public text `rewardWallet`: "<viewing key> <payment or -> <name of the secret>".
// The payment tells where to look: searching the whole chain for the money of a wallet would take many minutes.
import { DEMO } from './moletrap.ts';

export type RewardWallet = {
  viewingKey: string;
  /** The Zcash transaction that filled the wallet. */
  payment?: string;
  /** What the team calls its secret, so that a witness can recognise the trap. */
  name?: string;
};

export const MAX_NAME = 60;

export const isDemoText = (text: string) => text === DEMO.rewardWallet;

/** What to do with the 24 words that a trap with this public text gave. */
export const adviceFor = (text: string) =>
  isDemoText(text)
    ? 'This wallet is empty: this trap is a demo.'
    : 'Import them in an empty Noir Wallet, in Testnet Mode, then send the money to a new address.';

export const writeReward = ({ viewingKey, payment = '-', name }: RewardWallet) =>
  [viewingKey, payment, name].filter((part) => part !== undefined).join(' ');

/** Undefined for any other text: anyone can write anything in its own trap. */
export function readRewardText(text: string): RewardWallet | undefined {
  const [, viewingKey, payment, name] = /^(uview(?:test)?1[a-z0-9]{50,1000}) (-|[0-9a-f]{64})(?: ([^\p{C}]{1,60}))?$/u.exec(text) ?? [];
  if (viewingKey === undefined) return undefined;
  return { viewingKey, ...(payment !== '-' && { payment }), ...(name !== undefined && { name }) };
}

/** What the relay answers about a reward. Amounts in hundred-millionths of a ZEC, as text. */
export type RewardState = {
  /** What the payment put in the wallet. */
  filled: string;
  /** What is left of it. */
  left: string;
  payment: string;
  block: number;
  /** The first payment that took money out. */
  spent?: { payment: string; block: number };
  /** The last block read, and when. */
  checked: { block: number; time: string };
};
