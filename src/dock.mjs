// Shared Trim Dock scheduler: two existing voyages (Low Arch and Low Sill)
// share one unloading berth at station 7.
//
// The scheduler never invents a route: every ship track is replayed through the
// original per-beat voyage engine (src/voyage.mjs), so cargo trim, the Low Sill
// tide and the Low Arch overhead check are adjudicated exactly as in the
// single-voyage app. The scheduler adds only the shared dock layer:
//   * one received order occupies the main dock for SERVICE_TURNS (two) beats;
//   * an order may instead use the backup point, which leaves a transfer record;
//   * a reservation counts as unloading only after re-verification against the
//     actual track (a ship that merely called at the berth is not unloaded).

import {findChart} from './channel.mjs';
import {atBerth, move} from './voyage.mjs';
import {assign, freight, positions} from './cargo.mjs';

export const SERVICE_TURNS = 2; // 码头收一单后要占两拍
export const BACKUP_TURNS = 2; // 备用点二次搬运的处理拍数
export const MAIN_DOCK = 'main';
export const BACKUP_POINT = 'backup';

export const SHIP_SPECS = Object.freeze({
  sill: Object.freeze({id: 'sill', chartId: 'sill', name: 'Low Sill voyage', origin: 'Low Sill', defaultLoad: 'T.G'}),
  arch: Object.freeze({id: 'arch', chartId: 'arch', name: 'Low Arch voyage', origin: 'Low Arch', defaultLoad: 'TG.'}),
});

// The two orders of this scheduling exercise. `deadline` is the commitment beat
// by which the completed, re-verified handoff must finish (the dock service is
// part of delivery). `slot`/`cargo` describe the direct-unload slot check.
export const DOCK_ORDER_DEFS = Object.freeze({
  promise: Object.freeze({
    id: 'promise', name: 'Promised cargo order', shipId: 'sill',
    deadline: 9, slot: null, cargo: null, rank: 1,
    brief: 'One order carries an arrival/delivery promise; its Low Sill track reaches the berth on beat 7.',
  }),
  stern: Object.freeze({
    id: 'stern', name: 'Stern direct handoff', shipId: 'arch',
    deadline: 10, slot: 0, cargo: 'G', rank: 2,
    brief: 'Requires the gear case in the stern slot. The turn-7 Low Arch manifest G.T already places it there, so the main dock could unload directly.',
  }),
});

export const PRESETS = Object.freeze({
  sample7: Object.freeze({
    id: 'sample7', label: 'Canonical sample — both ships arrive on beat 7',
    controls: Object.freeze({}),
  }),
  shiftSill: Object.freeze({
    id: 'shiftSill', label: 'Perturbation — move the Low Sill departure to beat 1',
    controls: Object.freeze({sillDeparture: 1}),
  }),
  blockBackup: Object.freeze({
    id: 'blockBackup', label: 'Perturbation — block the backup point',
    controls: Object.freeze({backupAvailable: false}),
  }),
  shortenPromise: Object.freeze({
    id: 'shortenPromise', label: 'Perturbation — shorten the promise to beat 8',
    controls: Object.freeze({promiseDeadline: 8}),
  }),
});

export const DEFAULT_CONTROLS = Object.freeze({
  promiseDeadline: DOCK_ORDER_DEFS.promise.deadline,
  sternDeadline: DOCK_ORDER_DEFS.stern.deadline,
  sillDeparture: 0,
  archDeparture: 0,
  backupAvailable: true,
  reverify: true,
  archLoad: 'G.T',
});

export function advances(count) {
  return Array.from({length: Math.max(0, count)}, () => ({type: 'advance'}));
}

function intValue(value, fallback, min = -Infinity, max = Infinity) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

// Build the scenario used by the UI and the sample script. The canonical fleet
// uses two real seven-beat tracks:
//   Low Sill, manifest T.G (its chart default)  -> arrives global beat 7 at d=0
//   Low Arch, manifest G.T (gear case in stern) -> clears the arch in 7 beats,
//                                                 arrives global beat 7 at d=0
export function makeScenario(controls = {}) {
  const c = {...DEFAULT_CONTROLS, ...controls};
  return {
    version: 1,
    horizon: 24,
    serviceTurns: SERVICE_TURNS,
    backupTurns: BACKUP_TURNS,
    backupAvailable: c.backupAvailable !== false,
    reverify: c.reverify !== false,
    ships: [
      {
        id: 'sill', chartId: SHIP_SPECS.sill.chartId,
        startLoad: 'T.G', commands: advances(7),
        departure: intValue(c.sillDeparture, 0, 0, 24),
      },
      {
        id: 'arch', chartId: SHIP_SPECS.arch.chartId,
        startLoad: c.archLoad === 'TG.' ? 'TG.' : 'G.T',
        commands: advances(7),
        departure: intValue(c.archDeparture, 0, 0, 24),
      },
    ],
    orders: [
      {...DOCK_ORDER_DEFS.promise, deadline: intValue(c.promiseDeadline, DOCK_ORDER_DEFS.promise.deadline, 0, 40)},
      {...DOCK_ORDER_DEFS.stern, deadline: intValue(c.sternDeadline, DOCK_ORDER_DEFS.stern.deadline, 0, 40)},
    ],
  };
}

// Replay one ship's plan with the unchanged voyage reducer. `departure` is the
// global beat at which the voyage's local turn 0 sits; the tide clock is global,
// so per-beat checks are evaluated at localTurn + departure. A refused move is
// captured (with the engine's own reason and proposed checks) instead of thrown.
export function buildTrack(spec) {
  const chart = findChart(spec.chartId);
  const startLoad = spec.startLoad ?? chart.load;
  const departure = intValue(spec.departure, 0, -24, 40);
  try {
    assign(startLoad);
  } catch (error) {
    return {ok: false, shipId: spec.id, chartId: chart.id, chart, departure, startLoad, state: null,
      failure: {phase: 'manifest', reason: error.message, checks: [], globalTurn: departure}};
  }
  let state = atBerth(chart, startLoad);
  const commands = Array.isArray(spec.commands) ? spec.commands : [];
  for (let index = 0; index < commands.length; index += 1) {
    const command = commands[index];
    const result = move(chart, state, command, departure);
    if (!result.accepted) {
      return {
        ok: false, shipId: spec.id, chartId: chart.id, chart, departure, startLoad, state,
        failure: {
          phase: 'move', commandIndex: index, command,
          localTurn: state.turn + 1,
          globalTurn: departure + state.turn + 1,
          reason: result.reason, checks: result.checks ?? [], proposed: result.proposed ?? null,
        },
      };
    }
    state = result.state;
  }
  return {
    ok: true, shipId: spec.id, chartId: chart.id, chart, departure, startLoad, state,
    arrivalLocal: state.turn,
    arrivalGlobal: departure + state.turn,
    reachedBerth: state.position === chart.berth,
  };
}

export function buildFleet(scenario) {
  const tracks = new Map();
  for (const ship of scenario.ships) tracks.set(ship.id, buildTrack(ship));
  return tracks;
}

// The teaching evidence: every non-channel crossing (sill / arch) the track met,
// with the exact draft/top vs depth/ceiling numbers from the engine checks.
export function notableChecks(track) {
  if (!track?.ok) return [];
  const rows = [];
  for (const entry of track.state.history) {
    for (const part of entry.checks) {
      if (part.water.kind !== 'channel' || part.reason) {
        rows.push({
          globalTurn: track.departure + entry.turn, localTurn: entry.turn,
          region: part.region, station: part.station, kind: part.water.kind,
          tide: part.water.tide, draft: part.draft, top: part.top,
          depth: part.water.depth, ceiling: part.water.ceiling, reason: part.reason || '',
        });
      }
    }
  }
  return rows;
}

// Re-verify a reservation against the ship's ACTUAL track. This is the gate that
// turns a physical berth call into a countable unloading.
export function reverifyReservation(reservation, track, order) {
  const checks = [];
  const add = (code, ok, detail) => checks.push({code, ok: Boolean(ok), detail});

  add('track-replayed', Boolean(track?.ok),
    track?.ok ? 'The voyage plan was accepted beat by beat by the Trim Dock engine.'
      : `The track is not a completed voyage: ${track?.failure?.reason ?? 'missing track'}.`);
  add('ship-called-berth', Boolean(track?.ok && track.reachedBerth),
    track?.ok && track.reachedBerth
      ? `The actual track reaches the ${track.chart.label} berth (station ${track.chart.berth}) at local turn ${track.arrivalLocal}.`
      : 'The actual track never reaches the destination berth.');
  add('arrival-before-window', Boolean(track?.ok && track.reachedBerth && reservation.start != null && track.arrivalGlobal <= reservation.start),
    reservation.start == null ? 'No dock window was formed.'
      : `Actual arrival is global beat ${track?.arrivalGlobal}; the reservation window opens at beat ${reservation.start}.`);
  if (reservation.dock === MAIN_DOCK && order.slot !== null && order.cargo) {
    const held = track?.state?.load?.[order.slot];
    add('slot-direct', held === order.cargo,
      `The order needs ${freight[order.cargo]?.label ?? order.cargo} in the ${positions[order.slot]} slot; the track's final load has ${held ? freight[held]?.label ?? held : 'an empty slot'} there.`);
  }
  const verified = checks.every(check => check.ok);
  return {verified, checks, recheckedAt: reservation.start};
}

function cartesian(groups) {
  return groups.reduce((acc, group) => acc.flatMap(prefix => group.map(item => [...prefix, item])), [[]]);
}

function permutations(items) {
  if (items.length <= 1) return [items.slice()];
  const out = [];
  for (let i = 0; i < items.length; i += 1) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const tail of permutations(rest)) out.push([items[i], ...tail]);
  }
  return out;
}

// Whether the order's cargo already sits in the slot the direct main-dock
// handoff requires, judged from the ship's actual final track load. This is a
// fleet fact independent of the route the scheduler ultimately chooses.
export function orderSlotStatus(order, track) {
  if (order.slot === null || !order.cargo) {
    return {required: false, directReady: true, slot: null, slotName: null, cargo: order.cargo ?? null, held: null};
  }
  const held = track?.ok ? track.state.load[order.slot] : null;
  return {
    required: true,
    slot: order.slot,
    slotName: positions[order.slot],
    cargo: order.cargo,
    cargoName: freight[order.cargo]?.label ?? order.cargo,
    held,
    heldName: held ? freight[held]?.label ?? held : 'Empty',
    directReady: held === order.cargo,
  };
}

function reasonMessage(reason, lang = 'en') {
  const zh = {
    'track-refused': `船迹在第 ${reason.beat ?? '?'} 拍被逐拍判航拒绝：${reason.detail}`,
    'not-at-berth': `船迹止于站位 ${reason.position ?? '?'}（第 ${reason.localTurn ?? '?'} 拍），未到卸货位 ${reason.berth ?? '?'}。`,
    'deadline-miss': `该单${reason.dock === BACKUP_POINT ? '备用点' : '主码头'}窗口为第 ${reason.start}–${reason.end} 拍，第 ${reason.end} 拍才完成，晚于到货承诺第 ${reason.deadline} 拍。`,
    'verification-failed': `预约复验未通过：${reason.detail}`,
    'not-reverified': '预约已开出但未按实际船迹复验；真实靠过不等于卸货，本单不计交付。',
    'commitment-impossible': `船在第 ${reason.arrival} 拍才到港，收单固定占 ${reason.turns} 拍，最早第 ${reason.earliest} 拍才能卸完；承诺只到第 ${reason.deadline} 拍。`,
    'backup-blocked': '备用点已封堵，无法改走二次搬运。',
  };
  const en = {
    'track-refused': `Actual track refused at beat ${reason.beat ?? '?'}: ${reason.detail}`,
    'not-at-berth': `Track ends at station ${reason.position ?? '?'} on local turn ${reason.localTurn ?? '?'} and never reaches berth ${reason.berth ?? '?'}.`,
    'deadline-miss': `${reason.dock === BACKUP_POINT ? 'Backup' : 'Main dock'} window beats ${reason.start}–${reason.end} finishes at beat ${reason.end}, after the commitment beat ${reason.deadline}.`,
    'verification-failed': `Reservation re-verification failed: ${reason.detail}`,
    'not-reverified': 'The reservation was issued but never re-verified against the actual track; a real berth call alone does not count as unloading.',
    'commitment-impossible': `The ship reaches the berth on beat ${reason.arrival}; one receipt occupies ${reason.turns} beats, so the earliest handoff completes on beat ${reason.earliest}, beyond the commitment beat ${reason.deadline}.`,
    'backup-blocked': 'The backup point is blocked, so secondary transfer is unavailable.',
  };
  return (lang === 'zh' ? zh[reason.code] : en[reason.code]) ?? reason.detail ?? reason.code;
}

export {reasonMessage};

function evaluateOutcome(order, reservation, track, scenario) {
  const reasons = [];
  const called = Boolean(track?.ok && track.reachedBerth);

  if (!track?.ok) {
    reasons.push({code: 'track-refused', beat: track?.failure?.globalTurn ?? null, detail: track?.failure?.reason ?? 'Track could not be replayed.'});
  } else if (!track.reachedBerth) {
    reasons.push({code: 'not-at-berth', position: track.state.position, localTurn: track.arrivalLocal, berth: track.chart.berth});
  }

  if (reservation && reservation.start != null && called) {
    if (reservation.end > order.deadline) {
      reasons.push({
        code: 'deadline-miss', dock: reservation.dock, start: reservation.start, end: reservation.end,
        deadline: order.deadline, waitBeats: reservation.waitBeats, queuedAfter: reservation.queuedAfter ?? null,
      });
    }
    if (scenario.reverify === false) {
      reasons.push({code: 'not-reverified'});
    } else if (!reservation.verification?.verified) {
      const failed = (reservation.verification?.checks ?? []).filter(check => !check.ok).map(check => check.detail);
      reasons.push({code: 'verification-failed', detail: failed.join(' ') || 'One or more reservation checks failed.'});
    }
  }

  const delivered = reasons.length === 0 && Boolean(reservation) && reservation.start != null
    && scenario.reverify !== false && reservation.verification?.verified === true;
  return {
    orderId: order.id, shipId: order.shipId, delivered, called,
    arrivalBeat: called ? track.arrivalGlobal : null,
    status: delivered ? 'delivered' : reasons[0]?.code ?? 'not-arranged',
    slot: orderSlotStatus(order, track),
    reservation, reasons,
  };
}

// Enumerate every legal choice: route per order (main / backup), priority
// permutation on the main dock and on the backup point. Windows are placed
// earliest-fit on the global beat clock; waiting is exactly the queue gap.
export function enumerateSchedules(scenario) {
  const tracks = buildFleet(scenario);
  const orders = scenario.orders;
  const routeOptions = order => [MAIN_DOCK, ...(scenario.backupAvailable ? [BACKUP_POINT] : [])];
  const vectors = cartesian(orders.map(routeOptions));
  const candidates = [];
  let serial = 0;

  for (const routeVector of vectors) {
    const mainOrders = orders.filter((_, i) => routeVector[i] === MAIN_DOCK);
    const backupOrders = orders.filter((_, i) => routeVector[i] === BACKUP_POINT);

    for (const mainOrder of permutations(mainOrders)) {
      for (const backupOrder of permutations(backupOrders)) {
        const reservations = [];
        let mainFree = 0;
        let backupFree = 0;

        const place = (order, dock, freeBeat) => {
          const track = tracks.get(order.shipId);
          const duration = dock === MAIN_DOCK ? scenario.serviceTurns : scenario.backupTurns;
          const called = Boolean(track?.ok && track.reachedBerth);
          if (!called) {
            const reservation = {
              id: `R${String(++serial).padStart(3, '0')}-${order.id}-${dock}`,
              orderId: order.id, shipId: order.shipId, dock, duration,
              start: null, end: null, arrivalBeat: null, waitBeats: null, queuedAfter: null,
              verification: scenario.reverify === false
                ? {verified: false, skipped: true, checks: [{code: 'reverify-disabled', ok: false, detail: 'Re-verification disabled by the clerk.'}]}
                : reverifyReservation({start: null}, track, order),
            };
            reservations.push(reservation);
            return freeBeat; // a ship that never arrives consumes no dock time
          }
          const start = Math.max(track.arrivalGlobal, freeBeat);
          const end = start + duration;
          const previous = freeBeat > track.arrivalGlobal ? reservations.filter(r => r.dock === dock).at(-1) : null;
          const reservation = {
            id: `R${String(++serial).padStart(3, '0')}-${order.id}-${dock}`,
            orderId: order.id, shipId: order.shipId, dock, duration,
            start, end, arrivalBeat: track.arrivalGlobal,
            waitBeats: Math.max(0, start - track.arrivalGlobal),
            queuedAfter: previous?.orderId ?? null,
            verification: scenario.reverify === false
              ? {verified: false, skipped: true, checks: [{code: 'reverify-disabled', ok: false, detail: 'Re-verification disabled by the clerk.'}]}
              : reverifyReservation({start}, track, order),
          };
          reservations.push(reservation);
          return end;
        };

        for (const order of mainOrder) mainFree = place(order, MAIN_DOCK, mainFree);
        for (const order of backupOrder) backupFree = place(order, BACKUP_POINT, backupFree);

        const evaluations = orders.map(order =>
          evaluateOutcome(order, reservations.find(r => r.orderId === order.id), tracks.get(order.shipId), scenario));
        const deliveredCount = evaluations.filter(e => e.delivered).length;
        const backupCount = reservations.filter(r => r.dock === BACKUP_POINT && r.start != null).length;
        const totalEnd = reservations.reduce((sum, r) => sum + (r.end ?? 0), 0);
        const totalWait = reservations.reduce((sum, r) => sum + (r.waitBeats ?? 0), 0);
        const mainRouteKey = orders.map(order => {
          const r = reservations.find(item => item.orderId === order.id);
          return r.dock === MAIN_DOCK ? 0 : 1;
        });

        candidates.push({
          id: `C${candidates.length + 1}`,
          routeVector: {...Object.fromEntries(orders.map((o, i) => [o.id, routeVector[i]]))},
          mainPriority: mainOrder.map(o => o.id),
          backupPriority: backupOrder.map(o => o.id),
          reservations, evaluations,
          feasible: deliveredCount === orders.length,
          score: {deliveredCount, backupCount, totalEnd, totalWait, mainRouteKey},
        });
      }
    }
  }
  return {tracks, candidates};
}

// Lexicographic quality ordering: more delivered orders first, then a fully
// feasible plan, then fewer backup transfers, then keep the earlier (commitment)
// order on the main dock, then earlier completions and less queue waiting.
function compareCandidates(a, b) {
  const sa = a.score, sb = b.score;
  if (sa.deliveredCount !== sb.deliveredCount) return sb.deliveredCount - sa.deliveredCount;
  if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
  if (sa.backupCount !== sb.backupCount) return sa.backupCount - sb.backupCount;
  for (let i = 0; i < sa.mainRouteKey.length; i += 1) {
    if (sa.mainRouteKey[i] !== sb.mainRouteKey[i]) return sa.mainRouteKey[i] - sb.mainRouteKey[i];
  }
  if (sa.totalEnd !== sb.totalEnd) return sa.totalEnd - sb.totalEnd;
  if (sa.totalWait !== sb.totalWait) return sa.totalWait - sb.totalWait;
  return a.id.localeCompare(b.id);
}

export function buildLedger(chosen, scenario, tracks) {
  const ledger = [];
  for (const reservation of chosen.reservations) {
    if (reservation.dock !== BACKUP_POINT || reservation.start == null) continue;
    const order = scenario.orders.find(o => o.id === reservation.orderId);
    const track = tracks.get(reservation.shipId);
    const seq = String(ledger.length + 1).padStart(2, '0');
    ledger.push({
      id: `XFER-${seq}`,
      kind: 'secondary-transfer',
      orderId: reservation.orderId,
      shipId: reservation.shipId,
      cargo: order?.cargo ?? (track?.state?.load ? 'G/T' : null),
      openedBeat: reservation.start,
      closedBeat: reservation.end,
      turns: reservation.duration,
      arrivalBeat: reservation.arrivalBeat,
      fromPoint: 'Shared unloading berth (station 7, main dock)',
      toPoint: 'Backup point — secondary handling (备用点二次搬运)',
      record: `Transfer record ${`XFER-${seq}`}: ${reservation.orderId} from ${reservation.shipId} handed to the backup point at beat ${reservation.start}; secondary handling occupies beats ${reservation.start}–${reservation.end}.`,
    });
  }
  return ledger;
}

// Independent per-order diagnosis used by the clerk's explanation panel and the
// sample report, including the structural "earliest possible handoff" check.
export function diagnoseOrder(order, result) {
  const track = result.tracks.get(order.shipId);
  const scenario = result.scenario;
  if (!track?.ok) {
    return {code: 'track-refused', called: false, reasons: [{code: 'track-refused', beat: track?.failure?.globalTurn ?? null, detail: track?.failure?.reason ?? ''}]};
  }
  if (!track.reachedBerth) {
    return {code: 'not-at-berth', called: false, reasons: [{code: 'not-at-berth', position: track.state.position, localTurn: track.arrivalLocal, berth: track.chart.berth}]};
  }
  const arrival = track.arrivalGlobal;
  const earliest = arrival + scenario.serviceTurns;
  if (earliest > order.deadline) {
    return {code: 'commitment-impossible', called: true, arrival, reasons: [{
      code: 'commitment-impossible', arrival, turns: scenario.serviceTurns, earliest, deadline: order.deadline,
    }]};
  }
  const outcome = result.outcomes.find(o => o.orderId === order.id);
  return {code: outcome?.status ?? 'ok', called: true, arrival, reasons: outcome?.reasons ?? []};
}

export function solve(scenario) {
  const {tracks, candidates} = enumerateSchedules(scenario);
  const ranked = [...candidates].sort(compareCandidates);
  const chosen = ranked[0] ?? null;
  const outcomes = chosen
    ? scenario.orders.map(order => evaluateOutcome(order, chosen.reservations.find(r => r.orderId === order.id), tracks.get(order.shipId), scenario))
    : [];
  const ledger = chosen ? buildLedger(chosen, scenario, tracks) : [];
  const result = {
    scenario,
    tracks,
    candidates: ranked,
    chosen,
    reservations: chosen?.reservations ?? [],
    ledger,
    outcomes,
    delivered: outcomes.filter(o => o.delivered).map(o => o.orderId),
    undelivered: outcomes.filter(o => !o.delivered).map(o => o.orderId),
    allDelivered: outcomes.length === scenario.orders.length && outcomes.every(o => o.delivered),
  };
  result.diagnoses = scenario.orders.map(order => ({orderId: order.id, ...diagnoseOrder(order, result)}));
  return result;
}

// Convenience entry point for UI controls and the sample script.
export function arrange(controls = {}) {
  return solve(makeScenario(controls));
}

export {reasonMessage as describeReason};
