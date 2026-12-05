import {assign, positions} from './cargo.mjs';
import {crossing} from './channel.mjs';
import {measure} from './trim.mjs';
import {stepCw} from './rail.mjs';

// setup.load / setup.cw describe the pre-stowed receipt manifest at beat 0.
// The seeded chart default (chart.load) keeps the original teaching state.
// The manifest is carried unchanged by every accepted move so undo and
// save/reopen rebuild the same true starting configuration.
export function atBerth(chart, setup = {}) {
  const load = typeof setup.load === 'string' ? setup.load : chart.load;
  const cw = Number.isInteger(setup.cw) ? setup.cw : 0;
  return {
    chart: chart.id,
    position: chart.start,
    turn: 0,
    load,
    cw,
    manifest: Object.freeze({load, cw}),
    history: [],
  };
}

export function testPose(chart, pose) {
  const profile = measure(pose.load, pose.cw ?? 0);
  return profile.sections.map((section, index) => {
    const station = pose.position + section.offset;
    const water = crossing(chart, station, pose.turn);
    const reason = !water ? 'outside channel' : section.draft > water.depth ? 'not enough depth' : section.top > water.ceiling ? 'not enough overhead' : '';
    return {...section, region: positions[index], station, water, reason};
  });
}

// The most pressed local line across all three sections: smallest remaining
// margin among draft-vs-depth and cargo-top-vs-ceiling. Negative means breached.
export function lineMargins(part) {
  const depthMargin = part.water.depth - part.draft;
  const overheadMargin = part.water.ceiling - part.top;
  return [
    {axis: 'depth', axisLabel: 'Draft / depth', actual: part.draft, limit: part.water.depth, margin: depthMargin, breached: depthMargin < 0},
    {axis: 'overhead', axisLabel: 'Cargo top / ceiling', actual: part.top, limit: part.water.ceiling, margin: overheadMargin, breached: overheadMargin < 0},
  ];
}

export function bindingOf(checks) {
  let binding = null;
  for (const part of checks) {
    for (const line of lineMargins(part)) {
      const candidate = {region: part.region, station: part.station, ...line};
      if (!binding || candidate.margin < binding.margin) binding = candidate;
    }
  }
  return binding;
}

const COMMAND_TYPES = new Set(['advance', 'wait', 'load', 'shift', 'combo']);

export function move(chart, state, cmd) {
  const fail = (reason, checks = [], proposed = null) => ({accepted: false, state, reason, checks, proposed});
  if (chart.id !== state.chart) return fail('The current flight plan belongs to a different chart.');
  if (state.position === chart.berth) return fail('The boat is already alongside the destination.');
  if (!cmd || !COMMAND_TYPES.has(cmd.type)) return fail('Choose a sailing, loading or counterweight action.');

  if (cmd.type === 'load') {
    if (state.position !== chart.start) return fail('The gear cannot be moved after leaving the loading dock.');
    try { assign(cmd.code); } catch (error) { return fail(error.message); }
    if (cmd.code === state.load) return fail('This is the current load.');
  }

  const hasRail = Boolean(chart.rail);
  if ((cmd.type === 'shift' || cmd.type === 'combo') && !hasRail) {
    return fail('This route has no counterweight rail.');
  }

  let nextCw = state.cw ?? 0;
  let advanceBy = cmd.type === 'advance' ? 1 : 0;

  if (cmd.type === 'shift' || cmd.type === 'combo') {
    const delta = cmd.delta;
    if (!Number.isInteger(delta) || (delta !== -1 && delta !== 1)) {
      return fail('Each rail shift moves exactly one notch: delta must be -1 (toward Tail) or +1 (toward Head).');
    }
    try {
      nextCw = stepCw(state.cw ?? 0, delta);
    } catch (error) {
      return fail(error.message);
    }
    // A combined beat folds the single notch shift into the same beat as the
    // forward station; the whole proposed pose is checked atomically below.
    if (cmd.type === 'combo') advanceBy = 1;
  }

  const action = cmd.type === 'load' ? {type: 'load', code: cmd.code} : {...cmd};
  const proposed = {
    position: state.position + advanceBy,
    turn: state.turn + 1,
    load: cmd.type === 'load' ? cmd.code : state.load,
    cw: nextCw,
  };
  const checks = testPose(chart, proposed);
  const stops = checks.filter(section => section.reason);
  if (stops.length) {
    return fail(
      stops.map(stop => `${stop.region} at ${stop.station}: ${stop.reason}`).join(' · '),
      checks,
      proposed,
    );
  }
  const entry = {...proposed, action, checks, binding: bindingOf(checks)};
  return {accepted: true, state: {chart: state.chart, manifest: state.manifest, ...proposed, history: [...state.history, entry]}, checks, proposed, reason: '', entry};
}

export function replay(chart, sequence, initial = atBerth(chart)) {
  if (!Array.isArray(sequence) || sequence.length > 256) throw new RangeError('Invalid voyage actions.');
  return sequence.reduce((state, cmd) => {
    const result = move(chart, state, cmd);
    if (!result.accepted) throw new RangeError(`Turn ${state.turn + 1}: ${result.reason}`);
    return result.state;
  }, initial);
}

export function undo(chart, state) {
  const initial = atBerth(chart, state.manifest ?? {});
  return replay(chart, state.history.slice(0, -1).map(entry => entry.action), initial);
}
