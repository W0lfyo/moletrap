// Calls to the relay. It receives encrypted values only.
import type { Address, Hex } from 'viem';

import type { RewardState } from '../../shared/reward.ts';

async function call<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    body: body && JSON.stringify(body),
    referrerPolicy: 'no-referrer',
  }).catch(() => undefined);
  if (response === undefined) throw new Error('The relay does not answer. Check your connection and try again.');
  const answer = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(answer.error ?? 'The relay does not answer. Try again.');
  return answer;
}

export type RelayInfo = { relay: Address; contract: Address; zcash: boolean; practice: boolean };
let known: Promise<RelayInfo> | undefined;
/** Asked once for each page. Asked again at the time of a report, it would tell the relay who is about to pay. */
export const relayInfo = () =>
  (known ??= call<RelayInfo>('/api/relay').catch((error: unknown) => {
    known = undefined;
    throw error;
  }));

export const openTrap = (body: { partners: Address[]; secret: Hex; reward: Hex; proof: Hex }) =>
  call<{ trapId: number; created: Hex; bonds: Hex[] }>('/api/trap', body);

export const sendReport = (body: { trapId: number; leak: Hex; mask: Hex; proof: Hex }) =>
  call<{ reportId: number; hash: Hex }>('/api/report', body);

/** In the demo, the server pays in test ZEC for a visitor without a Zcash wallet. Gives the Zcash transaction. */
export const payInPractice = (body: { trapId: number; leak: Hex; mask: Hex; proof: Hex }) =>
  call<{ payment: string }>('/api/practice', body);

/** The relay counts the requests of a visitor: this page asks every ten seconds at most. */
let nextLook = 0;
/**
 * Asks the relay to look for new Zcash payments, to send their reports and to write the results. It says nothing about any
 * payment. The page of every visitor asks once, so this question alone does not point at a witness.
 */
export async function collectPayments() {
  if (Date.now() < nextLook) return;
  nextLook = Date.now() + 10_000;
  await call('/api/zcash', {});
}

/** The money in the reward wallet of a trap. `null` when the trap names no payment. */
export const readReward = (trapId: number) => call<{ reward: RewardState | null }>(`/api/reward?trap=${trapId}`);

/** The same, for a wallet just filled whose trap does not exist yet. `null` until the payment is in a block. */
export const checkPayment = (body: { viewingKey: string; payment: string }) =>
  call<{ reward: RewardState | null }>('/api/funded', body);

export const settleReport = (body: { reportId: number; leaker: number; proof: Hex }) =>
  call<{ hash: Hex; seizedFrom: number | null }>('/api/settle', body);
