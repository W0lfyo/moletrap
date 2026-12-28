// Finds a trap by its number, and says what anyone can know about it.
import { formatEther } from 'viem';

import { formatOpening } from '../../shared/leak.ts';
import { DEMO, EXPLORER } from '../../shared/moletrap.ts';
import { readRewardText } from '../../shared/reward.ts';
import { getTrap, isOpen, type Trap } from './chain.ts';
import { $, el, link, messageOf } from './ui.ts';

export const bnb = (amount: bigint) => `${formatEther(amount)} test BNB`;
export const isDemo = (trap: Trap) => trap.text === DEMO.rewardWallet;
export const closing = (trap: Trap) => `${formatOpening(Math.floor(trap.deadline / 60))} UTC`;
export const nameOf = (trap: Trap) => (isDemo(trap) ? 'demo' : (readRewardText(trap.text)?.name ?? 'no name'));

export const lines = (...pairs: [string, ...(Node | string)[]][]) =>
  el('dl', { className: 'plan' }, ...pairs.flatMap(([name, ...value]) => [el('dt', {}, name), el('dd', {}, ...value)]));

export function describe(trap: Trap): Node[] {
  return [
    el('p', { className: 'big' }, `Trap ${trap.id}${isOpen(trap) ? '' : ' is closed'}`),
    lines(
      ['Name', nameOf(trap)],
      ['Opened by', link(`${EXPLORER}/address/${trap.team}`, trap.team)],
      [isOpen(trap) ? 'Closes' : 'Closed', closing(trap)],
      ['Partners', String(trap.partners)],
      ['Bond of each', bnb(trap.bond)],
    ),
    el('p', { className: 'hint' }, 'Anyone can open a trap and give it any name. Check with the team that this address is its own.'),
  ];
}

/** The trap number in the address of the page. */
export function askedTrap(): number | undefined {
  const text = new URLSearchParams(location.search).get('trap') ?? '';
  return /^\d{1,9}$/.test(text) ? Number(text) : undefined;
}

/** Connects the form "Which trap?". Opens the one of the address of the page at once. */
export function findTrap(done: (trap: Trap) => Promise<void> | void) {
  const form = $<HTMLFormElement>('find-trap');
  const field = form.elements.namedItem('trap') as HTMLInputElement;
  const button = form.querySelector('button')!;
  const open = async (id: number) => {
    $('find-error').textContent = '';
    button.disabled = true;
    try {
      const trap = await getTrap(id);
      field.value = String(id);
      history.replaceState(null, '', `${location.pathname}?trap=${id}`);
      $('trap-card').replaceChildren(...describe(trap));
      await done(trap);
    } catch (error) {
      $('trap-card').replaceChildren();
      $('find-error').textContent = messageOf(error);
    }
    button.disabled = false;
  };
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = field.value.trim();
    if (/^\d{1,9}$/.test(text)) void open(Number(text));
    else $('find-error').textContent = 'Type the number of a trap, like 17. The team gives it.';
  });
  const asked = askedTrap();
  if (asked !== undefined) void open(asked);
  return open;
}
