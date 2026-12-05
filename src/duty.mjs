import {assess} from './orders.mjs';
import {inspectPlan, regimes, depthAt} from './regimes.mjs';
import {STANDARD_CLOCK, EARLY_CLOCK, DEEP_READING, SHALLOW_READING, packetSource} from './seal.mjs';

// One executable sailing ticket at a time. The centered ticket is the only
// commitment that can be honored on a still-sealed packet; the express ticket
// needs a real, human-opened deep reading and stays locked otherwise.
export const tickets = Object.freeze({
  centered: Object.freeze({
    id: 'centered',
    title: 'Centered handoff ticket',
    orderId: 'standard',
    load: '.GT',
    deadline: 8,
    slot: 1,
    requiresOpenPacket: false,
    summary: 'One in-berth reload to centered .GT, then straight advances; max sill draft 2.25, alongside on turn 8, gear case in the midship slot.',
  }),
  express: Object.freeze({
    id: 'express',
    title: 'Express ticket',
    orderId: 'express',
    load: 'T.G',
    deadline: 7,
    slot: null,
    requiresOpenPacket: true,
    summary: 'Keep the sealed original T.G slotting and sail straight; valid only after the original packet is actually opened at 2.75, alongside on turn 7.',
  }),
});

const sillRoute = 'sill';

function isAtOrigin(chart, state) {
  return chart.id === sillRoute && state.position === chart.start && state.turn === 0 && state.history.length === 0;
}

// Re-checks a ticket against the actual boat, the packet and every rule.
// Permits do not survive a changed chart, clock, deadline, slot, load or route.
export function validateTicket(chart, state, packet, id) {
  const ticket = tickets[id];
  if (!ticket) throw new RangeError('Choose the centered or the express ticket.');
  const errors = [];
  if (chart.id !== sillRoute) errors.push('The packet tickets belong to the original Low Sill route only.');
  if (!isAtOrigin(chart, state)) errors.push('A ticket is committed only from the untouched loading berth at turn 0.');

  if (id === 'centered') {
    if (state.load !== chart.load) errors.push('The centered ticket starts from the original load before the berth reload.');
    // The plan must actually cross the sill at no more than 2.25 under BOTH
    // real tide clocks, since the packet may still be sealed.
    for (const regime of regimes) {
      const plan = inspectPlan(chart, [{type: 'load', code: ticket.load}, ...Array(7).fill({type: 'advance'})], regime);
      if (!plan.ok) errors.push(`The centered plan fails under the ${regime} tide clock at station ${plan.strike.station}.`);
      if (plan.position !== chart.berth || plan.turn !== ticket.deadline) errors.push(`The centered plan must arrive on turn ${ticket.deadline}.`);
    }
  }

  if (id === 'express') {
    if (state.load !== ticket.load) errors.push('The express ticket preserves the original T.G slotting and cannot move cargo.');
    if (packet.status !== 'read') {
      errors.push('The original tide packet is still sealed: a crew member must open it once, by hand, before the express ticket can be committed.');
    } else {
      if (packet.reading === SHALLOW_READING) {
        errors.push('The actual opened reading is 2.25: under the one-beat-early clock the bow grounds on station 4 at turn 3, so the express ticket cannot be issued.');
      } else if (packet.reading !== DEEP_READING || packet.clock !== STANDARD_CLOCK) {
        errors.push('The packet does not prove the standard-clock deep window needed by the express ticket.');
      }
      const plan = inspectPlan(chart, Array(7).fill({type: 'advance'}), STANDARD_CLOCK);
      if (!plan.ok) errors.push('The express plan does not clear the sill on the standard clock.');
      if (plan.position !== chart.berth || plan.turn !== ticket.deadline) errors.push(`The express plan must arrive on turn ${ticket.deadline}.`);
    }
  }
  return {ok: errors.length === 0, ticket, errors};
}

export function adoptTicket(chart, state, packet, id) {
  const verdict = validateTicket(chart, state, packet, id);
  if (!verdict.ok) {
    const refusal = new RangeError(verdict.errors.join(' '));
    refusal.verdict = verdict;
    throw refusal;
  }
  return {
    ticketId: id,
    orderId: verdict.ticket.orderId,
    committedAtTurn: state.turn,
    load: verdict.ticket.load,
    deadline: verdict.ticket.deadline,
    slot: verdict.ticket.slot,
    packetStatus: packet.status,
    packetReading: packet.status === 'read' ? packet.reading : null,
    clock: packet.status === 'read' ? packet.clock : null,
    sourceWindow: packetSource.window,
    valid: true,
    invalidReason: null,
  };
}

// What the ticket expects the very next real move to be, so the boat cannot
// drift off its committed loading plan.
export function expectedNext(permit, state) {
  if (!permit || !permit.valid) return null;
  if (permit.ticketId === 'centered' && state.load !== permit.load) return {type: 'load', code: permit.load};
  return {type: 'advance'};
}

export function checkAction(permit, state, cmd) {
  if (!permit || !permit.valid) return {ok: true};
  const expected = expectedNext(permit, state);
  if (expected.type === 'load') {
    if (cmd.type !== 'load' || cmd.code !== expected.code) {
      return {ok: false, reason: 'The centered ticket first requires the in-berth reload to .GT; no sailing move is permitted before it.'};
    }
  } else if (cmd.type !== 'advance') {
    return {ok: false, reason: 'The committed ticket sails straight ahead; waiting is not part of this ticket.'};
  }
  return {ok: true};
}

// After every accepted move or packet change, the permit is re-derived from
// the actual boat. A permit that no longer matches reality becomes invalid;
// it is never repaired by editing only the commitment.
export function revalidate(chart, state, packet, permit) {
  if (!permit) return null;
  const reason = whyInvalid(chart, state, packet, permit);
  return {...permit, valid: !reason, invalidReason: reason};
}

function whyInvalid(chart, state, packet, permit) {
  if (chart.id !== sillRoute) return 'The route changed away from Low Sill.';
  const ticket = tickets[permit.ticketId];
  if (state.turn > ticket.deadline) return `Turn ${state.turn} passed the ticket deadline of ${ticket.deadline}.`;
  if (permit.ticketId === 'centered') {
    if (state.load !== ticket.load) return 'The real cargo slot no longer matches the centered .GT ticket.';
    if (state.position !== chart.start && state.history.some(entry => entry.action.type === 'wait')) return 'A wait was sailed; the centered ticket is a straight plan.';
  }
  if (permit.ticketId === 'express') {
    if (state.load !== ticket.load) return 'Cargo was moved out of the original T.G slots.';
    if (packet.status !== 'read') return 'The packet is no longer an opened actual reading.';
    if (packet.reading !== DEEP_READING) return 'The retained actual reading is no longer the 2.75 deep window.';
    if (state.history.some(entry => entry.action.type !== 'advance')) return 'A non-advance move was sailed; the express ticket is straight sailing.';
  }
  return null;
}

// Independent delivery recheck from the real whole boat and the actual tide
// evidence: which slot the real gear case is in, and whether an unopened
// packet still exists.
export function handoff(chart, state, packet, permit) {
  const base = assess(chart, state, permit ? permit.orderId : 'standard');
  const checks = {
    atBerth: state.position === chart.berth,
    gearSlot: state.load.indexOf('G'),
    expectedSlot: permit ? permit.slot : null,
    packetStillSealed: packet.status === 'sealed',
    actualReading: packet.status === 'read' ? packet.reading : null,
    permitValid: permit ? permit.valid : false,
  };
  const failures = [];
  if (!checks.atBerth) failures.push('The boat has not reached the destination berth.');
  if (permit?.slot !== null && checks.gearSlot !== permit?.slot) failures.push(`The real gear case is in slot ${checks.gearSlot}, not the committed handoff slot ${permit.slot}.`);
  if (permit && !permit.valid) failures.push(`The committed ticket is invalid: ${permit.invalidReason}.`);
  if (base.state === 'refused') failures.push(base.message);
  return {state: failures.length ? 'refused' : base.state === 'underway' ? 'underway' : 'accepted', message: failures.join(' ') || base.message, checks};
}

// Counterfactual guard used by the watch: what actually happens if the fast
// ticket were sailed while the tide is one beat early.
export function earlyClockGrounding(chart) {
  const plan = inspectPlan(chart, Array(7).fill({type: 'advance'}), EARLY_CLOCK);
  return plan;
}

export {depthAt};
