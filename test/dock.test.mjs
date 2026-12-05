import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  arrange, makeScenario, solve, buildTrack, buildFleet,
  enumerateSchedules, reverifyReservation, reasonMessage, notableChecks,
  PRESETS, SERVICE_TURNS, BACKUP_TURNS, MAIN_DOCK, BACKUP_POINT, advances,
} from '../src/dock.mjs';
import {findChart} from '../src/channel.mjs';
import {atBerth, replay} from '../src/voyage.mjs';

const sill = findChart('sill');
const arch = findChart('arch');
const seven = advances(7);

test('canonical sample puts BOTH real tracks at the same seventh global beat', () => {
  const result = arrange(PRESETS.sample7.controls);
  const tracks = result.tracks;
  const s = tracks.get('sill');
  const a = tracks.get('arch');
  assert.equal(s.ok, true);
  assert.equal(a.ok, true);
  assert.equal(s.chartId, 'sill');
  assert.equal(a.chartId, 'arch');
  assert.equal(s.startLoad, 'T.G'); // the Low Sill chart's own manifest
  assert.equal(a.startLoad, 'G.T'); // gear case moved to the stern slot
  assert.equal(s.arrivalLocal, 7);
  assert.equal(a.arrivalLocal, 7);
  assert.equal(s.arrivalGlobal, 7);
  assert.equal(a.arrivalGlobal, 7);
  assert.equal(s.state.history.length, 7);
  assert.equal(a.state.history.length, 7);
  // Each track is adjudicated by the unchanged per-beat engine: the exact traps
  // from the single-voyage suite occur on the expected global beats.
  const sillCrossings = notableChecks(s).map(r => [r.globalTurn, r.region, r.station, r.kind, r.depth, r.tide]);
  assert.deepEqual(sillCrossings.find(r => r[1] === 'Bow'), [3, 'Bow', 4, 'sill', 2.75, 3]);
  assert.deepEqual(sillCrossings.find(r => r[1] === 'Midship'), [4, 'Midship', 4, 'sill', 2.25, 0]);
  assert.deepEqual(sillCrossings.find(r => r[1] === 'Stern'), [5, 'Stern', 4, 'sill', 2.25, 1]);
  const archCrossings = notableChecks(a).map(r => [r.globalTurn, r.region, r.station, r.kind, r.top, r.ceiling]);
  assert.deepEqual(archCrossings.find(r => r[1] === 'Bow'), [4, 'Bow', 5, 'arch', 2, 2.1]);
  assert.deepEqual(archCrossings.find(r => r[1] === 'Midship'), [5, 'Midship', 5, 'arch', 1, 2.1]);
  assert.deepEqual(archCrossings.find(r => r[1] === 'Stern'), [6, 'Stern', 5, 'arch', 1.75, 2.1]);
});

test('canonical schedule serves the promise on the main dock and records the backup transfer', () => {
  const r = arrange({});
  assert.equal(SERVICE_TURNS, 2);
  assert.equal(BACKUP_TURNS, 2);
  assert.equal(r.allDelivered, true);
  assert.deepEqual(r.delivered, ['promise', 'stern']);
  const promise = r.outcomes.find(o => o.orderId === 'promise');
  const stern = r.outcomes.find(o => o.orderId === 'stern');
  assert.equal(promise.reservation.dock, MAIN_DOCK);
  assert.deepEqual([promise.reservation.start, promise.reservation.end], [7, 9]);
  assert.equal(promise.reservation.verification.verified, true);
  assert.equal(stern.reservation.dock, BACKUP_POINT);
  assert.deepEqual([stern.reservation.start, stern.reservation.end], [7, 9]);
  assert.equal(stern.slot.required, true);
  assert.equal(stern.slot.slot, 0);
  assert.equal(stern.slot.directReady, true);
  assert.equal(stern.slot.held, 'G');
  assert.equal(r.ledger.length, 1);
  const xfer = r.ledger[0];
  assert.match(xfer.id, /^XFER-01$/);
  assert.equal(xfer.orderId, 'stern');
  assert.equal(xfer.shipId, 'arch');
  assert.deepEqual([xfer.openedBeat, xfer.closedBeat], [7, 9]);
  assert.match(xfer.fromPoint, /main dock/);
  assert.match(xfer.toPoint, /Backup point/);
  assert.match(xfer.record, /XFER-01/);
});

test('loose commitments let the scheduler keep both orders on the main dock with explicit waiting', () => {
  const r = arrange({promiseDeadline: 12, sternDeadline: 12});
  assert.equal(r.allDelivered, true);
  assert.equal(r.ledger.length, 0);
  const byId = Object.fromEntries(r.outcomes.map(o => [o.orderId, o.reservation]));
  assert.equal(byId.promise.dock, MAIN_DOCK);
  assert.deepEqual([byId.promise.start, byId.promise.end], [7, 9]);
  assert.equal(byId.promise.waitBeats, 0);
  assert.equal(byId.stern.dock, MAIN_DOCK);
  assert.deepEqual([byId.stern.start, byId.stern.end], [9, 11]);
  assert.equal(byId.stern.waitBeats, 2); // the Arch ship waits for the two-beat promise receipt
  assert.equal(byId.stern.queuedAfter, 'promise');
  // The reversed priority was enumerated and is visible among candidates.
  const reversed = r.candidates.find(c => c.mainPriority.join(',') === 'stern,promise');
  assert.ok(reversed);
  const p = reversed.reservations.find(x => x.orderId === 'promise');
  assert.deepEqual([p.start, p.end], [9, 11]);
});

test('blocking the backup point leaves only the commitment order deliverable with a capacity reason', () => {
  const r = arrange(PRESETS.blockBackup.controls);
  assert.deepEqual(r.delivered, ['promise']);
  assert.deepEqual(r.undelivered, ['stern']);
  assert.equal(r.ledger.length, 0);
  assert.ok(r.candidates.every(c => c.reservations.every(x => x.dock === MAIN_DOCK)));
  const stern = r.outcomes.find(o => o.orderId === 'stern');
  assert.equal(stern.called, true); // the Arch ship really did berth on beat 7
  assert.equal(stern.arrivalBeat, 7);
  assert.equal(stern.delivered, false);
  assert.equal(stern.status, 'deadline-miss');
  assert.deepEqual([stern.reservation.start, stern.reservation.end], [9, 11]);
  assert.equal(stern.reservation.waitBeats, 2);
  assert.equal(stern.reservation.queuedAfter, 'promise');
  assert.ok(stern.reasons.some(x => x.code === 'deadline-miss'));
  assert.match(reasonMessage(stern.reasons[0], 'en'), /beats 9–11.*commitment beat 10/);
  assert.match(reasonMessage(stern.reasons[0], 'zh'), /第 9–11 拍.*第 10 拍/);
  const diag = r.diagnoses.find(d => d.orderId === 'stern');
  assert.equal(diag.called, true);
});

test('shortening the promise makes the commitment impossible and the slot-ready order takes the main dock', () => {
  for (const deadline of [8, 7]) {
    const r = arrange({promiseDeadline: deadline});
    assert.deepEqual(r.delivered, ['stern'], `deadline ${deadline}`);
    const promise = r.outcomes.find(o => o.orderId === 'promise');
    assert.equal(promise.called, true);
    assert.equal(promise.delivered, false);
    const diag = r.diagnoses.find(d => d.orderId === 'promise');
    assert.equal(diag.code, 'commitment-impossible');
    assert.equal(diag.reasons[0].earliest, 9); // arrival 7 + mandatory two beats
    assert.equal(diag.reasons[0].deadline, deadline);
    const stern = r.outcomes.find(o => o.orderId === 'stern');
    assert.equal(stern.delivered, true);
    assert.equal(stern.reservation.dock, MAIN_DOCK);
    assert.deepEqual([stern.reservation.start, stern.reservation.end], [7, 9]);
  }
});

test('shifting the Low Sill departure onto a low global tide refuses the real track at beat 4', () => {
  const r = arrange(PRESETS.shiftSill.controls);
  const sillTrack = r.tracks.get('sill');
  assert.equal(sillTrack.ok, false);
  assert.equal(sillTrack.failure.globalTurn, 4);
  assert.match(sillTrack.failure.reason, /Bow at 4: not enough depth/);
  assert.equal(sillTrack.failure.checks[2].water.tide, 0);
  assert.deepEqual([sillTrack.failure.checks[2].draft, sillTrack.failure.checks[2].water.depth], [2.5, 2.25]);
  const promise = r.outcomes.find(o => o.orderId === 'promise');
  assert.equal(promise.called, false);
  assert.equal(promise.delivered, false);
  assert.equal(promise.status, 'track-refused');
  assert.ok(promise.reasons.some(x => x.code === 'track-refused' && x.beat === 4));
  // The unaffected Arch track still delivers its order on the main dock.
  const stern = r.outcomes.find(o => o.orderId === 'stern');
  assert.equal(stern.delivered, true);
  assert.deepEqual([stern.reservation.start, stern.reservation.end], [7, 9]);
  // Shift +4 returns the critical check to tide phase 3 (depth 2.75): the track is valid again.
  const shifted = buildTrack(makeScenario({sillDeparture: 4}).ships[0]);
  assert.equal(shifted.ok, true);
  assert.equal(shifted.arrivalGlobal, 11);
});

test('shifting the Low Arch departure only moves its global arrival and can break its deadline', () => {
  const r = arrange({archDeparture: 2});
  const arch = r.tracks.get('arch');
  assert.equal(arch.ok, true); // the arch ceiling is tide-independent
  assert.equal(arch.arrivalGlobal, 9);
  assert.deepEqual(r.delivered, ['promise']);
  const stern = r.outcomes.find(o => o.orderId === 'stern');
  assert.equal(stern.delivered, false);
  const diag = r.diagnoses.find(d => d.orderId === 'stern');
  assert.equal(diag.code, 'commitment-impossible');
  assert.equal(diag.reasons[0].earliest, 11);
});

test('a reservation that is never re-verified never counts as unloading even when ships berth', () => {
  const r = arrange({reverify: false});
  assert.deepEqual(r.delivered, []);
  assert.equal(r.allDelivered, false);
  for (const outcome of r.outcomes) {
    assert.equal(outcome.delivered, false);
    assert.equal(outcome.called, true); // both tracks really reach berth 7
    assert.equal(outcome.reservation.verification.skipped, true);
    assert.ok(outcome.reasons.some(x => x.code === 'not-reverified'));
    assert.match(reasonMessage(outcome.reasons.find(x => x.code === 'not-reverified'), 'en'),
      /never re-verified/);
  }
});

test('reverifyReservation checks the actual slot against the actual final load', () => {
  const fleet = buildFleet(makeScenario({}));
  const sternOrder = makeScenario({}).orders.find(o => o.id === 'stern');
  const good = reverifyReservation({start: 7, dock: MAIN_DOCK}, fleet.get('arch'), sternOrder);
  assert.equal(good.verified, true);
  assert.ok(good.checks.every(c => c.ok));
  // A valid arch track whose gear case is in the BOW (T.G) fails the stern slot check.
  const wrongManifest = buildTrack({id: 'arch', chartId: 'arch', startLoad: 'T.G', commands: seven, departure: 0});
  assert.equal(wrongManifest.ok, true);
  const bad = reverifyReservation({start: 7, dock: MAIN_DOCK}, wrongManifest, sternOrder);
  assert.equal(bad.verified, false);
  const slotCheck = bad.checks.find(c => c.code === 'slot-direct');
  assert.equal(slotCheck.ok, false);
  assert.match(slotCheck.detail, /Stern slot.*Tool box/);
  // A track that never arrived fails the call check.
  const underway = buildTrack({id: 'sill', chartId: 'sill', startLoad: 'T.G', commands: advances(3), departure: 0});
  assert.equal(underway.reachedBerth, false);
  const callCheck = reverifyReservation({start: 7, dock: MAIN_DOCK}, underway, makeScenario({}).orders[0]);
  assert.equal(callCheck.verified, false);
});

test('the enumerator explores all six route/priority choices and the solve is deterministic', () => {
  const scenario = makeScenario({});
  const {candidates} = enumerateSchedules(scenario);
  assert.equal(candidates.length, 6);
  assert.ok(candidates.some(c => c.feasible && c.routeVector.promise === MAIN_DOCK && c.routeVector.stern === BACKUP_POINT));
  assert.ok(candidates.some(c => c.feasible && c.routeVector.promise === BACKUP_POINT && c.routeVector.stern === MAIN_DOCK));
  assert.deepEqual(solve(makeScenario({})).delivered, solve(makeScenario({})).delivered);
  assert.deepEqual(JSON.stringify(solve(makeScenario({})).reservations), JSON.stringify(solve(makeScenario({})).reservations));
});

test('every named preset recomputes the expected deliverable set', () => {
  const expected = {
    sample7: ['promise', 'stern'],
    shiftSill: ['stern'],
    blockBackup: ['promise'],
    shortenPromise: ['stern'],
  };
  for (const [key, preset] of Object.entries(PRESETS)) {
    const r = arrange(preset.controls);
    assert.deepEqual(r.delivered, expected[key], `preset ${key}`);
  }
});

test('the voyage engine extensions stay backward compatible with the original single-voyage path', () => {
  assert.equal(atBerth(sill).load, 'T.G');
  assert.equal(atBerth(arch).load, 'TG.');
  assert.equal(atBerth(arch, 'G.T').load, 'G.T');
  assert.throws(() => atBerth(arch, 'NOPE'), /two different/);
  // Default shift 0 is the original seven-advance express voyage accepted at turn 7.
  const bow = replay(sill, seven);
  assert.equal(bow.turn, 7);
  assert.equal(bow.position, 7);
  // A nonzero global shift threads the tide through the same reducer: the third
  // advance (local turn 3) meets global beat 4 at low tide and is refused.
  assert.throws(() => replay(sill, seven, 1), /Turn 3:.*Bow at 4: not enough depth/);
});

test('scheduler tracks may carry clocked loading commands; the strict Arch re-stow costs one beat', () => {
  // The canonical turn-7 sample fixes the Arch manifest as G.T at turn 0 (the
  // loading-berth assignment). A plan that instead applies the re-stow through
  // the clocked Load action follows the original game rule and arrives on beat 8.
  const strict = buildTrack({
    id: 'arch', chartId: 'arch', startLoad: 'TG.',
    commands: [{type: 'load', code: 'G.T'}, ...seven], departure: 0,
  });
  assert.equal(strict.ok, true);
  assert.equal(strict.state.history[0].action.type, 'load');
  assert.equal(strict.arrivalLocal, 8);
  assert.equal(strict.arrivalGlobal, 8);
});

test('scheduler alias module re-exports the same pure API', async () => {
  const alias = await import('../src/scheduler.mjs');
  assert.equal(typeof alias.solve, 'function');
  assert.equal(typeof alias.schedule, 'function');
  assert.deepEqual(alias.scheduleControls({}).delivered, ['promise', 'stern']);
});
