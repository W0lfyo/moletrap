// What a trap says about its Zcash wallet, in the public text `rewardWallet`: the viewing key, then the payment that filled it.
// The payment tells where to look: searching the whole chain for the money of a wallet would take many minutes.

export type RewardWallet = { viewingKey: string; payment: string };

export const writeReward = ({ viewingKey, payment }: RewardWallet) => `${viewingKey} ${payment}`;

/** Undefined when the text is not a viewing key and a payment: anyone can write anything in its own trap. */
export function readRewardText(text: string): RewardWallet | undefined {
  const [, viewingKey, payment] = /^(uview(?:test)?1[a-z0-9]{50,1000}) ([0-9a-f]{64})$/.exec(text) ?? [];
  return viewingKey === undefined ? undefined : { viewingKey, payment };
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
