import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatOpening, formatPrice, formatSupply, parseLeak, parseOpening, parsePrice, parseSupply } from '../shared/leak.ts';

describe('reading a leak typed by a person', () => {
  it('reads back everything it writes', () => {
    for (let i = 0; i < 500; i++) {
      const plan = {
        price: Math.floor(Math.random() * 1e10),
        opening: Math.floor(Math.random() * 4e7),
        supply: Math.floor(Math.random() * 1e12),
      };
      const text = {
        price: formatPrice(plan.price),
        opening: formatOpening(plan.opening),
        supply: formatSupply(plan.supply),
      };
      assert.deepEqual(parseLeak(text), plan);
    }
  });

  it('accepts a comma, a dollar sign, spaces and short prices', () => {
    for (const text of ['0.042033', '0,042033', ' $0.042033 ', '$ 0,042033']) assert.equal(parsePrice(text), 42_033);
    assert.equal(parsePrice('12'), 12_000_000);
    assert.equal(parsePrice('0.5'), 500_000);
    for (const text of ['1000094', '1,000,094', '1.000.094', '1 000 094']) assert.equal(parseSupply(text), 1_000_094);
    assert.equal(parseOpening('2027-01-20T14:33 UTC'), Date.UTC(2027, 0, 20, 14, 33) / 60_000);
  });

  it('refuses what it cannot read instead of guessing', () => {
    for (const text of ['', '-1', '1,000.5', '0.0420331', 'abc', '1e3', '.']) assert.equal(parsePrice(text), undefined);
    for (const text of ['', '-5', '1,5', '1,000.094', '10,00', '9999999999999']) assert.equal(parseSupply(text), undefined);
    for (const text of ['', '2027-02-31 10:00', '2027-01-20', '20/01/2027 14:00', '2027-01-20 25:00']) {
      assert.equal(parseOpening(text), undefined);
    }
    assert.deepEqual(parseLeak({ price: 'x', opening: '2027-01-20 14:33', supply: '' }), ['price', 'supply']);
  });
});
