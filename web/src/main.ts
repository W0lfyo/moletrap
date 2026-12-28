import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { formatEther } from 'viem';

import fullFlow from '../../evidence/full-flow.json' with { type: 'json' };
import { formatOpening, formatPrice, formatSupply } from '../../shared/leak.ts';
import { DEMO, EXPLORER, FUNDED_BY_HAND, MOLETRAP } from '../../shared/moletrap.ts';
import { newWords, packPlan, unpackPlan, wordsToReward, type LaunchPlan } from '../../shared/secret.ts';
import { chain, contract } from './chain.ts';
import { openTrap, relayInfo } from './relay.ts';
import { forgetReports, keptReports } from './reports.ts';
import { showReward } from './reward.ts';
import { $, el, link, show, step, txLink } from './ui.ts';
import { clearReport, connectReports, LOSE_WORDS } from './witness.ts';
import { encryptPair, readVersion, zama } from './zama.ts';

const PLAN: LaunchPlan = { price: 42_000, opening: Date.UTC(2027, 0, 20, 14) / 60_000, supply: 1_000_000 };

/** The trap of this visitor. The keys of its three partners never leave the browser. */
type Trap = { id: number; keys: ReturnType<typeof privateKeyToAccount>[] };
let trap: Trap | undefined;
let mole: number | undefined;
/** True once a right report has named the mole of this trap. */
let found = false;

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
  const key = current.keys[partner - 1];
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
        return unpackPlan(await readVersion({ address: key.address, signer: key }, handle));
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
    clearReport();
    show('step-report');
  } catch {
    holes().forEach((hole) => (hole.disabled = false));
  }
}

// Step 3. The visitor becomes the witness.
connectReports({
  trap: () => ({ id: trap!.id, bond: DEMO.bond }),
  aboutReward: '(Empty in this demo.)',
  more: (leaker, words) => {
    if (leaker === 0) return found ? [] : [el('p', {}, 'The mole is still hidden.')];
    // Without a mole on screen, this is the answer to an older report.
    if (mole === undefined) return [];
    if (leaker !== mole) return [el('p', { className: 'error' }, 'Unexpected result.')];
    found = true;
    holes()[leaker - 1]?.classList.add('out');
    if (words === undefined) return [];
    return [el('p', { className: 'hint' }, 'Send the same report again: the contract gives the reward only once.')];
  },
  buttons: (words) => {
    const again = el('button', { type: 'button', className: 'second' }, 'Start again with a new trap');
    again.addEventListener('click', () => {
      if (trap === undefined || words === undefined || confirm(LOSE_WORDS)) restart();
    });
    return [again];
  },
});

function restart() {
  // Only this demo trap: a report about another one keeps its mask.
  if (trap) forgetReports(trap.id);
  trap = undefined;
  mole = undefined;
  found = false;
  clearReport();
  for (const id of ['step-mole', 'step-report']) $(id).hidden = true;
  $('step-kept').hidden = keptReports().length === 0;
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

showReward($('reward'), FUNDED_BY_HAND.trapId);

// Zama takes a second or two to load: start early. If it fails, the first click tries again.
zama().catch(() => undefined);
