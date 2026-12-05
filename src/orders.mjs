import {notchLabel} from './rail.mjs';

// The two Trim Dock receipts for the Low Sill counterweight bench.
// Legacy handoff orders stay available so the original teaching routes keep working.
export const orders = Object.freeze({
  express: Object.freeze({
    id: 'express', title: 'Express receipt', zh: '快递单', chart: 'sill',
    deadline: 7, slot: 0, requireCw: 0, maxCombos: 2, rail: 'open',
    detail: 'At most 7 beats and 2 combined beats (one notch shift folded into one forward step). Gear case heavy cargo must be in the stern and the counterweight back at Mid when alongside.',
  }),
  sealed: Object.freeze({
    id: 'sealed', title: 'Sealed-rail receipt', zh: '封轨单', chart: 'sill',
    deadline: 9, slot: 0, requireCw: 0, maxCombos: 0, rail: 'locked',
    detail: 'At most 9 beats. The counterweight rail is sealed at Mid: no notch may be moved at all. Gear case heavy cargo must stay in the stern.',
  }),
  aft: Object.freeze({
    id: 'aft', title: 'Stern handoff', deadline: 9, slot: 0,
    detail: 'Arrive by turn 9 with the gear case in the stern.',
  }),
  standard: Object.freeze({
    id: 'standard', title: 'Standard handoff', deadline: 9, slot: null,
    detail: 'Arrive by turn 9.',
  }),
});

export function findOrder(id) {
  const order = orders[id];
  if (!order) throw new RangeError('Unknown delivery order.');
  return order;
}

// A combined beat is one accepted action that both advances one station and
// shifts the counterweight one notch ({type:'combo', delta}).
export function comboCount(state) {
  return (state?.history ?? []).filter(entry => entry.action?.type === 'combo').length;
}

// Every accepted beat that moved the rail, whether shift-only or combined.
export function cwMoveCount(state) {
  return (state?.history ?? []).filter(entry =>
    entry.action?.type === 'shift' || entry.action?.type === 'combo').length;
}

export function cwNotchLabel(cw) {
  return notchLabel(cw ?? 0);
}

function dimension(key, label, ok, detail) {
  return {key, label, ok: Boolean(ok), detail};
}

// Independently verifies the true accepted trajectory against one receipt:
// arrival, beat limit, true stern cargo slot, final counterweight notch,
// combined-beat allowance and (for the sealed receipt) the untouched rail.
export function assess(chart, state, id) {
  const order = findOrder(id);
  if (chart.id !== state.chart) throw new RangeError('The voyage and delivery chart differ.');

  const arrived = state.position === chart.berth;
  const turn = state.turn;
  const turnOk = turn <= order.deadline;
  const cw = state.cw ?? 0;
  const combos = comboCount(state);
  const cwMoves = cwMoveCount(state);
  const load = state.load ?? '';
  const sternCode = order.slot === null ? null : load[order.slot];

  const dimensions = [
    dimension('arrival', 'Reach the destination pier · 验真到岸', arrived,
      arrived ? `Boat is at station ${state.position} (pier x${chart.berth}).`
               : `Boat at station ${state.position}; pier is x${chart.berth}.`),
    dimension('deadline', 'Beat limit · 时限', turnOk,
      `Current beat ${turn} / allowed ${order.deadline}.`),
  ];

  const failures = [];
  if (arrived && !turnOk) failures.push(`Turn ${turn} exceeds the limit of ${order.deadline}.`);

  if (order.slot !== null) {
    const aftOk = sternCode === 'G';
    dimensions.push(dimension('aftCargo', 'Heavy cargo in the stern · 尾货真槽', aftOk,
      `Stern slot truly holds ${sternCode === 'G' ? 'Gear case G (weight 3)' : sternCode === 'T' ? 'Tool box T (weight 1)' : 'empty'} from load ${load}.`));
    if (arrived && !aftOk) failures.push('The gear case is outside the stern handoff slot.');
  }

  if (order.requireCw !== undefined) {
    const cwOk = cw === order.requireCw;
    dimensions.push(dimension('cwEnd', 'Counterweight at Mid on arrival · 配重末档', cwOk,
      `Final rail notch is ${cwNotchLabel(cw)} (distance ${cw}); required Mid (0).`));
    if (arrived && !cwOk) failures.push(`The counterweight must finish at Mid (distance 0); it is at ${cwNotchLabel(cw)} (${cw}).`);
  }

  if (order.maxCombos !== undefined) {
    const comboOk = combos <= order.maxCombos;
    dimensions.push(dimension('combos', 'Combined beats within allowance · 合动次数', comboOk,
      `${combos} combined beat(s) used / ${order.maxCombos} allowed.`));
    if (arrived && !comboOk) failures.push(`Used ${combos} combined beats; the receipt allows at most ${order.maxCombos}.`);
  }

  if (order.rail === 'locked') {
    const railOk = cwMoves === 0;
    dimensions.push(dimension('railLock', 'Sealed rail never moved · 封轨不动配重', railOk,
      railOk ? 'No counterweight shift was recorded.'
             : `${cwMoves} counterweight shift(s) recorded on a sealed rail.`));
    if (arrived && !railOk) failures.push(`The sealed rail forbids moving the counterweight; ${cwMoves} shift(s) were recorded.`);
  }

  const counts = {turn, deadline: order.deadline, position: state.position, berth: chart.berth, load, cw, combos, cwMoves};
  if (!arrived) {
    return {
      state: 'underway',
      message: 'The boat has yet to reach the destination.',
      order, dimensions, counts,
    };
  }

  return {
    state: failures.length ? 'refused' : 'accepted',
    message: failures.length ? failures.join(' ') : `Delivery accepted on turn ${turn} for the ${order.title} (${order.zh ?? order.id}).`,
    order, dimensions, counts,
  };
}
