import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  sealedPacket, openPacket, actualReading, packetSource,
  DEEP_READING, SHALLOW_READING, STANDARD_CLOCK, EARLY_CLOCK,
} from '../src/seal.mjs';

test('a fresh packet is sealed with no actual reading', () => {
  const packet = sealedPacket();
  assert.equal(packet.status, 'sealed');
  assert.equal(actualReading(packet), null);
});

test('opening once records the actual reading and never consumes a boat turn', () => {
  const packet = openPacket(sealedPacket(), {turn: 0, reading: DEEP_READING, source: packetSource});
  assert.equal(packet.status, 'read');
  assert.equal(packet.reading, 2.75);
  assert.equal(packet.clock, STANDARD_CLOCK);
  assert.equal(packet.openedAtTurn, 0);
  assert.equal(packet.consumedBoatTurn, false);
  assert.equal(actualReading(packet), 2.75);
});

test('the shallow reading proves the one-beat-early clock', () => {
  const packet = openPacket(sealedPacket(), {turn: 2, reading: SHALLOW_READING, source: packetSource});
  assert.equal(packet.clock, EARLY_CLOCK);
  assert.equal(packet.openedAtTurn, 2);
});

test('a read packet cannot be opened again or handed over unopened', () => {
  const read = openPacket(sealedPacket(), {turn: 0, reading: DEEP_READING, source: packetSource});
  assert.throws(() => openPacket(read, {turn: 1, reading: SHALLOW_READING, source: packetSource}), /already been read/);
  assert.equal(read.status, 'read');
});

test('opening does not accept a forecast or an unselected reading', () => {
  assert.throws(() => openPacket(sealedPacket(), {turn: 0, reading: 2.5, source: packetSource}), /actual tide-table reading/);
});

test('a foreign packet or wrong station and turn registration is refused', () => {
  assert.throws(() => openPacket(sealedPacket(), {turn: 0, reading: DEEP_READING, source: {...packetSource, station: 5}}), /Foreign/);
  assert.throws(() => openPacket(sealedPacket(), {turn: 0, reading: DEEP_READING, source: {...packetSource, recordTurn: 4}}), /Foreign/);
  assert.throws(() => openPacket(sealedPacket(), {turn: 0, reading: DEEP_READING, source: {...packetSource, route: 'arch'}}), /Foreign/);
});
