// What every page uses to show things: elements, links, steps, errors.
import { formatUnits } from 'viem';

import { EXPLORER, MOLETRAP } from '../../shared/moletrap.ts';
import './place.ts';

/** 29 December 2026 */
export const day = (date: string) => new Date(date).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' });

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
export const link = (href: string, text: string) => el('a', { href, target: '_blank', rel: 'noreferrer' }, text);
export const txLink = (hash: string, text = 'transaction') => link(`${EXPLORER}/tx/${hash}`, text);
export const zecLink = (id: string, text = 'Zcash transaction') => link(`https://testnet.zecblock.com/tx/${id}`, text);

/** An amount in hundred-millionths of a ZEC, as people write it. */
export const zec = (amount: bigint | string) => `${formatUnits(BigInt(amount), 8)} test ZEC`;

/** One line per real step. It turns green only when the step has succeeded. A long step can change its text with `say`. */
export async function step<T>(list: string, text: string, action: (say: (text: string) => void) => Promise<T>, done?: (result: T) => (Node | string)[]) {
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

export function messageOf(error: unknown) {
  const text = error instanceof Error ? error.message.split('\n')[0] : '';
  return text.length > 0 && text.length < 160 ? text : 'A network service did not answer. Try again.';
}

export function show(id: string) {
  $(id).hidden = false;
  $(id).scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$<HTMLAnchorElement>('contract').href = `${EXPLORER}/address/${MOLETRAP}`;
for (const page of document.querySelectorAll('nav a')) {
  if (page.getAttribute('href') === location.pathname) page.setAttribute('aria-current', 'page');
}

export function copyButton(text: string, content: string, className = 'second') {
  const button = el('button', { type: 'button', className }, text);
  button.addEventListener('click', async () => {
    const copied = await navigator.clipboard.writeText(content).then(() => true, () => false);
    button.textContent = copied ? 'Copied' : 'Copy failed: select the text';
  });
  return button;
}
