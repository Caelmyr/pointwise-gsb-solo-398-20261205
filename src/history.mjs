import {findChart} from './channel.mjs';
import {orders} from './orders.mjs';
import {replay, atBerth} from './voyage.mjs';

export const sessionKey='trim-dock/v1';

export function encode(chart, state, order) {
  if (state.chart !== chart.id || !orders[order]) throw new RangeError('Invalid voyage session.');
  const manifest = state.manifest ?? {load: state.load, cw: state.cw ?? 0};
  return JSON.stringify({
    version: 2,
    chart: chart.id,
    order,
    manifest: {load: manifest.load, cw: manifest.cw ?? 0},
    commands: state.history.map(entry => entry.action),
  });
}

export function decode(text) {
  const packet = JSON.parse(text);
  if (![1, 2].includes(packet?.version) || !orders[packet.order]) throw new RangeError('Unknown voyage session.');
  const chart = findChart(packet.chart);
  // Version 1 sessions always started from the chart's teaching load.
  const initial = packet.version === 2 && packet.manifest
    ? atBerth(chart, {load: packet.manifest.load, cw: packet.manifest.cw ?? 0})
    : atBerth(chart);
  return {chart, order: packet.order, state: replay(chart, packet.commands, initial)};
}
