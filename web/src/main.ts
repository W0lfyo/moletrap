import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { formatEther, formatUnits, toHex, type Hex } from 'viem';

import fullFlow from '../../evidence/full-flow.json' with { type: 'json' };
import { formatOpening, formatPrice, formatSupply, parseLeak } from '../../shared/leak.ts';
import { reportToMemo, type Report } from '../../shared/memo.ts';
import { DEMO, EXPLORER, MOLETRAP, ZCASH } from '../../shared/moletrap.ts';
import {
  newMask,
  newWords,
  packPlan,
  rewardToWords,
  unpackPlan,
  wordsToReward,
  type LaunchPlan,
} from '../../shared/secret.ts';
import { collectPayments, openTrap, relayInfo, sendReport, settleReport } from './relay.ts';
import { forgetReports, keepReport, keptReports, type KeptReport } from './reports.ts';
import { chain, contract, encryptPair, findReport, readReport, readVersion, zama } from './zama.ts';
import type { Wallet } from './zec.ts';

const PLAN: LaunchPlan = { price: 42_000, opening: Date.UTC(2027, 0, 20, 14) / 60_000, supply: 1_000_000 };

/** The trap of this visitor. The keys of its three partners never leave the browser. */
type Trap = { id: number; keys: ReturnType<typeof privateKeyToAccount>[] };
let trap: Trap | undefined;
let mole: number | undefined;
/** True once a right report has named the mole of this trap. */
let found = false;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const link = (href: string, text: string) => el('a', { href, target: '_blank', rel: 'noreferrer' }, text);
const txLink = (hash: string, text = 'transaction') => link(`${EXPLORER}/tx/${hash}`, text);

/** One line per real step. It turns green only when the step has succeeded. A long step can change its text with `say`. */
async function step<T>(list: string, text: string, action: (say: (text: string) => void) => Promise<T>, done?: (result: T) => (Node | string)[]) {
  const line = el('li', {}, text);
  $(list).append(line);
  try {
    const result = await action((now) => (line.textContent = now));
    line.className = 'done';
    line.replaceChildren(...(done?.(result) ?? [text]));
    return result;
  } catch (error) {
    line.className = 'failed';
    line.textContent = messageOf(error);
    throw error;
  }
}

function messageOf(error: unknown) {
  const text = error instanceof Error ? error.message.split('\n')[0] : '';
  return text.length > 0 && text.length < 160 ? text : 'A network service did not answer. Try again.';
}

function show(id: string) {
  $(id).hidden = false;
  $(id).scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** A number of a version, with the digits that differ from the real plan highlighted. */
function marked(text: string, reference: string) {
  return [...text].map((char, i) => (char === reference[i] ? char : el('mark', {}, char)));
}
const written = (plan: LaunchPlan) => ({
  price: formatPrice(plan.price),
  opening: formatOpening(plan.opening),
  supply: formatSupply(plan.supply),
});

$('plan').append(
  ...[
    ['Price', `$${written(PLAN).price}`],
    ['Opening', `${written(PLAN).opening} UTC`],
    ['Tokens for sale', written(PLAN).supply],
  ].flatMap(([name, value]) => [el('dt', {}, name), el('dd', {}, value)]),
);

// Step 1. The browser makes the partners and the 24 words, encrypts, and the relay sends.
$('set-trap').addEventListener('click', async () => {
  const button = $<HTMLButtonElement>('set-trap');
  button.disabled = true;
  $('trap-progress').replaceChildren();
  try {
    const keys = Array.from({ length: DEMO.partners }, () => privateKeyToAccount(generatePrivateKey()));
    const { relay, zcash } = await step('trap-progress', 'Loading Zama in your browser', async () => {
      const [info] = await Promise.all([relayInfo(), zama()]);
      return info;
    });
    $('zec-choice').hidden = !zcash;
    const input = await step('trap-progress', 'Encrypting the plan and the 24 words', () =>
      encryptPair(relay, packPlan(PLAN), wordsToReward(newWords())),
    );
    const opened = await step(
      'trap-progress',
      'Opening the trap and locking three bonds on BSC testnet',
      () =>
        openTrap({
          partners: keys.map((key) => key.address),
          secret: input.first,
          reward: input.second,
          proof: input.proof,
        }),
      ({ trapId, created, bonds }) => [
        `Trap ${trapId} is open: `,
        txLink(created, 'trap'),
        ...bonds.flatMap((hash, i) => [', ', txLink(hash, `bond ${i + 1}`)]),
        `. Each bond is ${formatEther(DEMO.bond)} test BNB.`,
      ],
    );
    trap = { id: opened.trapId, keys };
    drawHoles();
    show('step-mole');
  } catch {
    button.disabled = false;
  }
});

// Step 2. The chosen partner reads its version with its own key, then leaks it.
function drawHoles() {
  $('mole-progress').replaceChildren();
  $('holes').replaceChildren(
    ...Array.from({ length: DEMO.partners }, (_, i) => {
      const hole = el(
        'button',
        { type: 'button', className: 'hole' },
        el('span', { className: 'burrow' }, el('img', { src: '/mole.svg', alt: '' })),
        `Partner ${i + 1}`,
      );
      hole.addEventListener('click', () => leakFrom(i + 1));
      return hole;
    }),
  );
}
const holes = () => [...$('holes').children] as HTMLButtonElement[];

async function leakFrom(partner: number) {
  const current = trap!;
  holes().forEach((hole) => (hole.disabled = true));
  $('mole-progress').replaceChildren();
  try {
    const version = await step(
      'mole-progress',
      `Partner ${partner} decrypts its version`,
      async () => {
        const [, , , handle] = await chain.readContract({
          ...contract,
          functionName: 'getPartner',
          args: [BigInt(current.id), BigInt(partner)],
        });
        return unpackPlan(await readVersion(current.keys[partner - 1], handle));
      },
      () => [`Partner ${partner} has read its version, and leaks it.`],
    );
    mole = partner;
    const [leak, real] = [written(version), written(PLAN)];
    $('post').replaceChildren(
      'Got the launch plan 👀 $',
      ...marked(leak.price, real.price),
      ', opens ',
      ...marked(leak.opening, real.opening),
      ' UTC, ',
      ...marked(leak.supply, real.supply),
      ' tokens for sale.',
    );
    const form = $<HTMLFormElement>('report-form');
    for (const field of ['price', 'opening', 'supply'] as const) {
      (form.elements.namedItem(field) as HTMLInputElement).value = leak[field];
    }
    freeze(false);
    $('report-progress').replaceChildren();
    show('step-report');
  } catch {
    holes().forEach((hole) => (hole.disabled = false));
  }
}

// Step 3. The witness encrypts the leak with a new mask. The relay sends it without being able to read it.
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
    $('form-error').textContent = `Please check ${leak.map((field) => names[field]).join(' and ')}. All three are needed.`;
    return;
  }
  $('form-error').textContent = '';
  const inZec = event.submitter?.id === 'pay-report';
  const mine = ++attempt;
  freeze(true);
  $('step-result').hidden = true;
  $('report-progress').replaceChildren();
  try {
    await report(trap!, leak, inZec);
  } catch {
    // The failed step is already on screen.
  }
  if (mine === attempt) freeze(false);
});
/** Goes up with each report: a new one ends the wait for the payment of the last one. */
let attempt = 0;
const freeze = (disabled: boolean) => {
  for (const id of ['send-report', 'pay-report']) $<HTMLButtonElement>(id).disabled = disabled;
};

async function report(current: Trap, leak: LaunchPlan, inZec: boolean) {
  const mask = newMask();
  const { relay } = await relayInfo();
  const wallet = inZec
    ? await step(
        'report-progress',
        'Connecting Noir Wallet: answer in its window',
        async () => (await import('./zec.ts')).connectWallet(),
        (found) => [found ? 'Noir Wallet is connected, on the test network.' : 'Noir Wallet is not in this browser: you will pay by hand.'],
      )
    : undefined;
  const input = await step('report-progress', 'Encrypting your report', () => encryptPair(relay, packPlan(leak), mask));
  // Only this mask opens the answer. Kept before sending, so closing the page never loses the reward.
  keepReport({ trapId: current.id, mask: toHex(mask, { size: 32 }), maskHandle: input.second, paidInZec: inZec });
  const sealed = { trapId: current.id, leak: input.first, mask: input.second, proof: input.proof };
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
  const bondIs = showResult(result, rewardToWords(result.maskedAnswer ^ mask), 'pending');
  try {
    const { seizedFrom } = await step(
      'report-progress',
      'Writing the result on chain',
      () => settleReport({ reportId, leaker: result.leaker, proof: result.proof }),
      ({ hash }) => ['The result is on chain: ', txLink(hash)],
    );
    bondIs(seizedFrom === null ? 'before' : 'now');
  } catch {
    bondIs('failed');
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
      (id) => ['Paid, with your report inside: ', link(`https://testnet.zecblock.com/tx/${id}`, 'Zcash transaction')],
    );
  } else {
    $('report-progress').append(paymentByHand(transfer));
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

function paymentByHand(transfer: Record<'to' | 'amount' | 'memo', string>) {
  const names = { to: 'Address', amount: 'Amount in test ZEC', memo: 'Message' } as const;
  const lines = (['to', 'amount', 'memo'] as const).flatMap((part) => {
    const copy = el('button', { type: 'button', className: 'second small' }, 'Copy');
    copy.addEventListener('click', async () => {
      const copied = await navigator.clipboard.writeText(transfer[part]).then(() => true, () => false);
      copy.textContent = copied ? 'Copied' : 'Select the text';
    });
    return [el('dt', {}, names[part], ' ', copy), el('dd', { className: 'number' }, transfer[part])];
  });
  return el('li', {}, 'Send this from the private balance of a Zcash testnet wallet, with the whole message:', el('dl', { className: 'by-hand' }, ...lines));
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

// Back after closing the page: the masks kept in this browser open the answers written on chain.
async function reopen(kept: KeptReport): Promise<Parameters<typeof showResult> | undefined> {
  const reportId = await findReport(kept.maskHandle);
  if (reportId === undefined) return undefined;
  const result = await readReport(reportId);
  const settled =
    result.settled ||
    (await settleReport({ reportId, leaker: result.leaker, proof: result.proof }).then(() => true, () => false));
  return [result, rewardToWords(result.maskedAnswer ^ BigInt(kept.mask)), settled ? 'before' : 'failed'];
}

if (keptReports().length > 0) $('step-kept').hidden = false;
$('read-kept').addEventListener('click', async () => {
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
    showResult(...(answers.find(([, words]) => words !== undefined) ?? answers[answers.length - 1]));
  } catch {
    // The failed step is already on screen.
  }
  button.disabled = false;
});
$('forget-kept').addEventListener('click', () => {
  if (!confirm(LOSE_WORDS)) return;
  forgetReports();
  $('step-kept').hidden = true;
  $('step-result').hidden = true;
});

const LOSE_WORDS = 'Delete the mask of your report? If it won the 24 words, nobody can ever read them again.';

/** What happened to the bond of the mole. */
const BOND_NEWS = {
  pending: 'Its bond is burned as soon as the result is written on chain.',
  now: `Its bond of ${formatEther(DEMO.bond)} test BNB is burned: the team does not earn it. The versions of the others stay secret.`,
  before: 'Its bond is burned. The versions of the others stay secret.',
  failed: 'The result is not written on chain yet, so its bond is not burned yet. Anyone can still write it.',
};

function showResult(
  { leaker, maskedAnswer }: { leaker: number; maskedAnswer: bigint },
  words: string | undefined,
  news: keyof typeof BOND_NEWS,
) {
  const bond = el('p', {}, BOND_NEWS[news]);
  const again = el('button', { type: 'button', className: 'second' }, 'Start again with a new trap');
  again.addEventListener('click', () => {
    if (words === undefined || confirm(LOSE_WORDS)) restart();
  });
  const lines: Node[] = [];

  if (leaker === 0) {
    lines.push(
      el('p', { className: 'big' }, 'This version belongs to nobody.'),
      el('p', {}, 'No bond moves, no reward, and the stake of the report is lost.', found ? '' : ' The mole is still hidden.'),
    );
  } else {
    found = true;
    holes()[leaker - 1]?.classList.add('out');
    lines.push(el('p', { className: 'big' }, `Partner ${leaker} is the mole.`), bond);
    if (words === undefined) {
      lines.push(el('p', {}, 'You were right, but the reward only goes to the first witness. No words this time.'));
    } else {
      const copy = el('button', { type: 'button', className: 'second' }, 'Copy the 24 words');
      copy.addEventListener('click', async () => {
        const copied = await navigator.clipboard.writeText(words).then(() => true, () => false);
        copy.textContent = copied ? 'Copied' : 'Copy failed: select the words';
      });
      lines.push(
        el('p', {}, el('b', {}, 'Your reward: the 24 words of a Zcash wallet.'), ' (Empty in this demo.)'),
        el('ol', { className: 'words' }, ...words.split(' ').map((word) => el('li', {}, word))),
        copy,
        el('p', {}, 'Only this browser can read them. This is all the public sees:'),
        el('p', { className: 'number' }, toHex(maskedAnswer, { size: 32 })),
      );
      if (trap) lines.push(el('p', { className: 'hint' }, 'Send the same report again: the contract gives the reward only once.'));
    }
  }
  if (mole !== undefined && leaker !== 0 && leaker !== mole) lines.push(el('p', { className: 'error' }, 'Unexpected result.'));
  $('step-result').replaceChildren(...lines, el('div', { className: 'actions' }, again));
  show('step-result');
  return (now: keyof typeof BOND_NEWS) => (bond.textContent = BOND_NEWS[now]);
}

function restart() {
  attempt++;
  trap = undefined;
  mole = undefined;
  found = false;
  forgetReports();
  for (const id of ['step-kept', 'step-mole', 'step-report', 'step-result']) $(id).hidden = true;
  $('trap-progress').replaceChildren();
  $<HTMLButtonElement>('set-trap').disabled = false;
  show('step-trap');
}

// The recorded run comes from the evidence file of the repository.
const recorded: [keyof typeof fullFlow, string][] = [
  ['createTrap', 'The team opens a trap'],
  ['postBond1', 'Bond of partner 1'],
  ['postBond2', 'Bond of partner 2'],
  ['postBond3', 'Bond of partner 3'],
  ['wrongReport', 'A witness reports a wrong version'],
  ['rightReport', 'Another reports the version of partner 2'],
  ['settleWrongReport', 'Wrong report: nobody'],
  ['settleRightReport', 'Right report: the bond of partner 2 is burned'],
  ['refundPartner1', 'After the deadline, partner 1 is refunded'],
  ['refundPartner3', 'Partner 3 is refunded'],
];
$('recorded-intro').textContent = `Made on ${fullFlow.date.slice(0, 10)} by a script, on BSC testnet.`;
$('recorded').append(
  ...recorded.map(([key, text]) => el('li', {}, txLink((fullFlow[key] as { hash: string }).hash, text))),
);
$('footer').append('Contract: ', link(`${EXPLORER}/address/${MOLETRAP}`, MOLETRAP));

// Zama takes a second or two to load: start early. If it fails, the first click tries again.
zama().catch(() => undefined);
