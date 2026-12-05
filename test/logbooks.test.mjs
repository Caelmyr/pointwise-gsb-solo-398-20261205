import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findChart} from '../src/channel.mjs';
import {replay, move} from '../src/voyage.mjs';
import {decode} from '../src/history.mjs';
import {assess} from '../src/orders.mjs';
import {
  gaugeReadings, centreEntries, buildDossier, auditGauge, reconstruct,
  handoff, recordNeeded, supplyPage, commitReconstruction,
} from '../src/logbooks.mjs';

const sill = findChart('sill');
const advance = {type: 'advance'};
const wait = {type: 'wait'};
const loadGT = {type: 'load', code: 'G.T'};
const voyage = (first, second) => replay(sill, [first, second, ...Array.from({length: 7}, () => advance)]);
const dossier = () => buildDossier(sill, voyage(loadGT, wait), 1);

test('the shore book notes Bow, Midship and Stern each at the station its own hull occupied', () => {
  const readings = gaugeReadings(sill, voyage(loadGT, wait));
  assert.deepEqual(readings.map(entry => [entry.turn, entry.region, entry.station, entry.tide]),
    [[5, 'Bow', 4, 1], [6, 'Midship', 4, 2], [7, 'Stern', 4, 3]]);
  assert.deepEqual(readings.map(entry => entry.depth), [2.25, 2.25, 2.75]);
});

test('the centre book keeps every page except the single torn pre-departure page', () => {
  const pages = centreEntries(sill, voyage(loadGT, wait), 1);
  assert.equal(pages.length, 8);
  assert.equal(pages[0].turn, 2);
  assert.deepEqual(pages[0], {turn: 2, centre: 0, load: 'G.T'});
  assert.deepEqual(pages.at(-1), {turn: 9, centre: 7, load: 'G.T'});
});

test('LOGBOOK-01 both action prefixes reconcile the same two books', () => {
  const result = reconstruct(sill, dossier());
  assert.equal(result.status, 'ambiguous');
  assert.equal(result.candidates.length, 2);
  assert.deepEqual(result.candidates.map(candidate => candidate.prefix),
    [[loadGT, wait], [wait, loadGT]]);
  assert.deepEqual(result.candidates.map(candidate => candidate.actions.slice(2)),
    [Array.from({length: 7}, () => advance), Array.from({length: 7}, () => advance)]);
});

test('the two hypotheses are the same physical voyage from the surviving second turn on', () => {
  const [a, b] = reconstruct(sill, dossier()).candidates;
  assert.deepEqual(a.centreLog, b.centreLog);
  assert.equal(a.finalTurn, 9);
  assert.equal(a.finalCentre, 7);
  assert.equal(a.load, 'G.T');
});

test('no hypothesis moves the gear after leaving the loading dock', () => {
  const {candidates} = reconstruct(sill, dossier());
  for (const candidate of candidates) {
    const full = replay(sill, candidate.actions);
    const loading = full.history.filter(entry => entry.action.type === 'load');
    assert.ok(loading.every(entry => entry.position === sill.start));
    const underway = replay(sill, candidate.actions.slice(0, 3));
    assert.equal(underway.position, 1);
    const atSea = move(sill, underway, loadGT);
    assert.equal(atSea.accepted, false);
    assert.match(atSea.reason, /gear cannot be moved after leaving/);
  }
});

test('LOGBOOK-02 a tide phase that contradicts the real tide rejects the shore entry', () => {
  const books = dossier();
  const tampered = {...books, gauge: books.gauge.map(entry => entry.turn === 7 ? {...entry, tide: 1} : entry)};
  const result = reconstruct(sill, tampered);
  assert.equal(result.status, 'contradiction');
  assert.equal(result.candidates.length, 0);
  assert.match(result.reason, /incompatible with the real tide 3/);
});

test('LOGBOOK-03 a gauged depth incompatible with the real tide phase rejects the entry', () => {
  const books = dossier();
  const tampered = {...books, gauge: books.gauge.map(entry => entry.turn === 7 ? {...entry, depth: 2.25} : entry)};
  const result = reconstruct(sill, tampered);
  assert.equal(result.status, 'contradiction');
  assert.match(result.reason, /real tide 3/);
  assert.equal(auditGauge(sill, tampered.gauge.find(entry => entry.turn === 7), 'G.T'), result.reason);
});

test('a forged draft against the actual loaded trim and a wrong own-station are both refused', () => {
  assert.match(auditGauge(sill, {turn: 7, region: 'Stern', station: 4, tide: 3, depth: 2.75, draft: 1.5}, 'G.T'),
    /does not match the actual G\.T draft 2.5/);
  assert.match(auditGauge(sill, {turn: 7, region: 'Stern', station: 5, tide: 3, depth: 4, draft: 2.5}, 'G.T'),
    /station 5 has no shore gauge/);
});

test('LOGBOOK-04 the handoff confirms only facts shared by every surviving hypothesis', () => {
  const result = reconstruct(sill, dossier());
  const hand = handoff(result);
  assert.equal(hand.confirmed.load, 'G.T');
  assert.equal(hand.confirmed.finalCentre, 7);
  assert.equal(hand.confirmed.finalTurn, 9);
  assert.match(hand.note, /not history/);
});

test('LOGBOOK-05 one extra real-ship record resolves which prefix happened', () => {
  const books = dossier();
  const needed = recordNeeded(reconstruct(sill, books));
  assert.deepEqual(needed, {book: 'centre', turn: 1, fields: ['centre', 'load'],
    question: 'Confirm the centre book page for turn 1: the load code on board at the loading dock.'});
  const recovered = supplyPage(sill, books, {turn: 1, centre: 0, load: 'T.G'});
  assert.equal(recovered.status, 'recovered');
  assert.equal(recovered.candidates.length, 1);
  assert.deepEqual(recovered.candidates[0].actions.slice(0, 2), [wait, loadGT]);
  assert.equal(recordNeeded(recovered), null);
});

test('LOGBOOK-06 an ambiguous reconstruction can never be committed as official history', () => {
  assert.throws(() => commitReconstruction(sill, reconstruct(sill, dossier()), 'aft'), /unambiguous/);
  const packet = commitReconstruction(sill, supplyPage(sill, dossier(), {turn: 1, centre: 0, load: 'T.G'}), 'aft');
  const reopened = decode(packet);
  assert.equal(reopened.order, 'aft');
  assert.deepEqual(reopened.state.history.map(entry => entry.action),
    [wait, loadGT, ...Array.from({length: 7}, () => advance)]);
});

test('the reconstructed official voyage still passes the stern handoff order', () => {
  const packet = commitReconstruction(sill, supplyPage(sill, dossier(), {turn: 1, centre: 0, load: 'T.G'}), 'aft');
  assert.equal(assess(sill, decode(packet).state, 'aft').state, 'accepted');
});

test('a torn page outside the logged voyage and malformed books are rejected up front', () => {
  assert.throws(() => buildDossier(sill, voyage(loadGT, wait), 11), /torn page/);
  assert.throws(() => reconstruct(sill, {...dossier(), missingTurn: 2.5}), /whole turns/);
  assert.throws(() => reconstruct(sill, {...dossier(), chart: 'arch'}), /different chart/);
  assert.throws(() => supplyPage(sill, dossier(), {turn: 2, centre: 0, load: 'G.T'}), /torn centre-book page/);
});

test('a complete centre book with no torn page reconstructs the one logged sequence', () => {
  const full = {...dossier(), missingTurn: null, centre: centreEntries(sill, voyage(loadGT, wait))};
  const result = reconstruct(sill, full);
  assert.equal(result.status, 'recovered');
  assert.deepEqual(result.candidates[0].actions, [loadGT, wait, ...Array.from({length: 7}, () => advance)]);
  assert.deepEqual(result.candidates[0].prefix, []);
  assert.deepEqual(result.facts.centreLog.map(page => page.turn), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('an unlogged cargo arrangement cannot be smuggled in through the missing page', () => {
  const result = reconstruct(sill, dossier());
  const codes = new Set(result.candidates.flatMap(candidate => candidate.actions.map(action => action.code)).filter(Boolean));
  assert.deepEqual([...codes].sort(), ['G.T']);
});

test('a shore entry beyond the last centre page cannot be guessed into a load', () => {
  const books = dossier();
  const truncated = {...books, centre: books.centre.filter(page => page.turn < 7)};
  const result = reconstruct(sill, truncated);
  assert.equal(result.status, 'contradiction');
  assert.match(result.reason, /centre book/);
});

test('the recovery never invents a route beyond the last surviving page', () => {
  const result = reconstruct(sill, dossier());
  assert.ok(result.candidates.every(candidate => candidate.actions.length === 9));
});
