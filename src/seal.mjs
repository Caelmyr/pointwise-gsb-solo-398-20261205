// The original Low Sill tide packet: a sealed, one-time reading.
// Opening is an explicit human action. It never advances the boat clock,
// a read packet keeps its actual reading for re-checks, and it can never be
// handed to the next shift as an unopened original again.

export const DEEP_READING = 2.75;
export const SHALLOW_READING = 2.25;
export const STANDARD_CLOCK = 'standard';
export const EARLY_CLOCK = 'early';

// The packet only records the actual third beat counted from this departure,
// at the far-side sill station x4.
export const packetSource = Object.freeze({
  route: 'sill',
  station: 4,
  recordTurn: 3,
  window: 'Low Sill original tide packet · station 4 · departure-relative turn 3',
});

export function sealedPacket() {
  return {status: 'sealed', reading: null, clock: null, openedAtTurn: null, source: null};
}

function sameSource(source) {
  return source
    && source.route === packetSource.route
    && source.station === packetSource.station
    && source.recordTurn === packetSource.recordTurn;
}

export function openPacket(packet, {turn, reading, source}) {
  if (!packet || packet.status !== 'sealed') {
    throw new RangeError('The original packet has already been read; the actual reading is retained and it cannot be sealed or handed over unopened again.');
  }
  if (!Number.isInteger(turn) || turn < 0) throw new RangeError('Open the packet against a whole, non-negative boat turn.');
  if (reading !== DEEP_READING && reading !== SHALLOW_READING) {
    throw new RangeError('Record an actual tide-table reading of 2.75 or 2.25; a forecast is not an actual reading.');
  }
  if (!sameSource(source)) {
    throw new RangeError('Foreign tide packet or wrong station/turn registration: the original packet belongs to Low Sill station 4 at departure-relative turn 3.');
  }
  return {
    status: 'read',
    reading,
    clock: reading === DEEP_READING ? STANDARD_CLOCK : EARLY_CLOCK,
    openedAtTurn: turn,
    source: {...source},
    consumedBoatTurn: false,
  };
}

// Re-check of a retained actual reading. A read packet is never reopened.
export function actualReading(packet) {
  return packet.status === 'read' ? packet.reading : null;
}
