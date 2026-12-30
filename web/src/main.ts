import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { formatEther, formatUnits } from 'viem';

import fullFlow from '../../evidence/full-flow.json' with { type: 'json' };
import zecLoop from '../../evidence/zec-three.json' with { type: 'json' };
import { formatOpening, formatPrice, formatSupply } from '../../shared/leak.ts';
import { DEMO, OPEN_TRAP, ZCASH } from '../../shared/moletrap.ts';
import { newWords, packPlan, unpackPlan, wordsToReward, type LaunchPlan } from '../../shared/secret.ts';
import { chain, contract } from './chain.ts';
import { openTrap, relayInfo } from './relay.ts';
import { forgetReports, keptReports } from './reports.ts';
import { showReward } from './reward.ts';
import { partnerAt } from './scene.ts';
import { onStage, setStage, stage } from './stage.ts';
import { $, day, el, link, step, txLink, zecLink } from './ui.ts';
import { clearReport, connectReports, takeZec } from './witness.ts';
import { encryptPair, readVersion, zama } from './zama.ts';

const PLAN: LaunchPlan = DEMO.plan;
const START = stage.title;

/** The trap of this visitor. The keys of its three partners never leave the browser. */
type Trap = {
  id: number;
  deadline: number;
  keys: ReturnType<typeof privateKeyToAccount>[];
  /** What each partner has read, or is reading. */
  versions: { plan?: LaunchPlan; reading?: Promise<LaunchPlan> }[];
};
let trap: Trap | undefined;
/** True once a right report has named the mole of this trap. */
let found = false;

const written = (plan: LaunchPlan) => ({
  price: formatPrice(plan.price),
  opening: formatOpening(plan.opening),
  supply: formatSupply(plan.supply),
});
const REAL = written(PLAN);
/** The price of a version, in the fur. The digits that give it away are pink. */
const priceOf = (plan: LaunchPlan) => ({ text: `$${formatPrice(plan.price)}`, real: `$${REAL.price}` });

// Step 1. The browser makes the partners and the 24 words, encrypts, and the relay sends.
$('set-trap').addEventListener('click', async () => {
  $('trap-progress').replaceChildren();
  setStage({
    step: 'setting',
    title: 'One secret, three versions.',
    written: [{ text: `$${REAL.price}` }, { text: `${REAL.opening.slice(-5)} UTC` }, { text: REAL.supply }],
  });
  try {
    const keys = Array.from({ length: DEMO.partners }, () => privateKeyToAccount(generatePrivateKey()));
    const info = await step('trap-progress', 'Loading Zama in your browser', async () => {
      const [info] = await Promise.all([relayInfo(), zama()]);
      return info;
    });
    takeZec(info);
    const input = await step('trap-progress', 'Encrypting the plan and the 24 words', () =>
      encryptPair(info.relay, packPlan(PLAN), wordsToReward(newWords())),
    );
    const deadline = Math.floor(Date.now() / 1000) + DEMO.secondsOpen;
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
    trap = { id: opened.trapId, deadline, keys, versions: keys.map(() => ({})) };
    chooseMole();
    void readAll(trap);
  } catch {
    setStage({ step: 'start', title: START, written: [] });
  }
});

/** Each partner reads its version with its own key. Once is enough, and a failure can be tried again. */
function versionOf(current: Trap, partner: number): Promise<LaunchPlan> {
  const version = current.versions[partner - 1];
  version.reading ??= (async () => {
    const key = current.keys[partner - 1];
    const [, , , handle] = await chain.readContract({
      ...contract,
      functionName: 'getPartner',
      args: [BigInt(current.id), BigInt(partner)],
    });
    version.plan = unpackPlan(await readVersion({ address: key.address, signer: key }, handle));
    return version.plan;
  })().catch((error: unknown) => {
    version.reading = undefined;
    throw error;
  });
  return version.reading;
}

/** Starts early, so that a version is there when the visitor points at its mole. A click tries again. */
async function readAll(current: Trap) {
  for (let partner = 1; partner <= DEMO.partners; partner++) {
    await versionOf(current, partner).catch(() => undefined);
    if (trap !== current) return;
    drawSeats();
    if (stage.step === 'choose' && stage.pointed === partner) point(partner, true);
  }
}

// Step 2. The chosen partner reads its version with its own key, then leaks it.
const chooseMole = () => setStage({ step: 'choose', title: 'Who talks?', written: [], partners: DEMO.partners, pointed: 0, talking: 0 });

function point(partner: number, again = false) {
  if (stage.step !== 'choose' || (stage.pointed === partner && !again)) return;
  const plan = trap?.versions[partner - 1]?.plan;
  setStage({ pointed: partner, written: plan ? [priceOf(plan)] : [] });
}

const seats = Array.from({ length: DEMO.partners }, (_, i) => {
  const partner = i + 1;
  const seat = el('button', { type: 'button' }, el('b', {}, `Partner ${partner}`), el('small'));
  seat.addEventListener('pointerenter', () => point(partner));
  seat.addEventListener('focus', () => point(partner));
  seat.addEventListener('blur', () => point(0));
  seat.addEventListener('click', () => leakFrom(partner));
  return seat;
});
$('holes').append(...seats);
function drawSeats() {
  document.body.classList.toggle('pointing', stage.step === 'choose' && stage.pointed > 0);
  seats.forEach((seat, i) => {
    const on = stage.step === 'choose' ? stage.pointed : stage.talking;
    seat.classList.toggle('on', on === i + 1);
    seat.disabled = stage.step !== 'choose';
    seat.querySelector('small')!.textContent = trap?.versions[i].plan ? 'version read' : 'bond locked';
  });
}
onStage(drawSeats);

// The moles answer too, not only their names.
const onSeat = (event: Event) => (event.target as Element).closest?.('button, a, input') != null;
addEventListener('pointermove', (event) => {
  if (event.pointerType !== 'touch' && !onSeat(event)) point(partnerAt(event.clientX, event.clientY));
});
addEventListener('click', (event) => {
  const partner = stage.step === 'choose' && !onSeat(event) ? partnerAt(event.clientX, event.clientY) : 0;
  if (partner > 0) void leakFrom(partner);
});

async function leakFrom(partner: number) {
  const current = trap!;
  $('mole-progress').replaceChildren();
  const plan = current.versions[partner - 1].plan;
  setStage({ step: 'reading', title: `Partner ${partner} talks.`, talking: partner, pointed: 0, written: plan ? [priceOf(plan)] : [] });
  try {
    const [version] = await step(
      'mole-progress',
      `Partner ${partner} reads its version, and leaks it`,
      // Its version is often there already: leave time to read who talks.
      () => Promise.all([versionOf(current, partner), new Promise((resolve) => setTimeout(resolve, 1_500))]),
    );
    const leak = written(version);
    const form = $<HTMLFormElement>('report-form');
    for (const field of ['price', 'opening', 'supply'] as const) {
      (form.elements.namedItem(field) as HTMLInputElement).value = leak[field];
    }
    clearReport();
    askWitness();
  } catch {
    chooseMole();
  }
}

// Step 3. The visitor becomes the witness.
function askWitness() {
  const plan = trap?.versions[stage.talking - 1]?.plan;
  setStage({ step: 'report', title: 'What did you see?', written: plan ? [priceOf(plan)] : [], words: false });
}
connectReports({
  trap: () => trap && { ...trap, bond: DEMO.bond, text: DEMO.rewardWallet, rewardGone: found },
  ask: askWitness,
  practice: true,
  answered: (leaker) => (found ||= leaker > 0),
  buttons: (leaker) => {
    const button = (text: string, action: () => void) => {
      const made = el('button', { type: 'button', className: 'second' }, text);
      made.addEventListener('click', action);
      return made;
    };
    // The answer to an older report, read again: there is no trap on screen.
    if (trap === undefined) return [button('Back', restart)];
    if (leaker === 0) return [button('Correct the report', askWitness), button('Play again', restart)];
    // The contract gives the reward only once: the visitor can check.
    return [button('Send it again', askWitness), button('Play again', restart)];
  },
});

function restart() {
  // Only this demo trap, whose reward wallet is empty: a report about another one keeps its mask.
  if (trap) forgetReports(trap.id);
  trap = undefined;
  found = false;
  clearReport();
  $('step-kept').hidden = keptReports().length === 0;
  $('trap-progress').replaceChildren();
  $('mole-progress').replaceChildren();
  setStage({ step: 'start', title: START, written: [], partners: 0, pointed: 0, talking: 0, found: 0, words: false });
}

// "Who can see what", one role at a time.
const table = $<HTMLTableElement>('who');
const roles = [...table.tHead!.rows[0].cells].slice(1).map((cell, i) => {
  const button = el('button', { type: 'button' }, cell.textContent!);
  button.addEventListener('click', () => showRole(i));
  return button;
});
function showRole(role: number) {
  roles.forEach((button, i) => button.setAttribute('aria-pressed', String(i === role)));
  for (const row of table.tBodies[0].rows) {
    [...row.cells].slice(1).forEach((cell, i) => cell.classList.toggle('shown', i === role));
    row.classList.toggle('no', row.cells[role + 1].textContent === 'no');
  }
}
table.classList.add('one-role');
$('roles').append(...roles);
$('roles').hidden = false;
showRole(2);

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
$('recorded-intro').textContent = `Made on ${day(fullFlow.date)} by a script, on BSC testnet.`;
$('recorded').append(
  ...recorded.map(([key, text]) => el('li', {}, txLink((fullFlow[key] as { hash: string }).hash, text))),
);

// The full loop in ZEC, from its evidence file too.
const loop: [string, string, HTMLAnchorElement][] = [
  [`${zecLoop.reward.zec} ZEC`, 'The team fills a Zcash wallet, and locks its 24 words in the trap.', zecLink(zecLoop.reward.zcashPayment, 'See the payment')],
  [`${zecLoop.postBonds.length} × ${zecLoop.bond}`, 'Each partner has a bond locked, and its own version.', txLink(zecLoop.postBonds[zecLoop.leaker - 1].hash, `See bond ${zecLoop.leaker}`)],
  [`${formatUnits(ZCASH.price, 8)} ZEC`, 'A witness reports this version, inside a private payment.', zecLink(zecLoop.zcashPayment, 'See the payment')],
  [`Partner ${zecLoop.leaker}`, 'The contract names the mole, and burns its bond.', txLink(zecLoop.settle.hash, 'See the verdict')],
  [`${zecLoop.rewardMoved.zec} ZEC`, 'The witness opens the wallet with the 24 words, and takes the money.', zecLink(zecLoop.rewardMoved.zcashPayment, 'See the payment')],
];
$('loop-steps').append(...loop.map(([big, text, proof]) => el('li', {}, el('b', {}, big), el('span', {}, text), proof)));
$('loop-about').append(
  `Trap ${zecLoop.trapId}, on ${day(zecLoop.date)}, on test networks. A script of ours played every role, and anyone can run it. The day before, trap 29 went the same way from this site with Noir Wallet, with one version to compare. The chains show that the money left, not how the wallet was opened. `,
  link('https://github.com/W0lfyo/moletrap/blob/main/docs/zcash.md#3-the-full-loop-in-one-trap', 'How to check it'),
);

showReward($('reward'), OPEN_TRAP);

// Zama takes a second or two to load: start early. If it fails, the first click tries again.
zama().catch(() => undefined);
