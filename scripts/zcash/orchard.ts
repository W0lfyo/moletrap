// Two things about a Zcash wallet, without any wallet software:
// - which viewing key its 24 words give;
// - what a viewing key shows of a payment: the amount, and who receives it.
// Written from the Zcash protocol specification, ZIP 32 and ZIP 316. `test/zcash.test.ts` checks it with official values.
import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { weierstrass } from '@noble/curves/abstract/weierstrass.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { bech32m } from '@scure/base';
import { mnemonicToSeedSync } from '@scure/bip39';
import { bytesToHex, bytesToNumberLE, concatBytes, numberToBytesLE } from '@noble/curves/utils.js';

/** The curve of private Zcash payments: y² = x³ + 5. */
const P = 0x40000000000000000000000000000000224698fc094cf91b992d30ed00000001n;
const Pallas = weierstrass({
  p: P,
  n: 0x40000000000000000000000000000000224698fc0994a8dd8c46eb2100000001n,
  h: 1n,
  a: 0n,
  b: 5n,
  Gx: P - 1n,
  Gy: 2n,
});
const { Fp, Fn } = Pallas;
const hash = (size: number, personalization: string | Uint8Array, ...parts: Uint8Array[]) =>
  blake2b(concatBytes(...parts), {
    dkLen: size,
    personalization: typeof personalization === 'string' ? utf8ToBytes(personalization) : personalization,
  });
const expand = (key: Uint8Array, ...parts: Uint8Array[]) => hash(64, 'Zcash_ExpandSeed', key, ...parts);
const byte = (value: number) => Uint8Array.of(value);
const xor = (a: Uint8Array, b: Uint8Array) => a.map((value, i) => value ^ b[i]);

/** The parts of a viewing key that see private payments. `ak`, the third part, only matters to spend. */
export type ViewingKey = { ak?: Uint8Array; nk: Uint8Array; rivk: Uint8Array };

/** The key that 24 words give for an account, ZIP 32 path m/32'/coin'/account'. Test coins are coin 1. */
export function viewingKeyOfSeed(seed: Uint8Array, account = 0, coin = 1): ViewingKey {
  const master = hash(64, 'ZcashIP32Orchard', seed);
  let [key, chain] = [master.slice(0, 32), master.slice(32)];
  for (const index of [32, coin, account]) {
    const child = expand(chain, byte(0x81), key, numberToBytesLE(index + 2 ** 31, 4));
    [key, chain] = [child.slice(0, 32), child.slice(32)];
  }
  return {
    nk: numberToBytesLE(Fp.create(bytesToNumberLE(expand(key, byte(7)))), 32),
    rivk: numberToBytesLE(Fn.create(bytesToNumberLE(expand(key, byte(8)))), 32),
  };
}
export const viewingKeyOfWords = (words: string, account = 0) => viewingKeyOfSeed(mnemonicToSeedSync(words), account);

export const sameKey = (a: ViewingKey, b: ViewingKey) =>
  bytesToHex(concatBytes(a.nk, a.rivk)) === bytesToHex(concatBytes(b.nk, b.rivk));

/** Reads a unified viewing key ("uview…"), ZIP 316. */
export function parseViewingKey(text: string): ViewingKey {
  const { prefix, words } = bech32m.decode(text.trim() as `${string}1${string}`, false);
  const content = unjumble(bech32m.fromWords(words));
  const padding = concatBytes(utf8ToBytes(prefix), new Uint8Array(16 - prefix.length));
  if (bytesToHex(content.slice(-16)) !== bytesToHex(padding)) throw new Error('This viewing key is damaged.');
  const ORCHARD = 3;
  for (let i = 0; i < content.length - 16; i += 2 + content[i + 1]) {
    if (content[i] !== ORCHARD) continue;
    const key = content.slice(i + 2, i + 2 + 96);
    return { ak: key.slice(0, 32), nk: key.slice(32, 64), rivk: key.slice(64) };
  }
  throw new Error('This viewing key sees no private payment.');
}

/** Undoes F4Jumble, the mixing step of ZIP 316. */
function unjumble(mixed: Uint8Array): Uint8Array {
  const leftSize = Math.min(64, mixed.length >> 1);
  const name = (kind: string, round: number, part: number) =>
    concatBytes(utf8ToBytes(`UA_F4Jumble_${kind}`), Uint8Array.of(round, part & 255, part >> 8));
  const toLeft = (round: number, right: Uint8Array) => hash(leftSize, name('H', round, 0), right);
  const toRight = (round: number, left: Uint8Array) => {
    const parts = Array.from({ length: Math.ceil((mixed.length - leftSize) / 64) }, (_, i) => hash(64, name('G', round, i), left));
    return concatBytes(...parts).slice(0, mixed.length - leftSize);
  };
  let [left, right] = [mixed.slice(0, leftSize), mixed.slice(leftSize)];
  left = xor(left, toLeft(1, right));
  right = xor(right, toRight(1, left));
  left = xor(left, toLeft(0, right));
  right = xor(right, toRight(0, left));
  return concatBytes(left, right);
}

export type Payment = {
  /** In hundred-millionths of a ZEC. */
  amount: bigint;
  /** The raw address that receives: diversifier and transmission key. */
  recipient: string;
};

const HEADER = 20;
const ACTION = 820;

/**
 * The payments that a wallet sent in a transaction, read with its viewing key. Change is not listed.
 * Only reads the fully private format that Noir Wallet uses on testnet: no public input or output.
 */
export function paymentsIn(transaction: Uint8Array, key: ViewingKey): Payment[] {
  if (key.ak === undefined) throw new Error('A full viewing key is needed.');
  const empty = transaction.slice(HEADER, HEADER + 5);
  if (empty.some((count) => count !== 0)) throw new Error('This transaction has public or older parts: not supported.');
  const actions = transaction[HEADER + 5];
  const outgoing = expand(key.rivk, byte(0x82), key.ak, key.nk).slice(32);

  const payments: Payment[] = [];
  for (let i = 0; i < actions; i++) {
    const start = HEADER + 6 + i * ACTION;
    const part = (from: number, to: number) => transaction.slice(start + from, start + to);
    const [commitment, note, ephemeral] = [part(0, 32), part(96, 128), part(128, 160)];
    const cipherKey = hash(32, 'Zcash_Orchardock', outgoing, commitment, note, ephemeral);
    const recovered = open(cipherKey, part(740, 820));
    if (recovered === undefined) continue;
    const [transmission, secret] = [recovered.slice(0, 32), recovered.slice(32)];
    const shared = pointFrom(transmission).multiply(Fn.create(bytesToNumberLE(secret)));
    const plain = open(hash(32, 'Zcash_OrchardKDF', pointBytes(shared), ephemeral), part(160, 740));
    if (plain === undefined) continue;
    payments.push({
      amount: bytesToNumberLE(plain.slice(12, 20)),
      recipient: bytesToHex(concatBytes(plain.slice(1, 12), transmission)),
    });
  }
  return payments;
}

function open(key: Uint8Array, sealed: Uint8Array): Uint8Array | undefined {
  try {
    return chacha20poly1305(key, new Uint8Array(12)).decrypt(sealed);
  } catch {
    return undefined; // Sealed for someone else.
  }
}

// A Pallas point is written as x, with the parity of y in the last bit.
type Point = InstanceType<typeof Pallas>;
function pointFrom(bytes: Uint8Array): Point {
  const value = bytesToNumberLE(bytes);
  const x = value & ((1n << 255n) - 1n);
  const y = Fp.sqrt(Fp.add(Fp.mul(Fp.sqr(x), x), 5n));
  return Pallas.fromAffine({ x, y: (y & 1n) === value >> 255n ? y : Fp.neg(y) });
}
function pointBytes(point: Point): Uint8Array {
  const { x, y } = point.toAffine();
  return numberToBytesLE(x | ((y & 1n) << 255n), 32);
}
