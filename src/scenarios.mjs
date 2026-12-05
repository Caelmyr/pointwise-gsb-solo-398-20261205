import {findChart} from './channel.mjs';
import {atBerth, move, replay} from './voyage.mjs';
import {assess} from './orders.mjs';

// The shared receipt manifest for both Low Sill work orders:
// heavy Gear case G in the Stern slot, light Tool box T in the Bow slot,
// counterweight at Mid (distance 0). This is the beat-0 starting pose;
// stowing the manifest is preparation and is not counted as a trial beat.
export const BENCH_CHART = 'sill';
export const BENCH_LOAD = 'G.T';
export const BENCH_CW = 0;

// Express receipt (快递单): four plain forward beats, then two combined beats
// (beat 5 Mid->Head + advance; beat 6 Head->Mid + advance), then beat 7 ashore.
export const expressPlan = Object.freeze([
  {type: 'advance'}, // beat 1
  {type: 'advance'}, // beat 2
  {type: 'advance'}, // beat 3
  {type: 'advance'}, // beat 4
  {type: 'combo', delta: +1}, // beat 5: CW Mid -> Head and advance; Stern meets x4 at draft 2
  {type: 'combo', delta: -1}, // beat 6: CW Head -> Mid and advance off the sill
  {type: 'advance'}, // beat 7: alongside the pier
]);

// Sealed-rail receipt (封轨单): two waits at the loading berth (beats 1-2),
// then seven consecutive forward steps (beats 3-9). The heavy stern crosses
// x4 on beat 7 during the deep tide phase 3 (depth 2.75 vs draft 2.5).
export const sealedPlan = Object.freeze([
  {type: 'wait'}, // beat 1
  {type: 'wait'}, // beat 2
  {type: 'advance'}, // beat 3
  {type: 'advance'}, // beat 4
  {type: 'advance'}, // beat 5
  {type: 'advance'}, // beat 6
  {type: 'advance'}, // beat 7: heavy stern over the sill in deep tide
  {type: 'advance'}, // beat 8
  {type: 'advance'}, // beat 9: alongside
]);

// The exact post-beat-5 pose of the express plan (turn 5, station 5, CW Head).
export const expressToBeat5 = Object.freeze(expressPlan.slice(0, 5));

// The specifically requested pilot: from just after express beat 5, shift the
// counterweight Head -> Mid in place (no advance) as proposed beat 6. At
// turn 6 the tide is shallow (phase 2, sill depth 2.25) and the heavy stern
// is still at x4 with draft 2.5, so the proposal must be rolled back.
export const pilotCommand = Object.freeze({type: 'shift', delta: -1});

export function benchState(chartId = BENCH_CHART) {
  return atBerth(findChart(chartId), {load: BENCH_LOAD, cw: BENCH_CW});
}

export function expressTrial() {
  const chart = findChart(BENCH_CHART);
  const state = replay(chart, expressPlan, benchState());
  return {chart, state, verdict: assess(chart, state, 'express')};
}

export function sealedTrial() {
  const chart = findChart(BENCH_CHART);
  const state = replay(chart, sealedPlan, benchState());
  return {chart, state, verdict: assess(chart, state, 'sealed')};
}

// Stages the express voyage at the end of beat 5 and returns the refused
// pilot result. The held state is exactly the post-beat-5 accepted pose.
export function pilotTrial() {
  const chart = findChart(BENCH_CHART);
  const atBeat5 = replay(chart, expressToBeat5, benchState());
  const result = move(chart, atBeat5, pilotCommand);
  return {chart, atBeat5, result};
}
