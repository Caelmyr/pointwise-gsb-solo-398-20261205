import {test} from 'node:test';
import assert from 'node:assert/strict';
import {atBerth, replay, move} from '../src/voyage.mjs';
import {findChart} from '../src/channel.mjs';
import {sealedPacket, openPacket, packetSource, DEEP_READING, SHALLOW_READING} from '../src/seal.mjs';
import {
  tickets, adoptTicket, validateTicket, checkAction, expectedNext,
  revalidate, handoff, earlyClockGrounding,
} from '../src/duty.mjs';

const sill = findChart('sill');
const arch = findChart('arch');
const advance = {type: 'advance'};

test('the centered ticket is committable while the original packet stays sealed', () => {
  const state = atBerth(sill);
  const permit = adoptTicket(sill, state, sealedPacket(), 'centered');
  assert.equal(permit.valid, true);
  assert.equal(permit.load, '.GT');
  assert.equal(permit.deadline, 8);
  assert.equal(permit.slot, 1);
  assert.equal(permit.packetStatus, 'sealed');
  assert.deepEqual(expectedNext(permit, state), {type: 'load', code: '.GT'});
});

test('the express ticket cannot be committed on a sealed packet and does not open it', () => {
  const packet = sealedPacket();
  assert.throws(() => adoptTicket(sill, atBerth(sill), packet, 'express'), /still sealed/);
  assert.equal(packet.status, 'sealed');
  const verdict = validateTicket(sill, atBerth(sill), packet, 'express');
  assert.equal(verdict.ok, false);
  assert.match(verdict.errors.join(' '), /must open it once, by hand/);
});

test('an actual 2.75 opening commits the express ticket and the straight plan arrives on turn 7', () => {
  const packet = openPacket(sealedPacket(), {turn: 0, reading: DEEP_READING, source: packetSource});
  const permit = adoptTicket(sill, atBerth(sill), packet, 'express');
  assert.equal(permit.clock, 'standard');
  const state = replay(sill, Array(7).fill(advance));
  const result = handoff(sill, state, packet, revalidate(sill, state, packet, permit));
  assert.equal(result.state, 'accepted');
  assert.equal(result.checks.gearSlot, 2);
  assert.equal(result.checks.packetStillSealed, false);
});

test('an actual 2.25 opening refuses the fast ticket because the bow grounds at turn 3', () => {
  const packet = openPacket(sealedPacket(), {turn: 0, reading: SHALLOW_READING, source: packetSource});
  assert.throws(() => adoptTicket(sill, atBerth(sill), packet, 'express'), /2\.25/);
  const grounding = earlyClockGrounding(sill);
  assert.equal(grounding.ok, false);
  assert.equal(grounding.turn, 3);
  assert.equal(grounding.strike.region, 'Bow');
  assert.equal(grounding.position, 2);
});

test('the centered ticket forces the in-berth reload and then straight advances', () => {
  const packet = sealedPacket();
  const permit = adoptTicket(sill, atBerth(sill), packet, 'centered');
  let state = atBerth(sill);
  // Sailing before the reload is refused.
  assert.equal(checkAction(permit, state, advance).ok, false);
  const loaded = move(sill, state, {type: 'load', code: '.GT'});
  assert.equal(loaded.accepted, true);
  state = loaded.state;
  // Waiting is not part of the straight ticket.
  assert.equal(checkAction(revalidate(sill, state, packet, permit), state, {type: 'wait'}).ok, false);
  for (let i = 0; i < 7; i += 1) {
    const gate = checkAction(permit, state, advance);
    assert.equal(gate.ok, true);
    const r = move(sill, state, advance);
    assert.equal(r.accepted, true, r.reason);
    state = r.state;
  }
  const valid = revalidate(sill, state, packet, permit);
  assert.equal(valid.valid, true);
  const result = handoff(sill, state, packet, valid);
  assert.equal(result.state, 'accepted');
  assert.equal(state.turn, 8);
  assert.equal(result.checks.gearSlot, 1);
  assert.equal(result.checks.packetStillSealed, true);
});

test('a wait or a changed slot invalidates the committed ticket', () => {
  const packet = sealedPacket();
  const permit = adoptTicket(sill, atBerth(sill), packet, 'centered');
  const loaded = replay(sill, [{type: 'load', code: '.GT'}, advance]);
  const waited = move(sill, loaded, {type: 'wait'});
  assert.equal(waited.accepted, true);
  const checked = revalidate(sill, waited.state, packet, permit);
  assert.equal(checked.valid, false);
  assert.match(checked.invalidReason, /wait/);
  assert.equal(handoff(sill, waited.state, packet, checked).state, 'refused');
});

test('tickets belong only to the original Low Sill route', () => {
  assert.throws(() => adoptTicket(arch, atBerth(arch), sealedPacket(), 'centered'), /Low Sill/);
});

test('no ticket can be adopted after the boat has left the berth or used a beat', () => {
  const underway = replay(sill, [advance]);
  assert.throws(() => adoptTicket(sill, underway, sealedPacket(), 'centered'), /untouched loading berth/);
});

test('sailing the other centered layout changes the committed load and invalidates the ticket', () => {
  const packet = sealedPacket();
  const permit = adoptTicket(sill, atBerth(sill), packet, 'centered');
  // TG. also keeps the gear case in slot 1, but it is not the committed .GT load.
  const state = replay(sill, [{type: 'load', code: 'TG.'}, ...Array(7).fill(advance)]);
  const checked = revalidate(sill, state, packet, permit);
  assert.equal(checked.valid, false);
  assert.match(checked.invalidReason, /cargo slot/);
  const result = handoff(sill, state, packet, checked);
  assert.equal(result.state, 'refused');
  assert.equal(result.checks.gearSlot, 1);
  assert.equal(result.checks.packetStillSealed, true);
});

test('the retained actual reading is required for an express permit to stay valid', () => {
  const packet = openPacket(sealedPacket(), {turn: 0, reading: DEEP_READING, source: packetSource});
  const permit = adoptTicket(sill, atBerth(sill), packet, 'express');
  const state = replay(sill, Array(4).fill(advance));
  assert.equal(revalidate(sill, state, packet, permit).valid, true);
  // A sealed packet cannot support an express commitment made from a real reading.
  assert.equal(revalidate(sill, state, sealedPacket(), permit).valid, false);
});
