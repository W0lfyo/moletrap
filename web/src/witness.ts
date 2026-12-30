// A report, from the three numbers to the 24 words. Used by the demo and by the page for witnesses.
import { formatUnits, toHex, type Hex } from 'viem';

import { parseLeak } from '../../shared/leak.ts';
import { reportToMemo, type Report } from '../../shared/memo.ts';
import { ZCASH } from '../../shared/moletrap.ts';
import { adviceFor } from '../../shared/reward.ts';
import { CONNECTING_NOIR, noirConnected, timeForZec } from '../../shared/rules.ts';
import { newMask, packPlan, rewardToWords, type LaunchPlan } from '../../shared/secret.ts';
import { findReport, findResult, getTrap, isOpen, type Trap } from './chain.ts';
import { collectPayments, payInPractice, relayInfo, sendReport, settleReport, type RelayInfo } from './relay.ts';
import { forgetReports, keepReport, keptReports, whatToShow, type KeptReport } from './reports.ts';
import { bnb } from './trap.ts';
import { setStage, stage } from './stage.ts';
import { $, copyButton, el, messageOf, step, txLink, zecLink } from './ui.ts';
import { encryptPair, readReport } from './zama.ts';
import type { Wallet } from './zec.ts';

/** Once the reward is gone, the page no longer offers to pay for a report. */
type Target = Pick<Trap, 'id' | 'bond' | 'deadline' | 'text'> & { rewardGone: boolean };
export type WitnessPage = {
  /** The trap that the next report is about, once there is one that takes reports. */
  trap: () => Target | undefined;
  /** Reads this trap again before a report, and after a right one, which found the partner `leaker`. */
  refresh?: (trapId: number, leaker?: number) => Promise<void>;
  /** Shows the form, at first or again after a failure. */
  ask: () => void;
  /** Called with each answer of the contract: `leaker` is 0 when the report names nobody. */
  answered?: (leaker: number) => void;
  /** The buttons under a result. `keysLeft` is true when a report kept here can still open 24 words. */
  buttons: (leaker: number, keysLeft: boolean) => Node[];
  /** True in the demo: our practice wallet can pay for the visitor. */
  practice?: boolean;
};

/** How a report leaves: through the relay, or inside a ZEC payment, from the wallet of the witness or from ours. */
type Way = 'free' | 'own' | 'practice';
const WAYS: Record<string, Way> = { 'pay-report': 'own', 'pay-practice': 'practice' };

export const LOSE_WORDS = 'Delete the mask of your report? If it won the 24 words, nobody can ever read them again.';

/** What happened to the bond of the mole. */
const BOND_NEWS = {
  pending: () => ['Its bond will burn.', 'As soon as the result is written on chain.'],
  now: (bond: bigint) => ['Its bond is burned.', `${bnb(bond)}: the team does not earn it. The versions of the others stay secret.`],
  before: () => ['Its bond is burned.', 'The versions of the others stay secret.'],
  failed: () => ['Its bond is not burned yet.', 'The result is not written on chain. Anyone can still write it.'],
};
type News = keyof typeof BOND_NEWS;

/** Goes up with each report: a new one ends the wait for the payment of the last one. */
let attempt = 0;
export const freeze = (disabled: boolean) => {
  for (const id of ['send-report', 'pay-practice', 'pay-report']) $<HTMLButtonElement>(id).disabled = disabled;
};

/** Shows the buttons that pay in ZEC, while the relay takes payments and one still has time to arrive. */
export let offerZec = () => {};
let ways = { zcash: false, practice: false };
export function takeZec({ zcash, practice }: Pick<RelayInfo, 'zcash' | 'practice'>) {
  ways = { zcash, practice };
  offerZec();
}

/** Forgets what is on screen, and stops waiting for a payment. */
export function clearReport() {
  attempt++;
  freeze(false);
  offerZec();
  $('report-progress').replaceChildren();
  hideWords();
  $('step-result').replaceChildren();
}

export function connectReports(page: WitnessPage) {
  offerZec = () => {
    const trap = page.trap();
    const zcash = ways.zcash && trap !== undefined && !trap.rewardGone && timeForZec(trap.deadline);
    const practice = zcash && ways.practice && page.practice === true;
    for (const id of ['pay-report', 'zec-why']) $(id).hidden = !zcash;
    for (const id of ['pay-practice', 'practice-why']) $(id).hidden = !practice;
    $('pay-report').textContent = practice ? 'Pay with my Noir Wallet' : 'Report with a ZEC payment';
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
    const way = WAYS[event.submitter?.id ?? ''] ?? 'free';
    const inZec = way !== 'free';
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
      await report(page, trap, leak, way);
    } catch {
      // The failed step is already on screen.
      if (mine === attempt) page.ask();
    }
    if (mine === attempt) freeze(false);
  });

  if (keptReports().length > 0) $('step-kept').hidden = false;
  // The page of every visitor, whether it has paid or not.
  collectPayments().catch(() => undefined);
  $('read-kept').addEventListener('click', () => readKept(page));
  $('forget-kept').addEventListener('click', () => {
    if (!confirm(LOSE_WORDS)) return;
    forgetReports();
    $('step-kept').hidden = true;
  });
}

/** The witness encrypts the leak with a new mask. The relay sends it without being able to read it. */
async function report(page: WitnessPage, trap: Target, leak: LaunchPlan, way: Way) {
  setStage({ step: 'sending', title: 'Checking blind.', written: [] });
  const mask = newMask();
  const { relay } = await relayInfo();
  const wallet = way === 'own'
    ? await step(
        'report-progress',
        CONNECTING_NOIR,
        async () => (await import('./zec.ts')).connectWallet(),
        (found) => [found ? noirConnected(found.accounts) : 'Noir Wallet is not in this browser: you will pay by hand.'],
      )
    : undefined;
  const input = await step('report-progress', 'Encrypting your report', () => encryptPair(relay, packPlan(leak), mask));
  // Only this mask opens the answer. Kept before sending, so closing the page never loses the reward.
  keepReport({ trapId: trap.id, mask: toHex(mask, { size: 32 }), maskHandle: input.second, paidInZec: way !== 'free' });
  const sealed = { trapId: trap.id, leak: input.first, mask: input.second, proof: input.proof };
  const reportId = way !== 'free'
    ? await payReport(sealed, way, wallet)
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
  page.answered?.(result.leaker);
  const shown = resultOf({ ...result, text: trap.text }, words, 'pending', trap.bond);
  showResults(page, [shown]);
  if (result.leaker !== 0) await page.refresh?.(trap.id, result.leaker).catch(() => undefined);
  offerZec();
  try {
    const { burned } = await step(
      'report-progress',
      'Writing the result on chain',
      // For a paid report, the relay does it without being asked: this page does not tell which one is ours.
      () => (way === 'free' ? settleReport({ reportId, leaker: result.leaker, proof: result.proof }).then(({ hash, seizedFrom }) => ({ hash, burned: seizedFrom !== null })) : settled(reportId)),
      ({ hash }) => ['The result is on chain: ', txLink(hash)],
    );
    shown.bondIs(burned ? 'now' : 'before');
  } catch {
    shown.bondIs('failed');
  }
}

/** The other way: the encrypted report travels in the private message of a Zcash payment. The relay finds it there. */
async function payReport(sealed: Report, way: Way, wallet: Wallet | undefined): Promise<number> {
  const transfer = { to: ZCASH.address, amount: formatUnits(ZCASH.price, 8), memo: reportToMemo(sealed) };
  if (way === 'practice') {
    await step(
      'report-progress',
      `Our practice wallet pays ${transfer.amount} test ZEC with your report inside, in less than a minute`,
      () => payInPractice(sealed),
      ({ payment }) => ['Paid by our practice wallet, with your report inside: ', zecLink(payment)],
    );
  } else if (wallet) {
    await step(
      'report-progress',
      `Paying ${transfer.amount} test ZEC with your report inside: confirm in Noir Wallet`,
      () => wallet.pay(transfer),
      (id) => ['Paid, with your report inside: ', zecLink(id)],
    );
  } else {
    $('report-progress').append(
      el('li', { className: 'todo' }, 'Send this from the private balance of a Zcash testnet wallet, with the whole message:', byHand(transfer)),
    );
  }
  // The wait is long: the witness can change its mind and report without paying.
  setStage({ step: 'waiting', title: wallet || way === 'practice' ? 'On its way.' : 'Your turn to pay.', written: [] });
  freeze(false);
  const closeIt = way === 'own' ? `${CLOSE_IT}: the relay can then only guess which report is yours.` : `${CLOSE_IT}.`;
  const reportId = await step(
    'report-progress',
    `${WAITING} ${closeIt}`,
    (say) => arrival(sealed.mask, (text) => say(`${text} ${closeIt}`), way === 'own' ? QUIET : 0),
    // Stays on screen with the result: it says how the report arrived.
    () => [el('span', { className: 'stays' }, 'The relay found a payment, and sent the report inside it to the contract.')],
  );
  setStage({ step: 'sending', title: 'Checking blind.' });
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

const WAITING = 'Waiting for a Zcash block to take the payment, usually one or two minutes.';
const CLOSE_IT = 'Once it is paid, you can also close this page, and read your answer later in this browser';
/** A payment rarely gets into a block sooner. A page closed before that has asked the relay for nothing more than the page of any visitor. */
const QUIET = 60_000;

/** Waits until the report is on BSC testnet. The browser looks there itself: the relay cannot pretend. It hears nothing from here at first, for `quiet`. */
async function arrival(maskHandle: Hex, say: (text: string) => void, quiet: number): Promise<number> {
  const start = Date.now();
  const mine = attempt;
  let problem = new Error('The payment has not arrived. If you paid, reload this page in a few minutes: it keeps your mask.');
  while (Date.now() < start + 15 * 60_000) {
    // Not awaited: the relay answers once the result is on chain too, and the report is there before.
    if (Date.now() >= start + quiet) collectPayments().catch((error: Error) => (problem = error));
    const reportId = await findReport(maskHandle).catch(() => undefined);
    if (mine !== attempt) throw new Error('Replaced by a newer report.');
    if (reportId !== undefined) return reportId;
    say(`${WAITING} ${Math.round((Date.now() - start) / 1000)} seconds so far.`);
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
  throw problem;
}

/** Waits until the relay has written the result of a paid report. */
async function settled(reportId: number) {
  for (const start = Date.now(); Date.now() < start + 2 * 60_000; ) {
    const result = await findResult(reportId).catch(() => undefined);
    if (result !== undefined) return result;
    collectPayments().catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
  throw new Error('The result is not on chain yet. The relay will write it at its next look.');
}

type Answer = Awaited<ReturnType<typeof readReport>> & { trapId: number; text: string; words: string | undefined; news: News };

/** Back after closing the page: the masks kept in this browser open the answers written on chain. */
async function readKept(page: WitnessPage) {
  const button = $<HTMLButtonElement>('read-kept');
  button.disabled = true;
  $('kept-progress').replaceChildren();
  try {
    const { results, late, lateFirst } = await step('kept-progress', 'Reading the answer on chain', async () => {
      const kept = keptReports();
      const found = whatToShow(kept, await Promise.all(kept.map(reopen)));
      if (found.results.length === 0) {
        throw new Error(
          found.late.length > 0
            ? 'Your report is not on chain yet. The relay is looking for it: try again in a minute.'
            : 'Your report never reached the chain. You can delete it and start again.',
        );
      }
      return { ...found, late: await Promise.all(found.late.map(sayLate)) };
    });
    showResults(page, results.map((answer) => resultOf(answer, answer.words, answer.news)), late, lateFirst);
  } catch {
    // The failed step is already on screen.
  }
  button.disabled = false;
}

/** A payment that the relay has not found. The witness may also have changed its mind before paying: this browser cannot know. */
async function sayLate(trapId: number) {
  const closed = await getTrap(trapId).then((trap) => !isOpen(trap), () => false);
  const more = closed
    ? 'This trap is closed: a payment that arrives now is lost.'
    : 'If you paid, the relay is looking for your payment: come back in a few minutes.';
  return el('div', { className: 'result' }, el('p', {}, ...said(`Trap ${trapId}: your report in ZEC is not on chain.`, more)));
}

async function reopen(kept: KeptReport): Promise<Answer | undefined> {
  const reportId = await findReport(kept.maskHandle);
  if (reportId === undefined) return undefined;
  // The page for witnesses can hold the report of a demo, and the demo the report of a real trap.
  const [result, { text }] = await Promise.all([readReport(reportId), getTrap(kept.trapId).catch(() => ({ text: '' }))]);
  const words = rewardToWords(result.maskedAnswer ^ BigInt(kept.mask));
  const answer = { ...result, trapId: kept.trapId, text, words };
  if (result.settled) return { ...answer, news: 'before' };
  // The relay writes the result of a paid report by itself. Asking for it would tell which one is ours.
  if (kept.paidInZec) return { ...answer, news: 'pending' };
  const written = await settleReport({ reportId, leaker: result.leaker, proof: result.proof }).then(() => true, () => false);
  return { ...answer, news: written ? 'before' : 'failed' };
}

const said = (title: string, more: string) => [el('b', {}, title), more];

function resultOf(
  { leaker, maskedAnswer, trapId, text }: { leaker: number; maskedAnswer: bigint; trapId?: number; text: string },
  words: string | undefined,
  news: News,
  amount = 0n,
) {
  const lines: Node[] = trapId === undefined ? [] : [el('p', { className: 'hint' }, `Trap ${trapId}${leaker === 0 ? '' : `, partner ${leaker}`}`)];
  const bond = el('p');
  const bondIs = (now: News) => {
    const [title, more] = BOND_NEWS[now](amount);
    bond.replaceChildren(...said(title, more));
  };
  bondIs(news);
  if (leaker === 0) {
    lines.push(el('p', {}, ...said('This version belongs to nobody.', 'No bond moves, no reward, and the stake of the report is lost. One wrong digit is enough: a real mole can use that too.')));
  } else {
    const reward =
      words === undefined
        ? said('No words this time.', 'You were right, but the reward only goes to the first witness.')
        : said('You get 24 words.', `They open a Zcash wallet. ${adviceFor(text)}`);
    lines.push(bond, el('p', {}, ...reward));
  }
  return { trapId, leaker, words, maskedAnswer, text, lines, bondIs };
}
type Result = ReturnType<typeof resultOf>;

export const wordList = (words: string) =>
  el('ol', { className: 'words' }, ...words.split(' ').map((word) => el('li', {}, el('span', {}, word))));

/** The first result gives its title to the page, unless the witness comes back for a payment that is still missing. */
function showResults(page: WitnessPage, results: Result[], late: Node[] = [], lateFirst = false) {
  const [{ leaker }] = results;
  const title = lateFirst ? 'Not here yet.' : leaker === 0 ? 'Nobody moves.' : `Partner ${leaker} did it.`;
  const summary = el(
    'div',
    { className: 'summary' },
    ...(lateFirst ? late : []),
    ...results.map(({ lines }) => el('div', { className: 'result' }, ...lines)),
    ...(lateFirst ? [] : late),
    el(
      'div',
      { className: 'actions' },
      ...results.flatMap((result) => (result.words === undefined ? [] : [wordsButton(result, results.length > 1, title)])),
      ...page.buttons(leaker, late.length > 0 || results.some(({ words }) => words !== undefined)),
    ),
  );
  hideWords();
  $('step-result').replaceChildren(summary);
  const named = lateFirst ? 0 : leaker;
  setStage({ step: named === 0 ? 'nobody' : 'found', title, written: [], found: named, words: false });
}

function hideWords() {
  $('words').hidden = true;
  $('words').replaceChildren();
  if (stage.words) setStage({ words: false });
}

/** The words stay hidden until the witness asks for them: somebody else may be looking at the screen. */
function wordsButton({ trapId, words, maskedAnswer, text }: Result, several: boolean, title: string) {
  const button = el('button', { type: 'button' }, several ? `See the words of trap ${trapId}` : 'See the 24 words');
  button.addEventListener('click', () => {
    const summary = $('step-result').firstElementChild as HTMLElement;
    const hide = el('button', { type: 'button', className: 'second' }, 'Hide them');
    const copy = copyButton('Copy the 24 words', words!, '');
    const secret = el(
      'div',
      { className: 'summary' },
      el('p', {}, adviceFor(text)),
      el('p', { className: 'hint' }, 'Only you and the team know these words. This is all the public sees: ', el('span', { className: 'number' }, toHex(maskedAnswer, { size: 32 }))),
      el('div', { className: 'actions' }, copy, hide),
    );
    hide.addEventListener('click', () => {
      secret.remove();
      summary.hidden = false;
      hideWords();
      setStage({ title });
      button.focus({ preventScroll: true });
    });
    summary.hidden = true;
    summary.after(secret);
    $('words').replaceChildren(...wordList(words!).children);
    $('words').hidden = false;
    setStage({ title: '24 words.', words: true });
    copy.focus({ preventScroll: true });
  });
  return button;
}
