import {findChart} from './channel.mjs';
import {orders} from './orders.mjs';
import {replay} from './voyage.mjs';
import {sealedPacket, openPacket, DEEP_READING, SHALLOW_READING, packetSource} from './seal.mjs';
import {tickets, revalidate} from './duty.mjs';

export const sessionKey='trim-dock/v1';
export const dutySessionKey='trim-dock/v2';

export function encode(chart, state, order) {
  if (state.chart !== chart.id || !orders[order]) throw new RangeError('Invalid voyage session.');
  return JSON.stringify({version:1,chart:chart.id,order,commands:state.history.map(entry => entry.action)});
}

// v2 carries the real packet state and the single committed ticket, so a
// reopened shift can continue from the actual boat, actual tide window and the
// beats already sailed. Readings are re-derived facts, never placeholders.
export function encodeDuty(chart, state, order, packet, permit) {
  if (state.chart !== chart.id || !orders[order]) throw new RangeError('Invalid voyage session.');
  if (permit && !tickets[permit.ticketId]) throw new RangeError('Unknown sailing ticket in session.');
  return JSON.stringify({
    version:2, chart:chart.id, order,
    commands:state.history.map(entry => entry.action),
    packet,
    permit:permit || null,
  });
}

function replayPacket(saved) {
  if (!saved || saved.status === undefined) return sealedPacket();
  if (saved.status === 'sealed') return sealedPacket();
  if (saved.status !== 'read') throw new RangeError('Unknown tide packet state.');
  if (saved.reading !== DEEP_READING && saved.reading !== SHALLOW_READING) throw new RangeError('Saved packet reading is not an actual 2.75 or 2.25 record.');
  return openPacket(sealedPacket(), {turn:saved.openedAtTurn, reading:saved.reading, source:packetSource});
}

export function decode(text) {
  const packet = JSON.parse(text);
  if (packet?.version !== 1 || !orders[packet.order]) throw new RangeError('Unknown voyage session.');
  const chart = findChart(packet.chart);
  return {chart, order:packet.order, state:replay(chart, packet.commands), packet:sealedPacket(), permit:null};
}

// Reopens v1 and v2. v2 replays every accepted beat, reconstructs the packet
// only from a valid actual reading, and re-derives the permit from the real
// boat — a permit that no longer matches comes back explicitly invalid.
export function decodeDuty(text) {
  const saved = JSON.parse(text);
  if (!saved || !orders[saved.order]) throw new RangeError('Unknown voyage session.');
  const chart = findChart(saved.chart);
  const state = replay(chart, saved.commands);
  if (saved.version === 1) return {chart, order:saved.order, state, packet:sealedPacket(), permit:null};
  if (saved.version !== 2) throw new RangeError('Unsupported voyage session version.');
  const packet = replayPacket(saved.packet);
  let permit = null;
  if (saved.permit) {
    if (!tickets[saved.permit.ticketId]) throw new RangeError('Unknown sailing ticket in session.');
    permit = revalidate(chart, state, packet, saved.permit);
  }
  return {chart, order:saved.order, state, packet, permit};
}

function csvCell(value) {
  return `"${String(value).replaceAll('"','""')}"`;
}

// Actual three-section track: one row per accepted beat, all three hull
// sections with station, real draft/depth and top/ceiling.
export function trackCsv(chart, state) {
  const header = ['turn','action','center_position','tide_phase','section','station','draft','water_depth','cargo_top','ceiling','check'];
  const rows = [header.join(',')];
  for (const entry of state.history) {
    for (const part of entry.checks) {
      rows.push([
        entry.turn, entry.action.type, entry.position, entry.turn % 4,
        part.region, part.station, part.draft, part.water?.depth ?? '',
        part.top, part.water?.ceiling ?? '', part.reason || 'clear',
      ].map(csvCell).join(','));
    }
  }
  return rows.join('\n') + '\n';
}

// Reopenable shift file: the v2 session plus a readable provenance block.
export function shiftFile(chart, state, order, packet, permit) {
  return JSON.stringify({
    exportedAt:new Date().toISOString(),
    version:2,
    chart:chart.id,
    route:chart.label,
    order,
    packet:{
      status:packet.status,
      actualReading:packet.status === 'read' ? packet.reading : null,
      clock:packet.clock,
      openedAtTurn:packet.openedAtTurn,
      sourceWindow:packet.source?.window ?? packetSource.window,
    },
    permit,
    commands:state.history.map(entry => entry.action),
    actualTurn:state.turn,
    actualPosition:state.position,
    actualLoad:state.load,
  }, null, 2);
}
