// A report inside the private message of a Zcash payment. Only the receiver of the payment, the relay, can read it.
// The leak and the mask are already encrypted for the contract: the relay learns neither.
import { bytesToHex, hexToBytes, size, type Hex } from 'viem';

export type Report = { trapId: number; leak: Hex; mask: Hex; proof: Hex };

const START = 'moletrap1';
/** What Zcash allows, in bytes. */
export const MEMO_SIZE = 512;

/** The proof of Zama starts with two counts, then the two encrypted values: they are not repeated. */
const valuesIn = (proof: Hex) => [2, 34].map((start) => `0x${proof.slice(2 + start * 2, 66 + start * 2)}` as Hex);

export function reportToMemo({ trapId, leak, mask, proof }: Report): string {
  const [first, second] = valuesIn(proof);
  if (first !== leak.toLowerCase() || second !== mask.toLowerCase()) throw new Error('The proof is for other values.');
  const memo = `${START}.${trapId}.${toText(hexToBytes(proof))}`;
  if (memo.length > MEMO_SIZE) throw new Error('This report is too long for a Zcash message.');
  return memo;
}

/** Undefined when the message is not a report. */
export function memoToReport(memo: Uint8Array): Report | undefined {
  const text = new TextDecoder().decode(memo).replace(/\0+$/, '');
  const [, trapId, sealed] = /^moletrap1\.(\d{1,15})\.([\w-]+)$/.exec(text) ?? [];
  // No text of this kind has a length of 4n + 1: anyone can send anything, so nothing here may throw.
  if (sealed === undefined || sealed.length % 4 === 1) return undefined;
  const proof = bytesToHex(fromText(sealed));
  if (size(proof) < 66 || !proof.startsWith('0x02')) return undefined;
  const [leak, mask] = valuesIn(proof);
  return { trapId: Number(trapId), leak, mask, proof };
}

const toText = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const fromText = (text: string) =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (letter) => letter.charCodeAt(0));
