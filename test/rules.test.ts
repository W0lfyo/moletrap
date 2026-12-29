import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseEther, parseUnits } from 'viem';

import { formatPrice, parseOpening } from '../shared/leak.ts';
import { DEMO, OPEN_TRAP } from '../shared/moletrap.ts';
import { adviceFor, writeReward } from '../shared/reward.ts';
import { closingProblem, rewardTooHigh, roundNumbers, stakeOf, TEAM_START, timeForZec } from '../shared/rules.ts';
import { MARK_RANGE } from '../shared/secret.ts';
import { openTraps, type Trap } from '../web/src/chain.ts';

const minutes = (text: string) => parseOpening(text)!;
const NOW = minutes('2027-01-05 12:00') * 60_000;

describe('round numbers, that a partner can guess', () => {
  const plan = { price: 42_371, opening: minutes('2027-03-18 14:37'), supply: 1_037_512 };

  it('names each round number of a plan', () => {
    assert.deepEqual(roundNumbers(plan), []);
    for (const price of [42_000, 42_300, 1_250_000]) assert.deepEqual(roundNumbers({ ...plan, price }), ['price']);
    for (const supply of [1_000_000, 1_037_500]) assert.deepEqual(roundNumbers({ ...plan, supply }), ['supply']);
    for (const time of ['14:00', '14:30', '14:45']) {
      assert.deepEqual(roundNumbers({ ...plan, opening: minutes(`2027-03-18 ${time}`) }), ['opening']);
    }
  });

  it('lets no price pass that stands alone among the numbers a partner has to try', () => {
    for (let version = 42_000; version < 43_000; version++) {
      const candidates = Array.from({ length: MARK_RANGE }, (_, mark) => version - mark);
      // The partner looks for the price with the fewest digits.
      const digits = (price: number) => formatPrice(price).replace(/0+$/, '').length;
      const shortest = Math.min(...candidates.map(digits));
      const found = candidates.filter((price) => digits(price) === shortest);
      if (found.length === 1) assert.deepEqual(roundNumbers({ ...plan, price: found[0] }), ['price']);
    }
  });

  it('shows a plan without round numbers in the demo, that opens long after the judging', () => {
    assert.deepEqual(roundNumbers(DEMO.plan), []);
    assert.ok(DEMO.plan.opening > minutes('2027-02-22 00:00'));
  });
});

describe('closing date of a trap', () => {
  const opening = minutes('2027-01-20 14:37');

  it('comes before the opening: after it, the plan is no longer a secret', () => {
    assert.equal(closingProblem(minutes('2027-01-19 12:00'), opening, NOW), undefined);
    assert.match(closingProblem(opening + 1, opening, NOW)!, /before the opening/);
  });

  it('is not the opening itself, because everybody can read it', () => {
    assert.match(closingProblem(opening, opening, NOW)!, /public/);
  });

  it('is between ten minutes and one year from now: the contract has no limit, and bonds stay locked until then', () => {
    assert.match(closingProblem(minutes('2027-01-05 12:05'), opening, NOW)!, /10 minutes/);
    assert.match(closingProblem(minutes('5000-01-01 00:00'), minutes('5000-02-01 00:00'), NOW)!, /one year/);
    assert.equal(closingProblem(minutes('2028-01-05 11:00'), minutes('2028-02-01 00:00'), NOW), undefined);
  });
});

describe('ZEC on the pages', () => {
  it('stops offering a payment 15 minutes before the end: a late one is lost', () => {
    const deadline = NOW / 1000 + 60 * 60;
    assert.equal(timeForZec(deadline, NOW), true);
    assert.equal(timeForZec(deadline, NOW + 44 * 60_000), true);
    assert.equal(timeForZec(deadline, NOW + 46 * 60_000), false);
    assert.equal(timeForZec(deadline, NOW + 61 * 60_000), false);
  });

  it('warns when the reward is worth more than half of a bond', () => {
    // Trap 24: 0.01 ZEC for a bond of 0.0001 BNB.
    assert.equal(rewardTooHigh(parseUnits('0.01', 8), parseEther('0.0001')), true);
    assert.equal(rewardTooHigh(parseUnits('0.01', 8), parseEther('0.035')), true);
    assert.equal(rewardTooHigh(parseUnits('0.01', 8), parseEther('0.036')), false);
  });

  it('starts the team page with a reward and a bond that go together, and that the free relay accepts', () => {
    const [bond, value] = [parseEther(TEAM_START.bond), parseEther(TEAM_START.value)];
    assert.ok(bond >= 2n * value);
    assert.equal(rewardTooHigh(parseUnits(TEAM_START.zec, 8), bond), false);
    assert.ok(stakeOf(20, bond, value) <= DEMO.bond);
  });

  it('never tells a witness to import the empty wallet of a demo', () => {
    assert.match(adviceFor(DEMO.rewardWallet), /[Ee]mpty: this trap is a demo/);
    assert.doesNotMatch(adviceFor(DEMO.rewardWallet), /Import/);
    assert.match(adviceFor(writeReward({ viewingKey: `uviewtest1${'q'.repeat(60)}`, name: 'Launch' })), /Import/);
  });
});

describe('list of the open traps', () => {
  it('still shows a trap of a team after hundreds of demos', async () => {
    const soon = Date.now() / 1000 + 600;
    const read = async (id: number) => ({ id, deadline: id === OPEN_TRAP || id >= 397 ? soon : 1 }) as Trap;
    const open = await openTraps(async () => 400, read);
    assert.deepEqual(open.map(({ id }) => id), [399, 398, 397, OPEN_TRAP]);
  });
});
