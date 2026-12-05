import {phase} from './channel.mjs';
import {measure} from './trim.mjs';
import {positions} from './cargo.mjs';
import {STANDARD_CLOCK, EARLY_CLOCK} from './seal.mjs';

// Two real tide clocks are possible before the packet is opened:
// the standard clock and a clock running one beat early.
export const regimes = Object.freeze([STANDARD_CLOCK, EARLY_CLOCK]);

export function regimePhase(regime, turn) {
  const base = phase(turn);
  if (regime === STANDARD_CLOCK) return base;
  if (regime === EARLY_CLOCK) return (base + 1) % 4;
  throw new RangeError('Choose the standard or the one-beat-early tide clock.');
}

export function depthAt(chart, station, turn, regime) {
  if (station === chart.sill) return regimePhase(regime, turn) === 3 ? 2.75 : 2.25;
  return 4;
}

export function ceilingAt(chart, station) {
  return station === chart.arch ? 2.1 : 5;
}

// Walks a concrete command sequence under a chosen real tide clock without
// touching the live voyage. A refused beat leaves position and clock held.
export function inspectPlan(chart, actions, regime) {
  let position = chart.start;
  let load = chart.load;
  let turn = 0;
  for (const cmd of actions) {
    turn += 1;
    if (cmd.type === 'load') load = cmd.code;
    const nextPosition = position + Number(cmd.type === 'advance');
    const profile = measure(load);
    const checks = profile.sections.map((section, index) => {
      const station = nextPosition + section.offset;
      const depth = depthAt(chart, station, turn, regime);
      const ceiling = ceilingAt(chart, station);
      const reason = section.draft > depth ? 'not enough depth'
        : section.top > ceiling ? 'not enough overhead' : '';
      return {region: positions[index], station, draft: section.draft, depth, top: section.top, ceiling, reason};
    });
    const strike = checks.find(part => part.reason);
    if (strike) {
      return {ok: false, held: true, turn, position, attemptedPosition: nextPosition, strike, checks};
    }
    position = nextPosition;
  }
  return {ok: true, held: false, turn, position, checks: []};
}
