// The page of a team: write the secret, fill the reward with Noir Wallet, open the trap, follow it.
import { formatEther, getAddress, isAddress, parseEther, parseEventLogs, parseUnits, type Address } from 'viem';

import { testWalletOf } from '../../scripts/zcash/orchard.ts';
import { formatOpening, formatSupply, parseLeak, parseOpening, parsePrice, parseSupply } from '../../shared/leak.ts';
import { DEMO, moletrapAbi } from '../../shared/moletrap.ts';
import { MAX_NAME, writeReward } from '../../shared/reward.ts';
import { closingProblem, CONNECTING_NOIR, noirConnected, rewardTooHigh, roundNumbers, stakeOf, TEAM_START, ZEC_PRICE, zecToBnb } from '../../shared/rules.ts';
import { newWords, packPlan, unpackPlan, wordsToReward, type LaunchPlan } from '../../shared/secret.ts';
import { getPartners, getTrap, isOpen } from './chain.ts';
import { checkPayment } from './relay.ts';
import { showReward } from './reward.ts';
import { askedTrap, bnb, describe } from './trap.ts';
import './scene.ts';
import { $, copyButton, el, messageOf, show, step, txLink, zec, zecLink } from './ui.ts';
import { askWallet, type BnbWallet } from './wallets.ts';
import { byHand, wordList } from './witness.ts';
import { encryptPair, zama } from './zama.ts';

type Rules = { name: string; plan: bigint; partners: Address[]; bond: bigint; value: bigint; deadline: bigint };
type Reward = { words: string; viewingKey: string; address: string; payment?: string; amount?: bigint };
let wallet: BnbWallet | undefined;
let rules: Rules | undefined;
let reward: Reward | undefined;
let opened = false;

const field = (form: string, name: string) =>
  ($<HTMLFormElement>(form).elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement).value.trim();

/** "0.0002" or "0,0002". Undefined when it is not an amount above zero. */
function amountOf(text: string, decimals: number): string | undefined {
  const match = /^(\d{1,9})(?:[.,](\d+))?$/.exec(text);
  if (match === null || (match[2] ?? '').length > decimals || Number(text.replace(',', '.')) === 0) return undefined;
  return `${match[1]}.${match[2] ?? '0'}`;
}

const roundWarning = (plan: Partial<LaunchPlan>) => {
  const names = { price: 'the price', opening: 'the opening', supply: 'the tokens' };
  const round = roundNumbers(plan).map((part) => names[part]);
  if (round.length === 0) return '';
  return `Round ${round.length > 1 ? 'numbers' : 'number'}: ${round.join(', ')}. A partner can guess the exact one from its version, and leak it without being caught. Choose numbers like 0.042371, 1,037,512 or 14:37.`;
};

/** Test money has no price: this compares the two as if they were real. */
const rewardWarning = (amount: bigint, bond: bigint) =>
  rewardTooHigh(amount, bond)
    ? `With real money, ${zec(amount).replace(' test', '')} would be worth ${Number(formatEther(zecToBnb(amount)))} BNB (1 ZEC was ${ZEC_PRICE.inBnb} BNB on ${ZEC_PRICE.on}): more than half of the bond of ${formatEther(bond)} BNB. A partner could then leak, report itself, and gain. Lower the amount, or raise the bond.`
    : '';

/** Reads the form, or says in words what is wrong. */
function readRules(): Rules {
  const name = field('plan-form', 'name').replace(/\s+/g, ' ');
  if (name === '' || name.length > MAX_NAME || /\p{C}/u.test(name)) throw new Error(`Give the trap a name of ${MAX_NAME} letters at most.`);

  const plan = parseLeak({ price: field('plan-form', 'price'), opening: field('plan-form', 'opening'), supply: field('plan-form', 'supply') });
  if (Array.isArray(plan)) {
    const names = { price: 'the price (like 0.042371)', opening: 'the opening (like 2027-03-18 14:37)', supply: 'the tokens (like 1,037,512)' };
    throw new Error(`Please check ${plan.map((part) => names[part]).join(', ')}.`);
  }

  const accounts = field('plan-form', 'partners').split(/[\s,;]+/).filter((text) => text !== '');
  const wrong = accounts.find((text) => !isAddress(text));
  if (wrong !== undefined) throw new Error(`This is not a BNB Chain account: ${wrong.slice(0, 50)}`);
  const partners = accounts.map((text) => getAddress(text));
  if (partners.length < 2 || partners.length > 20) throw new Error('A trap needs from 2 to 20 partners.');
  if (new Set(partners).size < partners.length) throw new Error('The same account is written twice.');

  const [bond, value] = ['bond', 'value'].map((name) => amountOf(field('plan-form', name), 18)).map((text) => text && parseEther(text));
  if (!bond || !value) throw new Error('Please check the bond and the value of the reward (like 0.0002).');
  if (bond < 2n * value) throw new Error('The bond must be at least twice the value of the reward.');
  // The stake of a report, as the contract computes it. The free relay pays it for the witness.
  if (stakeOf(partners.length, bond, value) > DEMO.bond) {
    const most = (DEMO.bond * 2n ** 21n) / (10n * BigInt(partners.length));
    throw new Error(`Too high for our free relay: bond and reward together must stay under ${Math.floor(Number(formatEther(most)) * 100) / 100} test BNB.`);
  }

  const closing = parseOpening(field('plan-form', 'closing'));
  if (closing === undefined) throw new Error('Please check the closing date (like 2027-03-17 23:59).');
  const problem = closingProblem(closing, plan.opening);
  if (problem !== undefined) throw new Error(problem);
  return { name, plan: packPlan(plan), partners, bond, value, deadline: BigInt(closing * 60) };
}

// As soon as the team leaves a field, before it goes further.
function checkNumbers() {
  const [price, opening, supply] = [parsePrice(field('plan-form', 'price')), parseOpening(field('plan-form', 'opening')), parseSupply(field('plan-form', 'supply'))];
  $('round-warning').textContent = roundWarning({ price, opening, supply });
}
$('plan-form').addEventListener('change', checkNumbers);

const start = (form: string, name: string, value: string) => (($<HTMLFormElement>(form).elements.namedItem(name) as HTMLInputElement).value = value);
/** The price is round on purpose: the page then says why it is a bad one. The partners are two test accounts of ours. */
$('example').addEventListener('click', () => {
  const example = {
    name: 'Launch of MOLE',
    price: '0.042',
    supply: formatSupply(DEMO.plan.supply),
    opening: formatOpening(DEMO.plan.opening),
    partners: '0x5D5ACD446B77b1fDe886C65C903B5B4953Cb5eae\n0x9781a80Ea5A14134c27c4f2907A428E8F3540d4c',
  };
  for (const [name, value] of Object.entries(example)) start('plan-form', name, value);
  checkNumbers();
});
function checkAmount() {
  const amount = amountOf(field('fill-form', 'amount'), 8);
  $('fill-warning').textContent = amount === undefined ? '' : rewardWarning(parseUnits(amount, 8), rules!.bond);
}
$('fill-form').addEventListener('input', checkAmount);

$('plan-form').addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    rules = readRules();
  } catch (error) {
    $('plan-error').textContent = (error as Error).message;
    return;
  }
  $('plan-error').textContent = '';
  // Going back to the form keeps the same wallet: it may already hold money.
  if (reward === undefined) {
    const words = newWords();
    reward = { words, ...testWalletOf(words) };
    $('new-words').replaceChildren(wordList(words), copyButton('Copy the 24 words', words));
  }
  checkAmount();
  if (reward.payment === undefined) show('step-fill');
  else readyToOpen();
});

/** Nothing is paid, and no trap opens, before the team has its words. */
function wordsAreKept() {
  const kept = $<HTMLInputElement>('words-kept').checked;
  $('fill-error').textContent = kept ? '' : 'Save the 24 words first, then tick the box above.';
  return kept;
}

$('fill-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (wallet === undefined) {
    $('fill-error').textContent = 'Connect your BNB Chain wallet first, in step 1: without it, you could fill a reward and never open its trap.';
    return;
  }
  if (!wordsAreKept()) return;
  const amount = amountOf(field('fill-form', 'amount'), 8);
  if (amount === undefined) {
    $('fill-error').textContent = `Please check the amount (like ${TEAM_START.zec}).`;
    return;
  }
  lockFill(true);
  $('fill-progress').replaceChildren();
  $('paid-form').hidden = true;
  try {
    const transfer = { to: reward!.address, amount };
    const noir = await step(
      'fill-progress',
      CONNECTING_NOIR,
      async () => (await import('./zec.ts')).connectWallet(),
      (found) => [found ? noirConnected(found.accounts) : 'Noir Wallet is not in this browser: pay by hand, from a Zcash testnet wallet.'],
    );
    if (noir === undefined) {
      $('fill-progress').append(el('li', { className: 'todo' }, 'Send this, then give the number of the transaction below:', byHand(transfer)));
      $('paid-form').hidden = false;
      lockFill(false);
      return;
    }
    const payment = await step(
      'fill-progress',
      `Paying ${amount} test ZEC: confirm in Noir Wallet`,
      () => noir.pay(transfer),
      (id) => ['Paid: ', zecLink(id)],
    );
    // From here, a second payment would be money lost for this trap. If the search fails, the number can be checked again.
    ($<HTMLFormElement>('paid-form').elements.namedItem('payment') as HTMLInputElement).value = payment;
    await arrived(payment);
  } catch {
    // The failed step is already on screen.
    const paid = field('paid-form', 'payment') !== '';
    $('paid-form').hidden = !paid;
    lockFill(paid);
  }
});

$('paid-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const payment = field('paid-form', 'payment').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(payment)) {
    $('fill-error').textContent = 'The number of a Zcash transaction has 64 characters.';
    return;
  }
  $('fill-error').textContent = '';
  const button = $<HTMLFormElement>('paid-form').querySelector('button')!;
  button.disabled = true;
  await arrived(payment).catch(() => undefined);
  button.disabled = false;
});

const lockFill = (disabled: boolean) => {
  for (const id of ['fill', 'skip-fill']) $<HTMLButtonElement>(id).disabled = disabled;
};

/** Waits for the block, then checks that this payment really filled the wallet. */
async function arrived(payment: string) {
  const { viewingKey } = reward!;
  const start = Date.now();
  const waiting = 'Waiting for a Zcash block to take the payment, usually one or two minutes. Keep this page open.';
  const state = await step(
    'fill-progress',
    waiting,
    async (say) => {
      while (Date.now() < start + 15 * 60_000) {
        const { reward } = await checkPayment({ viewingKey, payment });
        if (reward !== null) return reward;
        say(`${waiting} ${Math.round((Date.now() - start) / 1000)} seconds so far.`);
        await new Promise((resolve) => setTimeout(resolve, 10_000));
      }
      throw new Error('This payment is not in a block yet. Check its number, then try again.');
    },
    ({ left, block }) => [`${zec(left)} in the reward wallet, block ${block.toLocaleString('en-US')}.`],
  );
  reward = { ...reward!, payment, amount: BigInt(state.left) };
  $('paid-form').hidden = true;
  lockFill(true);
  readyToOpen();
}

$('skip-fill').addEventListener('click', () => {
  if (wordsAreKept()) readyToOpen();
});

function readyToOpen() {
  const { name, plan, partners, bond, deadline } = rules!;
  $('open-summary').textContent =
    `${name}: ${partners.length} partners, a bond of ${bnb(bond)} each, open until ${formatOpening(Number(deadline) / 60)} UTC. ` +
    (reward!.amount ? `Reward: ${zec(reward!.amount)}.` : 'The reward wallet is empty.');
  $('open-warning').textContent = [roundWarning(unpackPlan(plan)), rewardWarning(reward!.amount ?? 0n, bond)].join(' ').trim();
  $('open-progress').replaceChildren();
  readyWallet();
  show('step-open');
}

/** Only the last step needs a wallet: until then, anyone can try the form. */
function readyWallet() {
  $<HTMLButtonElement>('open-trap').disabled = wallet === undefined || opened;
  $('open-needs').hidden = wallet !== undefined;
}

$('open-trap').addEventListener('click', async () => {
  const button = $<HTMLButtonElement>('open-trap');
  button.disabled = true;
  $('open-progress').replaceChildren();
  try {
    const { name, plan, partners, bond, value, deadline } = rules!;
    const { words, viewingKey, payment } = reward!;
    const input = await step('open-progress', 'Encrypting the secret and the 24 words in this page', () =>
      encryptPair(wallet!.address, plan, wordsToReward(words)),
    );
    const receipt = await step(
      'open-progress',
      'Opening the trap: confirm in your wallet',
      () =>
        wallet!.send({
          functionName: 'createTrap',
          args: [partners, bond, value, deadline, writeReward({ viewingKey, payment, name }), input.first, input.second, input.proof],
        }),
      ({ transactionHash }) => ['The trap is open: ', txLink(transactionHash)],
    );
    const [event] = parseEventLogs({ abi: moletrapAbi, eventName: 'TrapCreated', logs: receipt.logs });
    opened = true;
    const id = Number(event.args.trapId);
    history.replaceState(null, '', `/team?trap=${id}`);
    await follow(id);
  } catch {
    // The failed step is already on screen.
    button.disabled = opened;
  }
});

// Leaving now would lose the words of a wallet that holds money. Without a BNB Chain wallet, it was only a try.
addEventListener('beforeunload', (event) => {
  if (wallet !== undefined && reward !== undefined && !opened) event.preventDefault();
});

const STATUS = {
  missing: 'has not locked its bond yet',
  posted: 'has locked its bond',
  seized: 'was the mole: its bond is burned',
  refunded: 'got its bond back',
};

/** What a team looks at after opening its trap. */
async function follow(id: number) {
  const trap = await getTrap(id);
  const partners = await getPartners(trap);
  $('trap-card').replaceChildren(...describe(trap));
  void showReward($('reward'), id);
  const share = (text: string, page: string) => {
    const address = `${location.origin}/${page}?trap=${id}`;
    return el('p', {}, text, el('br'), el('a', { href: address }, address), ' ', copyButton('Copy', address, 'second small'));
  };
  // Once the trap is closed, a link is only useful to a partner whose bond is still locked.
  const open = isOpen(trap);
  const links = open
    ? [share('To your partners, to lock their bond and read their version:', 'partner'), share('To everybody, to report a leak:', 'report')]
    : partners.some(({ status }) => status === 'posted')
      ? [share('To your partners, to take their bond back:', 'partner')]
      : [];
  $('links-title').hidden = links.length === 0;
  $('links').replaceChildren(...links);
  $('partners').replaceChildren(
    ...partners.map(({ number, account, status }) => el('li', {}, `Partner ${number} ${status === 'missing' && !open ? 'never locked its bond' : STATUS[status]}. `, el('span', { className: 'number' }, account))),
  );
  $('make').hidden = true;
  $('follow').hidden = false;
  scrollTo({ top: 0 });
}
const followAgain = (id: number) =>
  follow(id).then(
    () => ($('follow-error').textContent = ''),
    (error: unknown) => {
      $('make').hidden = true;
      $('follow').hidden = false;
      $('follow-error').textContent = messageOf(error);
    },
  );
$('refresh').addEventListener('click', () => void followAgain(askedTrap()!));

const asked = askedTrap();
if (asked !== undefined) {
  void followAgain(asked);
} else {
  start('plan-form', 'closing', formatOpening(Math.floor(Date.now() / 60_000) + 7 * 24 * 60));
  start('plan-form', 'bond', TEAM_START.bond);
  start('plan-form', 'value', TEAM_START.value);
  start('fill-form', 'amount', TEAM_START.zec);
  askWallet((connected) => {
    wallet = connected;
    readyWallet();
    // Zama takes a second or two to load: start early. If it fails, the last step tries again.
    zama().catch(() => undefined);
  });
}
