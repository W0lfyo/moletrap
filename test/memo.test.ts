import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { concat, toHex, type Hex } from 'viem';

import { MEMO_SIZE, memoToReport, reportToMemo } from '../shared/memo.ts';

const random = (size: number) => toHex(crypto.getRandomValues(new Uint8Array(size)));
/** Same shape as a real one on BSC testnet: two counts, two values, three signatures, one more byte. */
function newReport() {
  const [leak, mask] = [random(32), random(32)];
  return { trapId: 123_456, leak, mask, proof: concat(['0x0203', leak, mask, random(196)]) };
}
/** Zcash fills the end of a message with zeros. */
const asReceived = (memo: string) => {
  const bytes = new Uint8Array(MEMO_SIZE);
  bytes.set(new TextEncoder().encode(memo));
  return bytes;
};

describe('a report in a Zcash message', () => {
  it('fits, and comes back the same', () => {
    for (let i = 0; i < 50; i++) {
      const report = newReport();
      const memo = reportToMemo(report);
      assert.ok(memo.length <= MEMO_SIZE);
      assert.deepEqual(memoToReport(asReceived(memo)), report);
    }
  });

  it('refuses a proof made for other values, and a report that is too long', () => {
    const report = newReport();
    assert.throws(() => reportToMemo({ ...report, leak: random(32) }), /other values/);
    const long = concat([report.proof, random(200) as Hex]);
    assert.throws(() => reportToMemo({ ...report, proof: long }), /too long/);
  });

  it('ignores a payment that carries no report', () => {
    for (const memo of ['', 'thanks!', 'moletrap1.7.', 'moletrap1.x.AAAA', 'moletrap1.7.AAAA', 'moletrap1.7.A']) {
      assert.equal(memoToReport(asReceived(memo)), undefined);
    }
    assert.equal(memoToReport(crypto.getRandomValues(new Uint8Array(MEMO_SIZE))), undefined);
  });
});
