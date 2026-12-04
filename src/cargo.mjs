export const positions = Object.freeze(['Stern', 'Midship', 'Bow']);
export const freight = Object.freeze({
  G: Object.freeze({id: 'G', label: 'Gear case', weight: 3, rise: 1.25, color: '#e5a851'}),
  T: Object.freeze({id: 'T', label: 'Tool box', weight: 1, rise: 0.5, color: '#81c4a8'}),
  '.': Object.freeze({id: '.', label: 'Empty', weight: 0, rise: 0, color: ''}),
});

export function assign(code) {
  if (typeof code !== 'string' || code.length !== 3 || [...code].sort().join('') !== '.GT') {
    throw new RangeError('Assign the gear case and tool box to two different slots.');
  }
  return [...code].map(id => freight[id]);
}

export const arrangements = Object.freeze(['T.G', 'TG.', 'G.T', 'GT.', '.GT', '.TG']);

export function describeLoad(code) {
  return assign(code).map((item, index) => `${positions[index]} ${item.label}`).join(' · ');
}
