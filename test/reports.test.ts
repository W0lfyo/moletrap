import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { relayInfo } from '../web/src/relay.ts';
import { whatToShow } from '../web/src/reports.ts';

const free = (trapId: number) => ({ trapId, paidInZec: false });
const paid = (trapId: number) => ({ trapId, paidInZec: true });
const lost = (trapId: number) => ({ trapId, words: undefined });
const won = (trapId: number) => ({ trapId, words: 'the 24 words' });

describe('A witness who comes back', () => {
  it('reads its last answer first, then the older ones that won the words', () => {
    const { results, late, lateFirst } = whatToShow([free(3), free(16), paid(67)], [won(3), lost(16), won(67)]);
    assert.deepEqual(results.map(({ trapId }) => trapId), [67, 3]);
    assert.deepEqual([late, lateFirst], [[], false]);
  });

  it('reads its last answer even when only an older report won', () => {
    const { results } = whatToShow([free(3), free(16)], [won(3), lost(16)]);
    assert.deepEqual(results.map(({ trapId }) => trapId), [16, 3]);
  });

  it('is told about a payment that has not arrived, before the older answers', () => {
    const { results, late, lateFirst } = whatToShow([free(3), paid(69)], [won(3), undefined]);
    assert.deepEqual([results.length, late, lateFirst], [1, [69], true]);
  });

  it('is told about an older payment too, under its last answer', () => {
    const { late, lateFirst } = whatToShow([paid(69), free(70)], [undefined, won(70)]);
    assert.deepEqual([late, lateFirst], [[69], false]);
  });

  it('hears nothing about a free report that never left, or a payment replaced by a later answer', () => {
    assert.deepEqual(whatToShow([free(3), free(4)], [won(3), undefined]).late, []);
    assert.deepEqual(whatToShow([paid(5), free(5)], [undefined, lost(5)]).late, []);
    // The order matters: this payment came after the answer.
    assert.deepEqual(whatToShow([free(5), paid(5)], [lost(5), undefined]).late, [5]);
  });
});

describe('The page of a witness', () => {
  const real = globalThis.fetch;
  afterEach(() => void (globalThis.fetch = real));

  it('asks the relay who it is once, so that a report does not announce itself, and again only after a failure', async () => {
    const asked: string[] = [];
    let works = false;
    globalThis.fetch = (async (path: string) => {
      asked.push(path);
      return works ? Response.json({ relay: '0x1' }) : Response.json({ error: 'Later.' }, { status: 503 });
    }) as typeof fetch;
    await assert.rejects(relayInfo(), /Later/);
    works = true;
    assert.equal((await relayInfo()).relay, '0x1');
    await relayInfo();
    assert.deepEqual(asked, ['/api/relay', '/api/relay']);
  });
});
