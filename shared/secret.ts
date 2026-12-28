// The two values that Moletrap encrypts, and how they fit in a number.
import { entropyToMnemonic, generateMnemonic, mnemonicToEntropy } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';
import { bytesToBigInt, numberToBytes } from 'viem';

/** Each partner gets the real number plus a mark from 0 to 127. The contract draws the mark. */
export const MARK_RANGE = 128;
const FIELD_BITS = 40n;
const FIELD_LIMIT = 1n << FIELD_BITS;

/** The three marked numbers of a token launch. */
export type LaunchPlan = {
  /** Price of one token, in millionths of a dollar. */
  price: number;
  /** Opening time, in minutes since 1970 (UTC). */
  opening: number;
  /** Tokens for sale. */
  supply: number;
};

export function packPlan({ price, opening, supply }: LaunchPlan): bigint {
  return [price, opening, supply].reduce((packed, value, position) => {
    if (!Number.isSafeInteger(value) || value < 0 || BigInt(value) >= FIELD_LIMIT - BigInt(MARK_RANGE)) {
      throw new RangeError('A number of the plan is too large or not whole.');
    }
    return packed | (BigInt(value) << (FIELD_BITS * BigInt(position)));
  }, 0n);
}

export function unpackPlan(packed: bigint): LaunchPlan {
  const field = (position: bigint) => Number((packed >> (FIELD_BITS * position)) & (FIELD_LIMIT - 1n));
  return { price: field(0n), opening: field(1n), supply: field(2n) };
}

/** Fresh 24 words, for a wallet that has never been used. */
export const newWords = () => generateMnemonic(wordlist, 256);

/** 24 words are 256 bits and a checksum: they fit in one encrypted number. */
export function wordsToReward(words: string): bigint {
  const entropy = mnemonicToEntropy(words.trim().toLowerCase().split(/\s+/).join(' '), wordlist);
  if (entropy.length !== 32) throw new RangeError('The wallet needs 24 words.');
  return bytesToBigInt(entropy);
}

/** Undefined when the answer is zero: a wrong report, or a reward already given. */
export function rewardToWords(answer: bigint): string | undefined {
  return answer === 0n ? undefined : entropyToMnemonic(numberToBytes(answer, { size: 32 }), wordlist);
}

/** One-time mask that hides the answer from everyone but the witness. Never reuse one. */
export const newMask = () => bytesToBigInt(crypto.getRandomValues(new Uint8Array(32)));
