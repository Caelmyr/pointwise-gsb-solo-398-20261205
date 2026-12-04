export const orders = Object.freeze({
  express: Object.freeze({id:'express', title:'Express', deadline:7, slot:null, detail:'Arrive by turn 7.'}),
  aft: Object.freeze({id:'aft', title:'Stern handoff', deadline:9, slot:0, detail:'Arrive by turn 9 with the gear case in the stern.'}),
  standard: Object.freeze({id:'standard', title:'Standard handoff', deadline:9, slot:null, detail:'Arrive by turn 9.'}),
});

export function assess(chart, state, id) {
  const order = orders[id];
  if (!order) throw new RangeError('Unknown delivery order.');
  if (chart.id !== state.chart) throw new RangeError('The voyage and delivery chart differ.');
  if (state.position !== chart.berth) return {state:'underway', message:'The boat has yet to reach the destination.'};
  const failures = [];
  if (state.turn > order.deadline) failures.push(`Turn ${state.turn} exceeds the limit of ${order.deadline}.`);
  if (order.slot !== null && state.load[order.slot] !== 'G') failures.push('The gear case is outside the stern handoff slot.');
  return failures.length ? {state:'refused', message:failures.join(' ')} : {state:'accepted', message:`Delivery accepted on turn ${state.turn}.`};
}
