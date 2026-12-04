import {findChart} from './channel.mjs';
import {orders} from './orders.mjs';
import {replay} from './voyage.mjs';

export const sessionKey='trim-dock/v1';

export function encode(chart, state, order) {
  if (state.chart !== chart.id || !orders[order]) throw new RangeError('Invalid voyage session.');
  return JSON.stringify({version:1,chart:chart.id,order,commands:state.history.map(entry => entry.action)});
}

export function decode(text) {
  const packet = JSON.parse(text);
  if (packet?.version !== 1 || !orders[packet.order]) throw new RangeError('Unknown voyage session.');
  const chart = findChart(packet.chart);
  return {chart, order:packet.order, state:replay(chart, packet.commands)};
}
