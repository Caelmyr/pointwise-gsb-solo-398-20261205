export const charts = Object.freeze([
  Object.freeze({id:'sill', label:'Low Sill', load:'T.G', start:0, berth:7, sill:4, defaultOrder:'express',
    rail:Object.freeze({notches:3, distances:Object.freeze([-1,0,1]), factor:2, note:'Short counterweight rail: Tail -1 / Mid 0 / Head +1; each notch adds distance x 2 to the cargo moment.'})}),
  Object.freeze({id:'arch', label:'Low Arch', load:'TG.', start:0, berth:7, arch:5, defaultOrder:'standard'}),
]);

export function findChart(id) {
  const chart = charts.find(entry => entry.id === id);
  if (!chart) throw new RangeError('Choose a known route.');
  return chart;
}

export function phase(turn) {
  if (!Number.isInteger(turn) || turn < 0) throw new RangeError('The clock uses whole turns.');
  return turn % 4;
}

export function crossing(chart, at, turn) {
  const tide = phase(turn);
  if (!Number.isInteger(at) || at < chart.start - 1 || at > chart.berth + 1) return null;
  const sill = chart.sill === at;
  const arch = chart.arch === at;
  return {station:at, tide, depth:sill ? (tide === 3 ? 2.75 : 2.25) : 4,
    ceiling:arch ? 2.1 : 5, kind:sill ? 'sill' : arch ? 'arch' : 'channel'};
}
