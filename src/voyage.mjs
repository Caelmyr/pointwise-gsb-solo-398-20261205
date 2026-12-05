import {assign,positions} from './cargo.mjs';
import {crossing} from './channel.mjs';
import {measure} from './trim.mjs';

export function atBerth(chart, load = chart.load) {
  // The turn-0 state already carries the manifest fixed at the home loading dock.
  // The single-voyage app keeps using chart.load; the shared-dock scheduler may
  // place a voyage with a pre-arranged manifest on the shared global clock.
  assign(load);
  return {chart:chart.id, position:chart.start, turn:0, load, history:[]};
}

export function testPose(chart, pose, clockShift = 0) {
  const profile = measure(pose.load);
  return profile.sections.map((section, index) => {
    const station = pose.position + section.offset;
    // clockShift places this voyage's local turn on a shared global beat clock;
    // tide is a global phenomenon. The original single-voyage calls pass 0.
    const water = crossing(chart, station, pose.turn + clockShift);
    const reason = !water ? 'outside channel' : section.draft > water.depth ? 'not enough depth' : section.top > water.ceiling ? 'not enough overhead' : '';
    return {...section, region:positions[index], station, water, reason};
  });
}

export function move(chart, state, cmd, clockShift = 0) {
  const fail = (reason, checks = [], proposed = null) => ({accepted:false, state, reason, checks, proposed});
  if (chart.id !== state.chart) return fail('The current flight plan belongs to a different chart.');
  if (state.position === chart.berth) return fail('The boat is already alongside the destination.');
  if (!['advance','wait','load'].includes(cmd?.type)) return fail('Choose a sailing or loading action.');
  if (cmd.type === 'load') {
    if (state.position !== chart.start) return fail('The gear cannot be moved after leaving the loading dock.');
    try { assign(cmd.code); } catch (error) { return fail(error.message); }
    if (cmd.code === state.load) return fail('This is the current load.');
  }
  const action = cmd.type === 'load' ? {type:'load',code:cmd.code} : {type:cmd.type};
  const proposed = {position:state.position + Number(cmd.type === 'advance'), turn:state.turn + 1, load:cmd.type === 'load' ? cmd.code : state.load};
  const checks = testPose(chart, proposed, clockShift);
  const stops = checks.filter(section => section.reason);
  if (stops.length) return fail(stops.map(stop => `${stop.region} at ${stop.station}: ${stop.reason}`).join(' · '), checks, proposed);
  const entry = {...proposed, action, checks};
  return {accepted:true, state:{chart:state.chart,...proposed,history:[...state.history,entry]}, checks, proposed, reason:''};
}

export function replay(chart, sequence, clockShift = 0) {
  if (!Array.isArray(sequence) || sequence.length > 256) throw new RangeError('Invalid voyage actions.');
  return sequence.reduce((state, cmd) => {
    const result = move(chart, state, cmd, clockShift);
    if (!result.accepted) throw new RangeError(`Turn ${state.turn + 1}: ${result.reason}`);
    return result.state;
  }, atBerth(chart));
}

export function undo(chart, state) {
  return replay(chart, state.history.slice(0,-1).map(entry => entry.action));
}
