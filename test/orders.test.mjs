import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assess} from '../src/orders.mjs';
import {replay} from '../src/voyage.mjs';
import {findChart} from '../src/channel.mjs';
import {expressTrial, sealedTrial, expressPlan, sealedPlan, benchState} from '../src/scenarios.mjs';

const sill = findChart('sill'), arch = findChart('arch');
const advance = {type:'advance'};
const advances = Array.from({length:7},()=>advance);
// The seeded teaching load T.G (heavy bow), seven plain advances.
const bow = replay(sill, advances);
// Legacy stern-handoff fixture: explicit G.T load turn, one wait, seven steps.
const stern = replay(sill,[{type:'load',code:'G.T'},{type:'wait'},...advances]);

test('new express receipt accepts the canonical seven-beat counterweight plan', () => {
  const {state, verdict} = expressTrial();
  assert.equal(verdict.state, 'accepted');
  assert.equal(state.turn, 7);
  assert.equal(state.position, 7);
  assert.equal(state.load, 'G.T');
  assert.equal(state.cw, 0);
  assert.equal(verdict.counts.combos, 2);
  assert.deepEqual(verdict.dimensions.map(d => [d.key, d.ok]), [
    ['arrival', true], ['deadline', true], ['aftCargo', true],
    ['cwEnd', true], ['combos', true],
  ]);
});

test('new sealed-rail receipt accepts the nine-beat wait-plus-seven-steps plan', () => {
  const {state, verdict} = sealedTrial();
  assert.equal(verdict.state, 'accepted');
  assert.equal(state.turn, 9);
  assert.equal(state.position, 7);
  assert.equal(state.cw, 0);
  assert.equal(verdict.counts.combos, 0);
  assert.equal(verdict.counts.cwMoves, 0);
  assert.deepEqual(verdict.dimensions.map(d => [d.key, d.ok]), [
    ['arrival', true], ['deadline', true], ['aftCargo', true],
    ['cwEnd', true], ['combos', true], ['railLock', true],
  ]);
});

test('TRAP-06 handoff accepts actual heavy cargo aft at turn nine under the legacy aft order', () => {
  assert.equal(assess(sill, stern, 'aft').state, 'accepted');
  assert.match(assess(sill, stern, 'express').message, /Turn 9/);
  assert.equal(assess(sill, stern, 'express').state, 'refused');
});

test('the old seven plain advances with heavy bow reach the pier but fail the new aft-cargo receipt', () => {
  const verdict = assess(sill, bow, 'express');
  assert.equal(verdict.state, 'refused');
  assert.match(verdict.message, /stern handoff slot/);
  assert.equal(assess(sill, bow, 'aft').state, 'refused');
  assert.match(assess(sill, bow, 'aft').message, /stern handoff slot/);
});

test('departing and incomplete plans stay underway', () => {
  const mid = replay(sill, expressPlan.slice(0, 4), benchState());
  assert.equal(assess(sill, mid, 'express').state, 'underway');
  assert.equal(assess(sill, replay(sill, advances.slice(0,6)), 'express').state, 'underway');
});

test('low arch delivery after fixing the load can still meet the standard time', () => {
  assert.equal(assess(arch, replay(arch,[{type:'load',code:'T.G'},...advances]),'standard').state,'accepted');
});

test('unknown orders and chart mismatches are rejected', () => {
  assert.throws(() => assess(sill, bow, 'nope'), /Unknown delivery order/);
  assert.throws(() => assess(arch, bow, 'express'), /differ/);
});
