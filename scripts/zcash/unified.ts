// Zcash addresses and viewing keys as text ("utest…", "uviewtest…"), ZIP 316: some bytes, mixed, then written in bech32m.
import { blake2b } from '@noble/hashes/blake2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { bytesToHex, concatBytes } from '@noble/curves/utils.js';
import { bech32m } from '@scure/base';

/** The only kind of private money that we read and write. */
const ORCHARD = 3;

export const hash = (size: number, personalization: string | Uint8Array, ...parts: Uint8Array[]) =>
  blake2b(concatBytes(...parts), {
    dkLen: size,
    personalization: typeof personalization === 'string' ? utf8ToBytes(personalization) : personalization,
  });
const paddingOf = (prefix: string) => concatBytes(utf8ToBytes(prefix), new Uint8Array(16 - prefix.length));
const xor = (a: Uint8Array, b: Uint8Array) => a.map((value, i) => value ^ b[i]);

/** The Orchard part of a unified text, or undefined when it has none. */
export function readUnified(text: string): Uint8Array | undefined {
  const { prefix, words } = bech32m.decode(text.trim() as `${string}1${string}`, false);
  const content = jumble(bech32m.fromWords(words), true);
  if (bytesToHex(content.slice(-16)) !== bytesToHex(paddingOf(prefix))) throw new Error('This viewing key is damaged.');
  for (let i = 0; i < content.length - 16; i += 2 + content[i + 1]) {
    if (content[i] === ORCHARD) return content.slice(i + 2, i + 2 + content[i + 1]);
  }
  return undefined;
}

/** A unified text with an Orchard part and nothing else. */
export const writeUnified = (prefix: string, part: Uint8Array): string =>
  bech32m.encode(prefix, bech32m.toWords(jumble(concatBytes(Uint8Array.of(ORCHARD, part.length), part, paddingOf(prefix)))), false);

/** F4Jumble, the mixing step: a change anywhere in the text changes all of it. */
function jumble(content: Uint8Array, undo = false): Uint8Array {
  const leftSize = Math.min(64, content.length >> 1);
  const name = (kind: string, round: number, part: number) =>
    concatBytes(utf8ToBytes(`UA_F4Jumble_${kind}`), Uint8Array.of(round, part & 255, part >> 8));
  let [left, right] = [content.slice(0, leftSize), content.slice(leftSize)];
  const mixRight = (round: number) => {
    const parts = Array.from({ length: Math.ceil(right.length / 64) }, (_, i) => hash(64, name('G', round, i), left));
    right = xor(right, concatBytes(...parts));
  };
  const mixLeft = (round: number) => (left = xor(left, hash(leftSize, name('H', round, 0), right)));
  const steps = [() => mixRight(0), () => mixLeft(0), () => mixRight(1), () => mixLeft(1)];
  for (const step of undo ? steps.reverse() : steps) step();
  return concatBytes(left, right);
}
