import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findChart} from '../src/channel.mjs';
import {regimePhase, depthAt, inspectPlan, regimes} from '../src/regimes.mjs';
import {STANDARD_CLOCK, EARLY_CLOCK} from '../src/seal.mjs';

const sill = findChart('sill');
const advances = Array(7).fill({type: 'advance'});

test('the two clocks agree at the surface turn and diverge at the deep window', () => {
  assert.equal(depthAt(sill, 4, 0, STANDARD_CLOCK), 2.25);
  assert.equal(depthAt(sill, 4, 0, EARLY_CLOCK), 2.25);
  assert.equal(depthAt(sill, 4, 3, STANDARD_CLOCK), 2.75);
  assert.equal(depthAt(sill, 4, 3, EARLY_CLOCK), 2.25);
  assert.equal(regimePhase(EARLY_CLOCK, 2), 3);
  assert.deepEqual(regimes, [STANDARD_CLOCK, EARLY_CLOCK]);
});

test('only the sill station changes depth and ordinary channel stays deep', () => {
  assert.equal(depthAt(sill, 5, 3, STANDARD_CLOCK), 4);
  assert.equal(depthAt(sill, 4, 7, STANDARD_CLOCK), 2.75);
});

test('the straight express plan clears the sill only on the standard clock', () => {
  const standard = inspectPlan(sill, advances, STANDARD_CLOCK);
  assert.equal(standard.ok, true);
  assert.equal(standard.position, 7);
  assert.equal(standard.turn, 7);
  const early = inspectPlan(sill, advances, EARLY_CLOCK);
  assert.equal(early.ok, false);
  assert.equal(early.held, true);
  assert.equal(early.position, 2);
  assert.equal(early.attemptedPosition, 3);
  assert.equal(early.strike.region, 'Bow');
  assert.equal(early.strike.station, 4);
  assert.equal(early.strike.draft, 2.5);
  assert.equal(early.strike.depth, 2.25);
});

test('the centered plan crosses with max draft 2.25 under both real clocks and arrives on turn 8', () => {
  for (const regime of regimes) {
    const plan = inspectPlan(sill, [{type: 'load', code: '.GT'}, ...advances], regime);
    assert.equal(plan.ok, true, regime);
    assert.equal(plan.turn, 8);
    assert.equal(plan.position, 7);
  }
});
