// The money in the reward wallet of a trap. The relay reads it on the Zcash testnet: a browser cannot ask a Zcash server.
import { readReward } from './relay.ts';
import { el, messageOf, zec, zecLink } from './ui.ts';

const written = (time: string) =>
  `${new Date(time).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC`;
const blockOf = (block: number) => `block ${block.toLocaleString('en-US')}`;

/** Fills `place` with what the wallet of this trap holds now. */
export async function showReward(place: HTMLElement, trapId: number) {
  place.replaceChildren(el('p', { className: 'hint' }, 'Reading the reward wallet on the Zcash testnet…'));
  try {
    const { reward } = await readReward(trapId);
    if (reward === null) {
      place.replaceChildren(el('p', {}, 'This trap shows no payment into its reward wallet. It may be empty.'));
      return;
    }
    const { filled, left, payment, block, spent, checked } = reward;
    place.replaceChildren(
      el('p', { className: 'big' }, left === '0' ? 'Empty now: the reward has left.' : `${zec(left)} inside.`),
      el(
        'ul',
        {},
        el('li', {}, `${zec(filled)} in the wallet after `, zecLink(payment, 'this payment'), `, ${blockOf(block)}.`),
        spent
          ? el('li', {}, 'Money left it in ', zecLink(spent.payment, 'this payment'), `, ${blockOf(spent.block)}.`)
          : el('li', {}, 'Nothing has left it since.'),
      ),
      el('p', { className: 'hint' }, `Read at ${blockOf(checked.block)}, ${written(checked.time)}.`),
    );
  } catch (error) {
    place.replaceChildren(el('p', { className: 'error' }, messageOf(error)));
  }
}
