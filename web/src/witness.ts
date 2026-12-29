// A report, from the three numbers to the 24 words. Used by the demo and by the page for witnesses.
import { formatUnits, toHex, type Hex } from 'viem';

import { parseLeak } from '../../shared/leak.ts';
import { reportToMemo, type Report } from '../../shared/memo.ts';
import { ZCASH } from '../../shared/moletrap.ts';
import { adviceFor } from '../../shared/reward.ts';
import { CONNECTING_NOIR, noirConnected, timeForZec } from '../../shared/rules.ts';
import { newMask, packPlan, rewardToWords, type LaunchPlan } from '../../shared/secret.ts';
import { findReport, getTrap, type Trap } from './chain.ts';
import { collectPayments, relayInfo, sendReport, settleReport } from './relay.ts';
import { forgetReports, keepReport, keptReports, type KeptReport } from './reports.ts';
import { bnb } from './trap.ts';
import { $, copyButton, el, messageOf, show, step, txLink, zecLink } from './ui.ts';
import { encryptPair, readReport } from './zama.ts';
import type { Wallet } from './zec.ts';

/** Once the reward is gone, the page no longer offers to pay for a report. */
type Target = Pick<Trap, 'id' | 'bond' | 'deadline' | 'text'> & { rewardGone: boolean };
export type WitnessPage = {
  /** The trap that the next report is about, once there is one that takes reports. */
  trap: () => Target | undefined;
  /** Reads this trap again before a report, and after a right one, which found the partner `leaker`. */
  refresh?: (trapId: number, leaker?: number) => Promise<void>;
  /** More lines under a result: `leaker` is 0 when the report names nobody. */
  more?: (leaker: number, words: string | undefined) => Node[];
  /** The buttons under a result. */
  buttons: (words: string | undefined) => Node[];
};

export const LOSE_WORDS = 'Delete the mask of your report? If it won the 24 words, nobody can ever read them again.';

/** What happened to the bond of the mole. */
const BOND_NEWS = {
  pending: () => 'Its bond is burned as soon as the result is written on chain.',
  now: (bond: bigint) => `Its bond of ${bnb(bond)} is burned: the team does not earn it. The versions of the others stay secret.`,
  before: () => 'Its bond is burned. The versions of the others stay secret.',
  failed: () => 'The result is not written on chain yet, so its bond is not burned yet. Anyone can still write it.',
};
type News = keyof typeof BOND_NEWS;

/** Goes up with each report: a new one ends the wait for the payment of the last one. */
let attempt = 0;
export const freeze = (disabled: boolean) => {
  for (const id of ['send-report', 'pay-report']) $<HTMLButtonElement>(id).disabled = disabled;
};

/** Shows the button that pays in ZEC, while the relay takes payments and one still has time to arrive. */
export let offerZec = () => {};
let relayTakesZec = false;
export function takeZec(zcash: boolean) {
  relayTakesZec = zcash;
  offerZec();
}

/** Forgets what is on screen, and stops waiting for a payment. */
export function clearReport() {
  attempt++;
  freeze(false);
  offerZec();
  $('report-progress').replaceChildren();
  $('step-result').hidden = true;
}

export function connectReports(page: WitnessPage) {
  offerZec = () => {
    const trap = page.trap();
    $('zec-choice').hidden = !relayTakesZec || trap === undefined || trap.rewardGone || !timeForZec(trap.deadline);
  };
  setInterval(() => offerZec(), 20_000);
  $('report-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = new FormData(event.target as HTMLFormElement);
    const leak = parseLeak({
      price: String(fields.get('price')),
      opening: String(fields.get('opening')),
      supply: String(fields.get('supply')),
    });
    if (Array.isArray(leak)) {
      const names = { price: 'the price (like 1.25)', opening: 'the opening (like 2026-05-31 09:30)', supply: 'the tokens (like 250,000)' };
      $('form-error').textContent = `Please check ${leak.map((field) => names[field]).join(', ')}. All three are needed.`;
      return;
    }
    $('form-error').textContent = '';
    const inZec = event.submitter?.id === 'pay-report';
    clearReport();
    freeze(true);
    // The mole may have been found since this page was opened.
    try {
      await page.refresh?.(page.trap()!.id);
    } catch (error) {
      $('form-error').textContent = messageOf(error);
      return;
    } finally {
      freeze(false);
      offerZec();
    }
    const trap = page.trap();
    if (trap === undefined) return;
    if (inZec && trap.rewardGone) {
      $('form-error').textContent = 'The reward has just gone to another witness. Do not pay: you can still report for free.';
      return;
    }
    if (inZec && !timeForZec(trap.deadline)) {
      $('form-error').textContent = 'This trap closes in less than 15 minutes. A ZEC payment could arrive too late, and be lost: report for free instead.';
      return;
    }
    const mine = attempt;
    freeze(true);
    try {
      await report(page, trap, leak, inZec);
    } catch {
      // The failed step is already on screen.
    }
    if (mine === attempt) freeze(false);
  });

  if (keptReports().length > 0) $('step-kept').hidden = false;
  $('read-kept').addEventListener('click', () => readKept(page));
  $('forget-kept').addEventListener('click', () => {
    if (!confirm(LOSE_WORDS)) return;
    forgetReports();
    $('step-kept').hidden = true;
    $('step-result').hidden = true;
  });
}

/** The witness encrypts the leak with a new mask. The relay sends it without being able to read it. */
async function report(page: WitnessPage, trap: Target, leak: LaunchPlan, inZec: boolean) {
  const mask = newMask();
  const { relay } = await relayInfo();
  const wallet = inZec
    ? await step(
        'report-progress',
        CONNECTING_NOIR,
        async () => (await import('./zec.ts')).connectWallet(),
        (found) => [found ? noirConnected(found.accounts) : 'Noir Wallet is not in this browser: you will pay by hand.'],
      )
    : undefined;
  const input = await step('report-progress', 'Encrypting your report', () => encryptPair(relay, packPlan(leak), mask));
  // Only this mask opens the answer. Kept before sending, so closing the page never loses the reward.
  keepReport({ trapId: trap.id, mask: toHex(mask, { size: 32 }), maskHandle: input.second, paidInZec: inZec });
  const sealed = { trapId: trap.id, leak: input.first, mask: input.second, proof: input.proof };
  const reportId = inZec
    ? await payReport(sealed, wallet)
    : await step(
        'report-progress',
        'The relay sends it and pays the gas',
        () => sendReport(sealed),
        ({ hash }) => ['Sent, still encrypted: ', txLink(hash)],
      ).then((sent) => sent.reportId);
  const result = await step('report-progress', 'The contract compares it with every version, encrypted', () =>
    readReport(reportId),
  );
  // The words first: they are already readable, even if the last step fails.
  const words = rewardToWords(result.maskedAnswer ^ mask);
  const shown = resultOf(page, { ...result, text: trap.text }, words, 'pending', trap.bond);
  showResults(page, [shown], words);
  if (result.leaker !== 0) await page.refresh?.(trap.id, result.leaker).catch(() => undefined);
  offerZec();
  try {
    const { seizedFrom } = await step(
      'report-progress',
      'Writing the result on chain',
      () => settleReport({ reportId, leaker: result.leaker, proof: result.proof }),
      ({ hash }) => ['The result is on chain: ', txLink(hash)],
    );
    shown.bondIs(seizedFrom === null ? 'before' : 'now');
  } catch {
    shown.bondIs('failed');
  }
}

/** The other way: the encrypted report travels in the private message of a Zcash payment. The relay finds it there. */
async function payReport(sealed: Report, wallet: Wallet | undefined): Promise<number> {
  const transfer = { to: ZCASH.address, amount: formatUnits(ZCASH.price, 8), memo: reportToMemo(sealed) };
  if (wallet) {
    await step(
      'report-progress',
      `Paying ${transfer.amount} test ZEC with your report inside: confirm in Noir Wallet`,
      () => wallet.pay(transfer),
      (id) => ['Paid, with your report inside: ', zecLink(id)],
    );
  } else {
    $('report-progress').append(
      el('li', {}, 'Send this from the private balance of a Zcash testnet wallet, with the whole message:', byHand(transfer)),
    );
  }
  // The wait is long: the witness can change its mind and report without paying.
  freeze(false);
  const reportId = await step(
    'report-progress',
    WAITING,
    (say) => arrival(sealed.mask, say),
    () => ['The relay found a payment, and sent the report inside it to the contract.'],
  );
  freeze(true);
  return reportId;
}

/** What to copy into a Zcash wallet that this page cannot reach. */
export function byHand(transfer: { to: string; amount: string; memo?: string }) {
  const names = { to: 'Address', amount: 'Amount in test ZEC', memo: 'Message' } as const;
  const lines = (['to', 'amount', 'memo'] as const).flatMap((part) => {
    const text = transfer[part];
    if (text === undefined) return [];
    return [el('dt', {}, names[part], ' ', copyButton('Copy', text, 'second small')), el('dd', { className: 'number' }, text)];
  });
  return el('dl', { className: 'by-hand' }, ...lines);
}

const WAITING = 'Waiting for a Zcash block to take the payment, usually one or two minutes. Keep this page open.';

/** Waits until the report is on BSC testnet. The browser looks there itself: the relay cannot pretend. */
async function arrival(maskHandle: Hex, say: (text: string) => void): Promise<number> {
  const start = Date.now();
  const mine = attempt;
  let problem = new Error('The payment has not arrived. If you paid, reload this page in a few minutes: it keeps your mask.');
  while (Date.now() < start + 15 * 60_000) {
    await collectPayments().catch((error: Error) => (problem = error));
    const reportId = await findReport(maskHandle).catch(() => undefined);
    if (mine !== attempt) throw new Error('Replaced by a newer report.');
    if (reportId !== undefined) return reportId;
    say(`${WAITING} ${Math.round((Date.now() - start) / 1000)} seconds so far.`);
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
  throw problem;
}

type Answer = Awaited<ReturnType<typeof readReport>> & { trapId: number; text: string; words: string | undefined; news: News };

/** Back after closing the page: the masks kept in this browser open the answers written on chain. */
async function readKept(page: WitnessPage) {
  const button = $<HTMLButtonElement>('read-kept');
  button.disabled = true;
  $('kept-progress').replaceChildren();
  try {
    const answers = await step('kept-progress', 'Reading the answer on chain', async () => {
      const paidInZec = keptReports().some((kept) => kept.paidInZec);
      if (paidInZec) await collectPayments().catch(() => undefined);
      const all = (await Promise.all(keptReports().map(reopen))).filter((answer) => answer !== undefined);
      if (all.length === 0) {
        throw new Error(
          paidInZec
            ? 'Your report is not on chain yet. If you paid less than an hour ago, try again in a minute.'
            : 'Your report never reached the chain. You can delete it and start again.',
        );
      }
      return all;
    });
    // Every reward that was won, or the last answer.
    const won = answers.filter(({ words }) => words !== undefined);
    const chosen = won.length > 0 ? won : answers.slice(-1);
    showResults(page, chosen.map((answer) => resultOf(page, answer, answer.words, answer.news)), chosen[0].words);
  } catch {
    // The failed step is already on screen.
  }
  button.disabled = false;
}

async function reopen(kept: KeptReport): Promise<Answer | undefined> {
  const reportId = await findReport(kept.maskHandle);
  if (reportId === undefined) return undefined;
  // The page for witnesses can hold the report of a demo, and the demo the report of a real trap.
  const [result, { text }] = await Promise.all([readReport(reportId), getTrap(kept.trapId).catch(() => ({ text: '' }))]);
  const settled =
    result.settled ||
    (await settleReport({ reportId, leaker: result.leaker, proof: result.proof }).then(() => true, () => false));
  const words = rewardToWords(result.maskedAnswer ^ BigInt(kept.mask));
  return { ...result, trapId: kept.trapId, text, words, news: settled ? 'before' : 'failed' };
}

function resultOf(
  page: WitnessPage,
  { leaker, maskedAnswer, trapId, text }: { leaker: number; maskedAnswer: bigint; trapId?: number; text: string },
  words: string | undefined,
  news: News,
  amount = 0n,
) {
  const bond = el('p', {}, BOND_NEWS[news](amount));
  const lines: Node[] = trapId === undefined ? [] : [el('p', { className: 'hint' }, `Trap ${trapId}`)];
  if (leaker === 0) {
    lines.push(
      el('p', { className: 'big' }, 'This version belongs to nobody.'),
      el('p', {}, 'No bond moves, no reward, and the stake of the report is lost.'),
    );
  } else {
    lines.push(el('p', { className: 'big' }, `Partner ${leaker} is the mole.`), bond);
    if (words === undefined) {
      lines.push(el('p', {}, 'You were right, but the reward only goes to the first witness. No words this time.'));
    } else {
      lines.push(
        el('p', {}, el('b', {}, 'Your reward: the 24 words of a Zcash wallet.'), ` ${adviceFor(text)}`),
        wordList(words),
        copyButton('Copy the 24 words', words),
        el('p', {}, 'Only this browser can read them. This is all the public sees:'),
        el('p', { className: 'number' }, toHex(maskedAnswer, { size: 32 })),
      );
    }
  }
  lines.push(...(page.more?.(leaker, words) ?? []));
  return { lines, bondIs: (now: News) => (bond.textContent = BOND_NEWS[now](amount)) };
}

export const wordList = (words: string) =>
  el('ol', { className: 'words' }, ...words.split(' ').map((word) => el('li', {}, word)));

function showResults(page: WitnessPage, results: { lines: Node[] }[], words: string | undefined) {
  $('step-result').replaceChildren(
    ...results.flatMap(({ lines }) => lines),
    el('div', { className: 'actions' }, ...page.buttons(words)),
  );
  show('step-result');
}
