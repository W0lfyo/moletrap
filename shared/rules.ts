// What the pages check for people, beyond the rules of the contract.
import type { BOND_STATUS } from './moletrap.ts';
import type { LaunchPlan } from './secret.ts';

const MINUTE = 60_000;

/**
 * The numbers of a plan that a partner can guess. It gets each one a little higher, by 127 at most: a multiple of 100
 * stands out among these 128 numbers, and so does an opening on a quarter of an hour.
 */
export function roundNumbers(plan: Partial<LaunchPlan>): (keyof LaunchPlan)[] {
  const steps = { price: 100, opening: 15, supply: 100 };
  return (Object.keys(steps) as (keyof LaunchPlan)[]).filter((part) => plan[part] !== undefined && plan[part] % steps[part] === 0);
}

/** What is wrong with a closing date, in words. `closing` and `opening` are in minutes, `now` in milliseconds. */
export function closingProblem(closing: number, opening: number, now = Date.now()): string | undefined {
  if (closing * MINUTE < now + 10 * MINUTE) return 'The trap must close at least 10 minutes from now.';
  // The contract has no limit: a typing error would lock the bonds for centuries.
  if (closing * MINUTE > now + 365 * 24 * 60 * MINUTE) return 'The trap must close within one year: the bonds stay locked until then.';
  if (closing === opening) return 'The closing date is public: with the opening itself, everybody would read your secret. Choose another time, before it.';
  if (closing > opening) return 'The trap must close before the opening: after it, a partner who repeats the plan leaks nothing, but would lose its bond.';
  return undefined;
}

/**
 * What a report can still do in a trap, from the bonds of its partners. A burned bond means that a right report is settled:
 * the contract gave the 24 words to the first one, so nobody can win them again.
 */
export function leftToReport(bonds: readonly (typeof BOND_STATUS)[number][]): { canReport: boolean; rewardGone: boolean; text: string } {
  const found = bonds.flatMap((bond, i) => (bond === 'seized' ? [i + 1] : []));
  const left = bonds.filter((bond) => bond === 'posted').length;
  const state = { canReport: left > 0, rewardGone: found.length > 0 };
  if (found.length === 0) {
    const text = left > 0 ? `${left} of ${bonds.length} partners have a version.` : 'No partner has locked a bond yet, so nobody has a version to leak. Come back later.';
    return { ...state, text };
  }
  const news = `Already found: partner ${found.join(', ')}. The first right report got the reward.`;
  const rest = left === 1 ? '1 other partner still has a version' : `${left} other partners still have a version`;
  return { ...state, text: left > 0 ? `${news} ${rest}: a report can burn a bond, but wins no reward.` : `${news} There is nothing left to report here.` };
}

/** Noir Wallet can share several accounts at once, and warns that a site could then link them. */
export const CONNECTING_NOIR = 'Connecting Noir Wallet: in its window, choose one account only';
export const noirConnected = (accounts: number) =>
  accounts > 1
    ? `Noir Wallet shared ${accounts} accounts: this page needs only one, and could link them. To share one, refuse the payment, disconnect this site in Noir Wallet, then start again.`
    : 'Noir Wallet is connected, on the test network.';

/** False in the last 15 minutes of a trap: a ZEC payment takes a few minutes, and one that arrives too late is lost. */
export const timeForZec = (deadline: number, now = Date.now()) => deadline * 1000 - now > 15 * MINUTE;

/** Prices on CoinGecko: $955 for a ZEC, $460 for a BNB. Test money is worth nothing: this only compares a reward with a bond. */
export const ZEC_PRICE = { inBnb: '2.08', on: '30 December 2026' };
/** From hundred-millionths of a ZEC to wei. */
export const zecToBnb = (zec: bigint) => zec * 208n * 10n ** 8n;
/** Then a mole gains by reporting itself, whatever value the team declared. */
export const rewardTooHigh = (zec: bigint, bond: bigint) => 2n * zecToBnb(zec) > bond;

/** What the team page proposes, in BNB and in ZEC. The price moves while a trap is open: this reward is a third of the bond, not half. */
export const TEAM_START = { bond: '0.01', value: '0.005', zec: '0.0015' };

/** The stake of a report in wei, as the contract computes it. */
export const stakeOf = (partners: number, bond: bigint, value: bigint) => (10n * BigInt(partners) * (bond + value)) / 2n ** 21n + 1n;
