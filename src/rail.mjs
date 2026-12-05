// Short counterweight rail on the Low Sill trial bench.
//
// The counterweight is already included in the empty-ship basic draft, so moving
// it never changes total mass or the center draft. Its only effect is a trim
// moment: the notch's distance from the center (Tail -1 / Mid 0 / Head +1)
// multiplied by the rail factor 2 is added to the cargo moment.
export const railFactor = 2;

export const notches = Object.freeze([
  Object.freeze({id: 'tail', label: 'Tail', zh: '尾档', distance: -1}),
  Object.freeze({id: 'mid', label: 'Midship', zh: '中档', distance: 0}),
  Object.freeze({id: 'head', label: 'Head', zh: '首档', distance: 1}),
]);

export const cwMin = -1;
export const cwMax = 1;
export const cwStart = 0;

export function notchAt(distance) {
  const notch = notches.find(entry => entry.distance === distance);
  if (!notch) throw new RangeError('The counterweight rail has only Tail (-1), Mid (0) and Head (+1).');
  return notch;
}

export function notchLabel(distance) {
  return notchAt(distance).label;
}

// A shift moves exactly one notch. delta is -1 (toward Tail) or +1 (toward Head).
export function stepCw(current, delta) {
  if (!Number.isInteger(current) || current < cwMin || current > cwMax) {
    throw new RangeError('The counterweight is not on a valid rail notch.');
  }
  if (delta !== -1 && delta !== 1) {
    throw new RangeError('Each rail shift moves exactly one notch (delta must be -1 or +1).');
  }
  const next = current + delta;
  if (next < cwMin || next > cwMax) {
    throw new RangeError(`The counterweight is already at the ${notchAt(current).label} end notch; it cannot jump two notches.`);
  }
  return next;
}

// Added trim moment for a notch position.
export function cwMoment(distance) {
  return distance * railFactor;
}
