import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  encode, decode, encodeDuty, decodeDuty, trackCsv, shiftFile,
} from '../src/history.mjs';
import {atBerth, replay, move} from '../src/voyage.mjs';
import {findChart} from '../src/channel.mjs';
import {assess} from '../src/orders.mjs';
import {sealedPacket, openPacket, packetSource, DEEP_READING} from '../src/seal.mjs';
import {adoptTicket, revalidate} from '../src/duty.mjs';

const chart = findChart('sill');
const advance = {type: 'advance'};
const moves = Array.from({length: 7}, () => advance);

test('the v1 session still round trips unchanged', () => {
  const s = replay(chart, moves.slice(0, 3));
  const reopened = decode(encode(chart, s, 'express'));
  assert.deepEqual(reopened.state, s);
  assert.equal(reopened.packet.status, 'sealed');
  assert.equal(reopened.permit, null);
});

test('a v2 shift keeps the sealed packet and the centered ticket through reopen', () => {
  const permit = adoptTicket(chart, atBerth(chart), sealedPacket(), 'centered');
  const state = replay(chart, [{type: 'load', code: '.GT'}, ...moves]);
  const live = revalidate(chart, state, sealedPacket(), permit);
  const text = encodeDuty(chart, state, 'standard', sealedPacket(), live);
  const reopened = decodeDuty(text);
  assert.equal(reopened.state.turn, 8);
  assert.equal(reopened.state.load, '.GT');
  assert.equal(reopened.packet.status, 'sealed');
  assert.equal(reopened.permit.valid, true);
  assert.equal(reopened.permit.ticketId, 'centered');
});

test('an actual opened reading is reconstructed and never replaced by a placeholder', () => {
  const packet = openPacket(sealedPacket(), {turn: 0, reading: DEEP_READING, source: packetSource});
  const permit = adoptTicket(chart, atBerth(chart), packet, 'express');
  const state = replay(chart, moves);
  const text = encodeDuty(chart, state, 'express', packet, revalidate(chart, state, packet, permit));
  const reopened = decodeDuty(text);
  assert.equal(reopened.packet.status, 'read');
  assert.equal(reopened.packet.reading, 2.75);
  assert.equal(reopened.packet.clock, 'standard');
  assert.equal(reopened.permit.valid, true);
});

test('a permit that no longer matches the real reopened boat comes back invalid', () => {
  const permit = adoptTicket(chart, atBerth(chart), sealedPacket(), 'centered');
  const state = replay(chart, [{type: 'load', code: '.GT'}, ...moves]);
  // Tamper with the saved load: the boat really carries TG. instead of the
  // committed .GT. The stored permit is re-derived against reality, not trusted.
  const saved = JSON.parse(encodeDuty(chart, state, 'standard', sealedPacket(), permit));
  saved.commands[0] = {type: 'load', code: 'TG.'};
  const reopened = decodeDuty(JSON.stringify(saved));
  assert.equal(reopened.state.load, 'TG.');
  assert.equal(reopened.permit.valid, false);
  assert.match(reopened.permit.invalidReason, /cargo slot/);
});

test('a saved non-actual reading is rejected rather than turned into a fact', () => {
  const text = JSON.stringify({
    version: 2, chart: 'sill', order: 'express', commands: [],
    packet: {status: 'read', reading: 2.5, openedAtTurn: 0}, permit: null,
  });
  assert.throws(() => decodeDuty(text), /actual 2.75 or 2.25/);
});

test('the CSV carries every actual three-section row for the beats sailed', () => {
  const state = replay(chart, moves);
  const csv = trackCsv(chart, state);
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 1 + 7 * 3);
  assert.match(lines[0], /turn,action,center_position,tide_phase,section,station,draft,water_depth,cargo_top,ceiling,check/);
  // Turn 3 bow at station 4 really crossed the deep 2.75 sill.
  assert.match(csv, /"3","advance","3","3","Bow","4","2.5","2.75"/);
  // Turn 5 stern at station 4 crossed the shallow 2.25 sill.
  assert.match(csv, /"5","advance","5","1","Stern","4","1.5","2.25"/);
});

test('the shift file records provenance and the actual whole-boat state', () => {
  const packet = sealedPacket();
  const permit = adoptTicket(chart, atBerth(chart), packet, 'centered');
  const state = replay(chart, [{type: 'load', code: '.GT'}, ...moves]);
  const file = JSON.parse(shiftFile(chart, state, 'standard', packet, revalidate(chart, state, packet, permit)));
  assert.equal(file.version, 2);
  assert.equal(file.actualTurn, 8);
  assert.equal(file.actualLoad, '.GT');
  assert.equal(file.packet.status, 'sealed');
  assert.match(file.packet.sourceWindow, /station 4/);
  assert.equal(file.permit.ticketId, 'centered');
});
