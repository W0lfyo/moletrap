import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { bytesToHex, bytesToNumberLE, hexToBytes } from '@noble/curves/utils.js';

import {
  addressOf,
  coinsIn,
  disclose,
  incomingKey,
  openDisclosed,
  openNote,
  parseViewingKey,
  receivedIn,
  sameKey,
  testWalletOf,
  viewingKeyOfSeed,
  viewingKeyOfWords,
} from '../scripts/zcash/orchard.ts';
import { readUnified } from '../scripts/zcash/unified.ts';
import { ZCASH } from '../shared/moletrap.ts';
import { readRewardText, writeReward } from '../shared/reward.ts';
import { newWords } from '../shared/secret.ts';
import real from './zcash-coins.json' with { type: 'json' };
import official from './zcash-notes.json' with { type: 'json' };

/** From zcash-test-vectors (unified_full_viewing_keys.json), accounts 0 and 1 of the seed 00 01 02 … 1f, real coins. */
const SEED = Uint8Array.from({ length: 32 }, (_, i) => i);
const OFFICIAL = [
  {
    text: 'uview1cgrqnry478ckvpr0f580t6fsahp0a5mj2e9xl7hv2d2jd4ldzy449mwwk2l9yeuts85wjls6hjtghdsy5vhhvmjdw3jxl3cxhrg3vs296a3czazrycrr5cywjhwc5c3ztfyjdhmz0exvzzeyejamyp0cr9z8f9wj0953fzht0m4lenk94t70ruwgjxag2tvp63wn9ftzhtkh20gyre3w5s24f6wlgqxnjh40gd2lxe75sf3z8h5y2x0atpxcyf9t3em4h0evvsftluruqne6w4sm066sw0qe5y8qg423grple5fftxrqyy7xmqmatv7nzd7tcjadu8f7mqz4l83jsyxy4t8pkayytyk7nrp467ds85knekdkvnd7hqkfer8mnqd7pv',
    key: '7648764a4567b7165410bc313f922b72fa34153dcad112a3971620240ffbf30d7f19edb9f295cdf160be1863b41c96312daf7273ba01198f5066f28629b56f17e4ab726579eea0fb19ab5ae2b8889ce455c79c5959bfda796823ee805c794814',
  },
  {
    text: 'uview1672278wdrucacpeujnzt2tuhtdlj5e6ecjlgl72ul9rtud4ycnjactva9clneg2q39sva69kdx5frq0f4h7pk9y40zl3pgjffff9d6n0fxvjhpsk66zx5g5336hf8qrr3q0whm9tt5m58j8gssnykts6rsyl0e6hwulqr7wn6zyjt57d8us0ydqh722xcsg8vnr0sssczrdwk7mv5meheqg3r0try3druwk8cyeykzy86gucu2jmttvvzxcetclmkulq3ulrppfnd50zwplkvd5eqldmsw9c3ujws0fv',
    key: 'b5523cae2a454d3dbcd88b8cebf4c4336db6f906264af982ab4dd4a797dd6f051a139b42cd6e6378ba7c9c7ae0a52dc311fd0a92730e56834c0ab07a99cea50b1160f497b619794819d5f654c57a60ed9e5358fb55aea05bac7133ee381a4324',
  },
];

describe('Zcash viewing keys, with the official test values', () => {
  it('reads a unified viewing key', () => {
    for (const { text, key } of OFFICIAL) {
      const { ak, nk, rivk } = parseViewingKey(text);
      assert.equal([ak, nk, rivk].map(bytesToHex).join(''), key);
    }
    const damaged = OFFICIAL[0].text.replace('cgrq', 'cgrp');
    assert.throws(() => parseViewingKey(damaged), /checksum/i);
  });

  it('finds the viewing key of a seed, for each account', () => {
    for (const [account, { text, key }] of OFFICIAL.entries()) {
      const found = viewingKeyOfSeed(SEED, account, 133);
      assert.equal([found.ak, found.nk, found.rivk].map(bytesToHex).join(''), key);
      assert.ok(sameKey(found, parseViewingKey(text)));
      assert.ok(!sameKey(viewingKeyOfSeed(SEED, account + 1, 133), parseViewingKey(text)));
    }
  });
});

describe('Zcash wallets made by the site', () => {
  it('finds the first address of a viewing key, with the official test values', () => {
    for (const { ak, nk, rivk, address } of official.keys) {
      assert.equal(bytesToHex(addressOf({ ak: hexToBytes(ak), nk: hexToBytes(nk), rivk: hexToBytes(rivk) })), address);
    }
  });

  it('writes a viewing key and an address that read back the same', () => {
    const words = newWords();
    const { viewingKey, address } = testWalletOf(words);
    assert.ok(sameKey(parseViewingKey(viewingKey), viewingKeyOfWords(words)));
    assert.deepEqual(readUnified(address), addressOf(viewingKeyOfWords(words)));
    // Same length and same start as an address made by Noir Wallet.
    assert.equal(address.length, ZCASH.address.length);
    assert.match(address, /^utest1/);
  });
});

describe('Zcash payments received, with the official test values', () => {
  it('finds the key that opens what a wallet receives', () => {
    for (const { ak, nk, rivk, ivk } of official.keys) {
      const key = incomingKey({ ak: hexToBytes(ak), nk: hexToBytes(nk), rivk: hexToBytes(rivk) });
      // The official value starts with another key of 32 bytes.
      assert.equal(key, bytesToNumberLE(hexToBytes(ivk.slice(-64))));
    }
  });

  it('opens a payment, and refuses one whose amount or receiver is false', () => {
    for (const { key, amount, memo, ...parts } of official.notes) {
      const { nullifier, commitment, ephemeral, sealed } = parts;
      const note = {
        nullifier: hexToBytes(nullifier),
        commitment: hexToBytes(commitment),
        ephemeral: hexToBytes(ephemeral),
        sealed: hexToBytes(sealed),
      };
      const reader = bytesToNumberLE(hexToBytes(key));
      const opened = openNote(note, reader);
      assert.equal(opened?.amount, BigInt(amount));
      assert.equal(bytesToHex(opened!.memo), memo);
      // The commitment is what the network checks: an amount that does not match it is a lie.
      const lie = note.commitment.map((value, i) => (i === 0 ? value ^ 1 : value));
      assert.equal(openNote({ ...note, commitment: lie }, reader), undefined);
      assert.equal(openNote(note, reader + 1n), undefined);
    }
  });

  it('lets the receiver publish one payment, and nothing about its other payments', () => {
    const [mine, other] = official.notes;
    // A transaction with two private parts: only the bytes that the code reads are filled in.
    const transaction = new Uint8Array(26 + 2 * 820);
    transaction[25] = 2;
    for (const [i, note] of [other, mine].entries()) {
      const places = [[32, note.nullifier], [96, note.commitment], [128, note.ephemeral], [160, note.sealed]] as const;
      for (const [place, value] of places) transaction.set(hexToBytes(value), 26 + i * 820 + place);
    }
    const reader = bytesToNumberLE(hexToBytes(mine.key));
    const [shown, ...rest] = disclose(transaction, reader);
    assert.equal(rest.length, 0);
    assert.equal(shown.action, 1);
    assert.deepEqual(openDisclosed(transaction, shown), receivedIn(transaction, reader)[0]);
    // The published key opens neither the other part, nor a payment to someone else.
    assert.equal(openDisclosed(transaction, { ...shown, action: 0 }), undefined);
    assert.equal(openDisclosed(transaction, { ...shown, receiver: other.commitment }), undefined);
  });
});

/** Four real payments in a row: each one spent the change of the one before. The network accepted their nullifiers. */
describe('Money in a reward wallet, with real payments of the Zcash testnet', () => {
  const key = parseViewingKey(real.viewingKey);
  const transactions = real.transactions.map((text) => hexToBytes(text));
  const spentIn = (transaction: Uint8Array) => [0, 1].map((i) => bytesToHex(transaction.slice(26 + i * 820 + 32, 26 + i * 820 + 64)));

  it('finds the money left by each payment, and the payment that spends it', () => {
    const left = transactions.map((transaction) => coinsIn(transaction, key));
    assert.deepEqual(left.map((coins) => coins.map(({ amount }) => amount)), [[1_497_600n], [1_395_200n], [892_800n], []]);
    for (const [i, [coin]] of left.slice(0, 3).entries()) {
      const spends = transactions.map((transaction) => spentIn(transaction).includes(coin.nullifier));
      assert.deepEqual(spends, transactions.map((_, j) => j === i + 1));
    }
  });

  it('finds nothing with the key of another wallet', () => {
    assert.deepEqual(coinsIn(transactions[0], parseViewingKey(OFFICIAL[0].text)), []);
  });

  it('reads the wallet of a trap, and ignores any other text', () => {
    const payment = 'ab'.repeat(32);
    const wallet = { viewingKey: real.viewingKey, payment };
    for (const each of [wallet, { ...wallet, name: 'Launch of MOLE 🐀, price é' }, { viewingKey: real.viewingKey, name: 'A try' }]) {
      assert.deepEqual(readRewardText(writeReward(each)), each);
    }
    const strange = ['x'.repeat(61), 'two\nlines', 'hidden \u202e text'].map((name) => writeReward({ ...wallet, name }));
    for (const text of ['', 'Demo wallet, never funded', real.viewingKey, `${writeReward(wallet)} `, payment, ...strange]) {
      assert.equal(readRewardText(text), undefined);
    }
  });
});
