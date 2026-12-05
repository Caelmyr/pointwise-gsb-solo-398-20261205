import {positions} from './cargo.mjs';
import {phase} from './channel.mjs';
import {assess, cwNotchLabel} from './orders.mjs';
import {lineMargins, bindingOf} from './voyage.mjs';

// Builds the downloadable trial record. Accepted beats come only from the
// true history; refused pilots are attached separately with crossed:false so
// a rolled-back proposal can never be read as an actual sill crossing.
export function tightestLine(part) {
  return lineMargins(part).sort((a, b) => a.margin - b.margin)[0];
}

export function crossingRecords(entry) {
  return entry.checks
    .filter(part => part.water.kind !== 'channel')
    .map(part => ({
      beat: entry.turn,
      action: entry.action?.type ?? 'unknown',
      cw: entry.cw ?? 0,
      cwNotch: cwNotchLabel(entry.cw ?? 0),
      region: part.region,
      station: part.station,
      feature: part.water.kind,
      tidePhase: part.water.tide,
      depthLimit: part.water.depth,
      ceilingLimit: part.water.ceiling,
      actualDraft: Number(part.draft.toFixed(4)),
      actualTop: Number(part.top.toFixed(4)),
      depthMargin: Number((part.water.depth - part.draft).toFixed(4)),
      overheadMargin: Number((part.water.ceiling - part.top).toFixed(4)),
      cleared: !part.reason,
      check: part.reason || 'clear',
    }));
}

export function beatRecord(entry) {
  const load = entry.load ?? '';
  return {
    beat: entry.turn,
    action: entry.action,
    turn: entry.turn,
    boatCenterStation: entry.position,
    counterweight: {distance: entry.cw ?? 0, notch: cwNotchLabel(entry.cw ?? 0)},
    tidePhase: phase(entry.turn),
    trueCargoSlots: positions.map((slot, index) => {
      const code = load[index] ?? '.';
      return {slot, code, cargo: code === 'G' ? 'Gear case (heavy, weight 3, rise 1.25)'
        : code === 'T' ? 'Tool box (light, weight 1, rise 0.5)' : 'Empty'};
    }),
    threeSegments: entry.checks.map(part => ({
      region: part.region,
      offsetFromCenter: part.offset,
      actualStation: part.station,
      actualBurdenDraft: Number(part.draft.toFixed(4)),
      cargoTop: Number(part.top.toFixed(4)),
      waterDepth: part.water.depth,
      ceiling: part.water.ceiling,
      channelFeature: part.water.kind,
      check: part.reason || 'clear',
      tightestLine: tightestLine(part),
    })),
    bindingLocalLine: entry.binding ?? bindingOf(entry.checks),
    crossingEvidence: crossingRecords(entry),
  };
}

export function refusedTrialRecord(attempt) {
  const proposed = attempt.proposed ?? null;
  return {
    id: attempt.id ?? null,
    heldBeat: attempt.heldTurn ?? null,
    command: attempt.cmd ?? null,
    proposedBeat: proposed ? proposed.turn : null,
    proposedPosition: proposed ? proposed.position : null,
    proposedLoad: proposed ? proposed.load : null,
    proposedCounterweight: proposed ? {distance: proposed.cw ?? 0, notch: cwNotchLabel(proposed.cw ?? 0)} : null,
    proposedChecks: (attempt.checks ?? []).map(part => ({
      region: part.region, station: part.station, draft: Number(part.draft.toFixed(4)),
      top: Number(part.top.toFixed(4)), depth: part.water.depth, ceiling: part.water.ceiling,
      tide: part.water.tide, reason: part.reason || 'clear',
    })),
    refusal: attempt.reason ?? '',
    accepted: false,
    crossed: false,
    note: 'This pilot was rolled back and never entered the voyage log; it is not an actual crossing.',
  };
}

export function buildEvidence(chart, state, orderId, attempts = []) {
  const verdict = assess(chart, state, orderId);
  return {
    format: 'trim-dock-trial-evidence/2',
    generatedAt: new Date().toISOString(),
    chart: {id: chart.id, label: chart.label, start: chart.start, destinationBerth: chart.berth, sillStation: chart.sill ?? null},
    receipt: verdict.order ? {
      id: verdict.order.id, title: verdict.order.title, zh: verdict.order.zh ?? null,
      deadline: verdict.order.deadline, slot: verdict.order.slot,
      maxCombos: verdict.order.maxCombos ?? null, rail: verdict.order.rail ?? 'open',
    } : {id: orderId},
    finalPose: {
      turn: state.turn,
      position: state.position,
      destinationBerth: chart.berth,
      load: state.load,
      trueSlots: Object.fromEntries(positions.map((slot, i) => [slot, state.load?.[i] ?? '.'])),
      counterweightDistance: state.cw ?? 0,
      counterweightNotch: cwNotchLabel(state.cw ?? 0),
    },
    verification: {state: verdict.state, message: verdict.message, dimensions: verdict.dimensions, counts: verdict.counts},
    walkedActions: state.history.map(entry => entry.action),
    beats: state.history.map(beatRecord),
    crossingEvidence: state.history.flatMap(crossingRecords),
    rolledBackPilots: attempts.map(refusedTrialRecord),
  };
}

export function downloadEvidence(chart, state, orderId, attempts = []) {
  const packet = buildEvidence(chart, state, orderId, attempts);
  const blob = new Blob([JSON.stringify(packet, null, 2)], {type: 'application/json'});
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `trim-dock-${orderId}-beat${state.turn}-evidence.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return packet;
}
