// How a plan is written for people, and how a leak typed by a witness is read back.
import type { LaunchPlan } from './secret.ts';

const PRICE_DECIMALS = 6;

export const formatPrice = (millionths: number) => (millionths / 10 ** PRICE_DECIMALS).toFixed(PRICE_DECIMALS);
export const formatOpening = (minutes: number) =>
  new Date(minutes * 60_000).toISOString().slice(0, 16).replace('T', ' ');
export const formatSupply = (tokens: number) => tokens.toLocaleString('en-US');

/** "0.042033", "0,042033" or "$ 0.042033". Undefined if it is not a price. */
export function parsePrice(text: string): number | undefined {
  const match = /^(\d{1,5})(?:[.,](\d{1,6}))?$/.exec(text.replace(/[\s$]/g, ''));
  if (match === null) return undefined;
  return Number(match[1]) * 10 ** PRICE_DECIMALS + Number((match[2] ?? '').padEnd(PRICE_DECIMALS, '0'));
}

/** "2027-01-20 14:33", in UTC. */
export function parseOpening(text: string): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T]+(\d{2}):(\d{2})(?:\s*UTC)?$/.exec(text.trim());
  if (match === null) return undefined;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const minutes = Date.UTC(year, month - 1, day, hour, minute) / 60_000;
  // Refuses dates that do not exist, such as 2027-02-31.
  return minutes >= 0 && formatOpening(minutes) === `${match.slice(1, 4).join('-')} ${match[4]}:${match[5]}`
    ? minutes
    : undefined;
}

/** "1000094", "1,000,094", "1.000.094" or "1 000 094". */
export function parseSupply(text: string): number | undefined {
  const compact = text.trim();
  if (!/^\d+$/.test(compact) && !/^\d{1,3}([.,\s])\d{3}(?:\1\d{3})*$/.test(compact)) return undefined;
  const tokens = Number(compact.replace(/\D/g, ''));
  return tokens < 1_000_000_000_000 ? tokens : undefined;
}

/** The leak as three numbers, or the names of the fields that cannot be read. */
export function parseLeak(text: Record<keyof LaunchPlan, string>): LaunchPlan | (keyof LaunchPlan)[] {
  const plan = { price: parsePrice(text.price), opening: parseOpening(text.opening), supply: parseSupply(text.supply) };
  const unreadable = (Object.keys(plan) as (keyof LaunchPlan)[]).filter((field) => plan[field] === undefined);
  return unreadable.length > 0 ? unreadable : (plan as LaunchPlan);
}
