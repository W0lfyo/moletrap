// The page of a partner: lock the bond with its own wallet, read its version, take the bond back.
import { formatOpening, formatPrice, formatSupply } from '../../shared/leak.ts';
import { unpackPlan } from '../../shared/secret.ts';
import { chain, contract, getPartners, getTrap, isOpen, type Partner, type Trap } from './chain.ts';
import { bnb, closing, findTrap, lines } from './trap.ts';
import './scene.ts';
import { $, el, step, txLink } from './ui.ts';
import { askWallet, type BnbWallet } from './wallets.ts';
import { readVersion } from './zama.ts';

let trap: Trap | undefined;
let wallet: BnbWallet | undefined;

findTrap(async (found) => {
  trap = found;
  $('act-progress').replaceChildren();
  $('version').replaceChildren();
  $('step-wallet').hidden = false;
  $('ahead-wallet').hidden = true;
  if (wallet === undefined) askWallet((connected) => ((wallet = connected), void draw()));
  else await draw();
});

/** Shows what this account can do in this trap now. */
async function draw() {
  $('step-act').hidden = true;
  $('ahead').hidden = true;
  trap = await getTrap(trap!.id);
  const [partners, owed] = await Promise.all([
    getPartners(trap),
    chain.readContract({ ...contract, functionName: 'credits', args: [wallet!.address] }),
  ]);
  const mine = partners.filter(({ account }) => account === wallet!.address);
  $('place').textContent =
    mine.length === 0
      ? `This account is not a partner of trap ${trap.id}. Choose the account that you gave to the team, then reload this page.`
      : `You are partner ${mine.map(({ number }) => number).join(' and ')} of trap ${trap.id}.`;
  if (mine.length === 0 && owed === 0n) return;
  $('act').replaceChildren(...mine.flatMap((partner) => actionsOf(trap!, partner)), ...(owed > 0n ? [takeBack(owed)] : []));
  $('step-act').hidden = false;
}

const SAID = {
  missing: 'You have not locked your bond yet.',
  posted: 'Your bond is locked, and your version is ready.',
  seized: 'Your version was reported. Your bond is burned.',
  refunded: 'Your bond was given back.',
};

function actionsOf(trap: Trap, partner: Partner): Node[] {
  const nodes: Node[] = [el('p', {}, SAID[partner.status])];
  if (partner.status === 'missing') {
    if (!isOpen(trap)) return [el('p', {}, 'This trap closed before you locked a bond. Nothing to do.')];
    nodes.push(
      action(`Lock my bond: ${bnb(trap.bond)}`, async () => {
        await step(
          'act-progress',
          'Locking your bond: confirm in your wallet',
          () => wallet!.send({ functionName: 'postBond', args: [BigInt(trap.id), BigInt(partner.number)], value: trap.bond }),
          ({ transactionHash }) => ['Your bond is locked, and the contract drew your version: ', txLink(transactionHash)],
        );
        await draw();
      }),
    );
    return nodes;
  }
  nodes.push(action('Read my version', () => read(partner), partner.status === 'posted' ? '' : 'second'));
  if (partner.status === 'posted') {
    if (isOpen(trap)) nodes.push(el('p', { className: 'hint' }, `The bond can come back after ${closing(trap)}.`));
    else if (trap.openReports > 0) nodes.push(el('p', { className: 'hint' }, 'A report is still open. Bonds come back once it is settled, or 7 days after the closing date.'));
    if (!isOpen(trap)) {
      nodes.push(
        action('Free my bond', async () => {
          await step(
            'act-progress',
            'Freeing your bond: confirm in your wallet',
            () => wallet!.send({ functionName: 'refundBond', args: [BigInt(trap.id), BigInt(partner.number)] }),
            ({ transactionHash }) => ['Your bond is free: ', txLink(transactionHash)],
          );
          await draw();
        }),
      );
    }
  }
  return nodes;
}

const takeBack = (owed: bigint) =>
  action(`Send me ${bnb(owed)}`, async () => {
    await step(
      'act-progress',
      'Sending you the money: confirm in your wallet',
      () => wallet!.send({ functionName: 'withdraw', args: [] }),
      ({ transactionHash }) => ['The money is in your account: ', txLink(transactionHash)],
    );
    await draw();
  });

async function read(partner: Partner) {
  const version = await step(
    'act-progress',
    'Reading your version: sign in your wallet. This costs nothing.',
    () => readVersion(wallet!, partner.version),
    () => ['Your version is decrypted, in this browser only.'],
  );
  const { price, opening, supply } = unpackPlan(version);
  $('version').replaceChildren(
    el('p', { className: 'big' }, 'Your version'),
    lines(['Price', `$${formatPrice(price)}`], ['Opening', `${formatOpening(opening)} UTC`], ['Tokens for sale', formatSupply(supply)]),
    el('p', { className: 'hint' }, 'Close this page when you have read it. It keeps no copy.'),
  );
}

/** A button that runs once at a time. The failed step is already on screen. */
function action(text: string, run: () => Promise<void>, className = '') {
  const button = el('button', { type: 'button', className }, text);
  button.addEventListener('click', async () => {
    button.disabled = true;
    await run().catch(() => undefined);
    button.disabled = false;
  });
  return el('div', { className: 'actions' }, button);
}
