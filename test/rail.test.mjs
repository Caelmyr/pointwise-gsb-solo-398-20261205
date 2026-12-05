import {test} from 'node:test';
import assert from 'node:assert/strict';
import {measure} from '../src/trim.mjs';
import {notches, stepCw, cwMoment, notchAt} from '../src/rail.mjs';
import {atBerth, move, replay} from '../src/voyage.mjs';
import {findChart} from '../src/channel.mjs';

const sill = findChart('sill');

test('rail has exactly Tail -1 / Mid 0 / Head +1 with factor two', () => {
  assert.deepEqual(notches.map(n => [n.id, n.distance]), [['tail', -1], ['mid', 0], ['head', 1]]);
  assert.deepEqual([-1, 0, 1].map(cwMoment), [-2, 0, 2]);
  assert.equal(notchAt(1).zh, '首档');
});

test('a shift is exactly one notch and never jumps two', () => {
  assert.equal(stepCw(0, +1), 1);
  assert.equal(stepCw(0, -1), -1);
  assert.equal(stepCw(1, -1), 0);
  assert.equal(stepCw(-1, +1), 0);
  assert.throws(() => stepCw(0, 2), /one notch/);
  assert.throws(() => stepCw(1, +1), /end notch/);
  assert.throws(() => stepCw(-1, -1), /end notch/);
});

test('counterweight position adds distance x 2 to the G.T cargo moment without changing total mass', () => {
  const mid = measure('G.T', 0);
  const head = measure('G.T', +1);
  const tail = measure('G.T', -1);
  assert.equal(mid.total, 4);
  assert.equal(head.total, 4);
  assert.equal(tail.total, 4);
  assert.equal(mid.cargoMoment, -2);
  assert.equal(mid.moment, -2);
  assert.equal(head.moment, 0);
  assert.equal(tail.moment, -4);
  assert.deepEqual(mid.sections.map(p => p.draft), [2.5, 2, 1.5]);
  // Head counterweight cancels the heavy-stern trim: every segment draws 2.
  assert.deepEqual(head.sections.map(p => p.draft), [2, 2, 2]);
  assert.deepEqual(head.sections.map(p => p.top), [2.25, 1, 1.5]);
  assert.deepEqual(tail.sections.map(p => p.draft), [3, 2, 1]);
});

test('legacy measure(code) calls keep the original no-rail numbers', () => {
  assert.deepEqual(measure('T.G').sections.map(p => p.draft), [1.5, 2, 2.5]);
  assert.equal(measure('TG.').sections[1].top, 2.25);
});

test('shift-only and combined commands move the rail one notch and consume one beat', () => {
  const start = atBerth(sill, {load: 'G.T', cw: 0});
  const shifted = move(sill, start, {type: 'shift', delta: +1});
  assert.equal(shifted.accepted, true);
  assert.equal(shifted.state.turn, 1);
  assert.equal(shifted.state.position, 0);
  assert.equal(shifted.state.cw, 1);
  assert.equal(shifted.state.history.length, 1);
  const combined = move(sill, shifted.state, {type: 'combo', delta: -1});
  assert.equal(combined.accepted, true);
  assert.equal(combined.state.turn, 2);
  assert.equal(combined.state.position, 1);
  assert.equal(combined.state.cw, 0);
  assert.equal(combined.entry.action.type, 'combo');
});

test('a two-notch command is refused and leaves the whole state untouched', () => {
  const start = atBerth(sill, {load: 'G.T', cw: 0});
  const result = move(sill, start, {type: 'shift', delta: 2});
  assert.equal(result.accepted, false);
  assert.equal(result.state, start);
  assert.match(result.reason, /one notch/);
  assert.equal(start.history.length, 0);
  const atHead = replay(sill, [{type: 'shift', delta: +1}], start);
  const jump = move(sill, atHead, {type: 'combo', delta: +1});
  assert.equal(jump.accepted, false);
  assert.match(jump.reason, /end notch/);
  assert.equal(jump.state.cw, 1);
});

test('the arch route has no rail and rejects rail commands', () => {
  const arch = findChart('arch');
  assert.equal(Boolean(arch.rail), false);
  const start = atBerth(arch);
  const result = move(arch, start, {type: 'shift', delta: +1});
  assert.equal(result.accepted, false);
  assert.match(result.reason, /no counterweight rail/);
});
