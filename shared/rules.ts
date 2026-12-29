// What the pages check for people, beyond the rules of the contract.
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

/** False in the last 15 minutes of a trap: a ZEC payment takes a few minutes, and one that arrives too late is lost. */
export const timeForZec = (deadline: number, now = Date.now()) => deadline * 1000 - now > 15 * MINUTE;

/** Prices on CoinGecko: $815 for a ZEC, $462 for a BNB. Test money is worth nothing: this only compares a reward with a bond. */
export const ZEC_PRICE = { inBnb: '1.77', on: '29 December 2026' };
/** From hundred-millionths of a ZEC to wei. */
export const zecToBnb = (zec: bigint) => zec * 177n * 10n ** 8n;
/** Then a mole gains by reporting itself, whatever value the team declared. */
export const rewardTooHigh = (zec: bigint, bond: bigint) => 2n * zecToBnb(zec) > bond;

/** What the team page proposes, in BNB and in ZEC. */
export const TEAM_START = { bond: '0.01', value: '0.005', zec: '0.0025' };

/** The stake of a report in wei, as the contract computes it. */
export const stakeOf = (partners: number, bond: bigint, value: bigint) => (10n * BigInt(partners) * (bond + value)) / 2n ** 21n + 1n;
