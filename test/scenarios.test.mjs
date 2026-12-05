import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findChart} from '../src/channel.mjs';
import {move, replay} from '../src/voyage.mjs';
import {assess} from '../src/orders.mjs';
import {buildEvidence} from '../src/evidence.mjs';
import {encode, decode} from '../src/history.mjs';
import {
  expressPlan, sealedPlan, expressToBeat5, pilotCommand,
  expressTrial, sealedTrial, pilotTrial, benchState,
} from '../src/scenarios.mjs';

const sill = findChart('sill');
const findEntry = (state, beat) => state.history.find(entry => entry.turn === beat);

test('EXPRESS script: four forwards then beat-5 combined CW Head+advance clears the shallow sill at draft 2', () => {
  const {state, verdict} = expressTrial();
  assert.equal(verdict.state, 'accepted');
  assert.equal(state.history.length, 7);
  assert.deepEqual(state.history.map(e => e.turn), [1, 2, 3, 4, 5, 6, 7]);

  const b5 = findEntry(state, 5);
  assert.equal(b5.action.type, 'combo');
  assert.equal(b5.action.delta, +1);
  assert.equal(b5.cw, +1);
  assert.equal(b5.position, 5);
  // Stern segment is the first section, offset -1 -> station 5-1 = x4.
  const stern = b5.checks[0];
  assert.equal(stern.region, 'Stern');
  assert.equal(stern.station, 4);
  assert.equal(stern.water.kind, 'sill');
  assert.equal(stern.water.tide, 1);
  assert.equal(stern.water.depth, 2.25);
  assert.equal(stern.draft, 2);
  assert.equal(stern.reason, '');
  assert.equal(stern.top, 2.25);
  assert.ok(stern.water.depth - stern.draft > 0);
  // Mid and Bow of beat 5 are at x5/x6 in open channel and also trim level.
  assert.deepEqual(b5.checks.map(p => p.draft), [2, 2, 2]);

  // The same heavy stern with CW still at Mid would draw 2.5 and be blocked.
  const atBeat4 = replay(sill, expressToBeat5.slice(0, 4), benchState());
  const blocked = move(sill, atBeat4, {type: 'advance'});
  assert.equal(blocked.accepted, false);
  assert.equal(blocked.state, atBeat4);
  assert.match(blocked.reason, /Stern at 4: not enough depth/);
  assert.equal(blocked.proposed.cw, 0);
  assert.equal(blocked.proposed.turn, 5);
  assert.equal(blocked.checks[0].draft, 2.5);
  assert.equal(blocked.checks[0].water.depth, 2.25);
});

test('EXPRESS beat 6 is the second combined move Head->Mid + advance and beat 7 docks with CW Mid', () => {
  const {state} = expressTrial();
  const b6 = findEntry(state, 6);
  assert.equal(b6.action.type, 'combo');
  assert.equal(b6.action.delta, -1);
  assert.equal(b6.cw, 0);
  assert.equal(b6.position, 6);
  assert.deepEqual(b6.checks.map(p => p.station), [5, 6, 7]);
  assert.deepEqual(b6.checks.map(p => p.draft), [2.5, 2, 1.5]);
  const b7 = findEntry(state, 7);
  assert.equal(b7.action.type, 'advance');
  assert.equal(b7.position, 7);
  assert.equal(state.position, sill.berth);
  assert.equal(state.cw, 0);
  assert.equal(state.load, 'G.T');
  // Both cargo pieces kept their true slots on every beat.
  for (const entry of state.history) assert.equal(entry.load, 'G.T');
});

test('REQUESTED PILOT: after express beat 5 an in-place Head->Mid shift at proposed beat 6 is rolled back', () => {
  const {atBeat5, result} = pilotTrial();
  assert.equal(atBeat5.turn, 5);
  assert.equal(atBeat5.position, 5);
  assert.equal(atBeat5.cw, +1);
  assert.equal(atBeat5.history.length, 5);

  assert.equal(result.accepted, false);
  assert.equal(result.state, atBeat5, 'failure must keep the exact previous state');
  assert.equal(result.proposed.turn, 6);
  assert.equal(result.proposed.position, 5, 'shift-only does not advance');
  assert.equal(result.proposed.cw, 0, 'the proposal puts CW back to Mid');
  assert.match(result.reason, /Stern at 4: not enough depth/);
  const stern = result.checks[0];
  assert.equal(stern.station, 4);
  assert.equal(stern.water.tide, 2, 'turn 6 is shallow phase 2');
  assert.equal(stern.water.depth, 2.25);
  assert.equal(stern.draft, 2.5, 'heavy stern back to its raw trim');
  assert.ok(stern.draft > stern.water.depth);

  // Nothing was appended: the rolled-back pilot is not a beat or crossing.
  assert.equal(atBeat5.history.length, 5);
  assert.ok(!atBeat5.history.some(e => e.turn === 6));

  // The original plan still runs from the held state: combined beat 6 then beat 7.
  const beat6 = move(sill, atBeat5, expressPlan[5]);
  assert.equal(beat6.accepted, true);
  assert.equal(beat6.state.turn, 6);
  assert.equal(beat6.state.position, 6);
  assert.equal(beat6.state.cw, 0);
  const beat7 = move(sill, beat6.state, expressPlan[6]);
  assert.equal(beat7.accepted, true);
  const verdict = assess(sill, beat7.state, 'express');
  assert.equal(verdict.state, 'accepted');
});

test('SEALED script: wait twice then seven steps; heavy stern crosses x4 on beat 7 in deep tide; beat 9 ashore', () => {
  const {state, verdict} = sealedTrial();
  assert.equal(verdict.state, 'accepted');
  assert.deepEqual(state.history.slice(0, 2).map(e => [e.turn, e.action.type, e.position]),
    [[1, 'wait', 0], [2, 'wait', 0]]);
  assert.deepEqual(state.history.slice(2).map(e => e.action.type),
    Array(7).fill('advance'));
  assert.equal(state.turn, 9);
  assert.equal(state.position, 7);
  assert.equal(state.cw, 0);
  for (const entry of state.history) {
    assert.equal(entry.load, 'G.T');
    assert.notEqual(entry.action.type, 'shift');
    assert.notEqual(entry.action.type, 'combo');
  }
  const b7 = findEntry(state, 7);
  assert.equal(b7.position, 5);
  const stern = b7.checks[0];
  assert.equal(stern.station, 4);
  assert.equal(stern.water.kind, 'sill');
  assert.equal(stern.water.tide, 3, 'beat 7 is the deep tide phase');
  assert.equal(stern.water.depth, 2.75);
  assert.equal(stern.draft, 2.5);
  assert.equal(stern.reason, '');
  assert.ok(stern.water.depth - stern.draft === 0.25);
});

test('the seven-beat express script cannot be handed to the sealed receipt and vice versa', () => {
  const express = expressTrial().state;
  const sealed = sealedTrial().state;

  const asSealed = assess(sill, express, 'sealed');
  assert.equal(asSealed.state, 'refused');
  assert.match(asSealed.message, /sealed rail forbids moving the counterweight; 2 shift\(s\) were recorded/i);
  const railDim = asSealed.dimensions.find(d => d.key === 'railLock');
  assert.equal(railDim.ok, false);

  const asExpress = assess(sill, sealed, 'express');
  assert.equal(asExpress.state, 'refused');
  assert.match(asExpress.message, /Turn 9 exceeds the limit of 7/);
  const deadlineDim = asExpress.dimensions.find(d => d.key === 'deadline');
  assert.equal(deadlineDim.ok, false);

  // The same true trajectories verify cleanly under their own receipts.
  assert.equal(assess(sill, express, 'express').state, 'accepted');
  assert.equal(assess(sill, sealed, 'sealed').state, 'accepted');
});

test('evidence packet records actions, per-beat CW, three segment positions/burdens and crossing proof', () => {
  const {state} = expressTrial();
  const pilot = pilotTrial().result;
  const attempts = [{
    id: 1, cmd: pilotCommand, heldTurn: 5,
    proposed: pilot.proposed, reason: pilot.reason, checks: pilot.checks,
  }];
  const packet = buildEvidence(sill, state, 'express', attempts);
  assert.equal(packet.format, 'trim-dock-trial-evidence/2');
  assert.equal(packet.walkedActions.length, 7);
  assert.equal(packet.beats.length, 7);
  assert.deepEqual(packet.finalPose.trueSlots, {Stern: 'G', Midship: '.', Bow: 'T'});
  assert.equal(packet.finalPose.counterweightNotch, 'Midship');

  const beat5 = packet.beats.find(b => b.beat === 5);
  assert.equal(beat5.counterweight.distance, 1);
  assert.equal(beat5.threeSegments[0].actualStation, 4);
  assert.equal(beat5.threeSegments[0].actualBurdenDraft, 2);
  const keyCrossing = packet.crossingEvidence.find(c => c.beat === 5 && c.region === 'Stern');
  assert.ok(keyCrossing);
  assert.equal(keyCrossing.cleared, true);
  assert.equal(keyCrossing.depthLimit, 2.25);
  assert.equal(keyCrossing.actualDraft, 2);

  assert.equal(packet.rolledBackPilots.length, 1);
  assert.equal(packet.rolledBackPilots[0].crossed, false);
  assert.equal(packet.rolledBackPilots[0].accepted, false);
  assert.match(packet.rolledBackPilots[0].refusal, /Stern at 4/);
  // The rolled-back pilot must not appear as a beat or crossing.
  assert.equal(packet.beats.length, 7);
  assert.ok(!packet.crossingEvidence.some(c => c.beat === 6 && c.region === 'Stern' && c.tidePhase === 2 && c.cleared));

  // Everything is JSON-serializable for the download.
  const text = JSON.stringify(packet);
  assert.ok(text.includes('"trim-dock-trial-evidence/2"'));
});

test('save/reopen round trips the G.T manifest and the combined commands', () => {
  const {state, verdict} = expressTrial();
  const restored = decode(encode(sill, state, 'express'));
  assert.equal(restored.state.turn, 7);
  assert.equal(restored.state.load, 'G.T');
  assert.equal(restored.state.cw, 0);
  assert.deepEqual(restored.state.history.map(e => e.action), expressPlan.map(a => ({...a})));
  assert.equal(assess(sill, restored.state, 'express').state, verdict.state);
});
