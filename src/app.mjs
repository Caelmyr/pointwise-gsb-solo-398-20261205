import {arrangements, describeLoad} from './cargo.mjs';
import {charts, findChart, crossing, phase} from './channel.mjs';
import {measure} from './trim.mjs';
import {atBerth, move, testPose, undo} from './voyage.mjs';
import {assess, orders} from './orders.mjs';
import {encode, decode, sessionKey, dutySessionKey, encodeDuty, decodeDuty, trackCsv, shiftFile} from './history.mjs';
import {sealedPacket, openPacket, packetSource, SHALLOW_READING} from './seal.mjs';
import {tickets, adoptTicket, checkAction, revalidate, handoff, expectedNext, earlyClockGrounding} from './duty.mjs';

const get = id => document.getElementById(id);
const option = (select, value, label) => select.add(new Option(label, value));
for (const chart of charts) option(get('chart'),chart.id,chart.label);
for (const code of arrangements) option(get('load'),code,describeLoad(code));
for (const order of Object.values(orders)) option(get('order'),order.id,order.title);

let chart = charts[0];
let state = atBerth(chart);
let order = chart.defaultOrder;
let failure = null;
let packet = sealedPacket();
let permit = null;

function note(text='', bad=false) {
  get('status').textContent = text;
  get('status').dataset.bad = String(bad);
}

function cells(body, values, bad=false) {
  const row = body.insertRow();
  if (bad) row.className = 'bad-row';
  for (const value of values) row.insertCell().textContent = value;
}

function showSections(body, parts, reasons=false) {
  body.replaceChildren();
  for (const part of parts) {
    const values = [part.region,part.station,`${part.draft} / ${part.water?.depth ?? '—'}`,`${part.top} / ${part.water?.ceiling ?? '—'}`];
    if (reasons) values.push(part.reason || 'Clear');
    cells(body,values,Boolean(part.reason));
  }
}

function draw() {
  const canvas = get('diagram');
  const {width,height} = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const density = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  const g = canvas.getContext('2d');
  g.scale(density,density);
  const edge = 15, surface = height * .48, stride = (width - edge * 2) / 10, units = (height - 31 - surface) / 4;
  const xAt = station => edge + (station + 1) * stride;
  g.font='11px system-ui';
  for (let location=-1; location<=8; location++) {
    const section = crossing(chart,location,state.turn);
    const x = xAt(location);
    g.fillStyle = section.kind === 'sill' ? '#315b57' : '#214b49';
    g.fillRect(x,surface,stride,section.depth*units);
    g.strokeStyle = '#4a7166';
    g.strokeRect(x,surface,stride,section.depth*units);
    if (section.kind === 'arch') {
      g.fillStyle='#cfaa73';
      g.fillRect(x,surface-section.ceiling*units-9,stride,9);
      g.fillStyle='#dad0aa';
      g.fillText('Arch',x+2,surface-section.ceiling*units-13);
    }
    if (section.kind === 'sill') {
      g.fillStyle='#927448';
      g.fillRect(x,surface+section.depth*units,stride,(4-section.depth)*units);
    }
    g.fillStyle = location===chart.berth ? '#f2c779' : '#b7d0c8';
    g.fillText(String(location),x+3,height-8);
  }
  const profile = measure(state.load).sections;
  for (const part of profile) {
    const x = xAt(state.position + part.offset), deck = surface - (3-part.draft)*units;
    g.fillStyle = '#abd4c6';
    g.fillRect(x + 2,deck,stride - 4,3 * units);
    g.fillStyle = '#36645a';
    g.fillRect(x + 4,surface + 4,stride - 8,Math.max(2,part.draft*units - 6));
    if (part.item.weight) {
      g.fillStyle = part.item.color;
      g.fillRect(x+5,deck-part.item.rise*units,stride-10,part.item.rise*units);
    }
  }
}

const moveLabel = {advance:'Advance',wait:'Wait',load:'Load'};

function renderDuty() {
  const panel = get('duty-panel');
  panel.dataset.active = chart.id === 'sill' ? 'true' : 'false';
  if (chart.id !== 'sill') {
    get('packet-status').textContent = 'Not on the Low Sill route';
    get('packet-detail').textContent = 'The sealed packet and its two tickets belong to Low Sill. The original route and the standard orders above remain in use.';
    get('permit-status').textContent = 'No ticket on this route';
    get('permit-detail').textContent = '';
    get('duty-handoff').textContent = '';
    for (const id of ['open-packet','adopt-centered','adopt-express','packet-reading']) get(id).disabled = true;
    return;
  }
  for (const id of ['open-packet','adopt-centered','adopt-express']) get(id).disabled = false;

  if (packet.status === 'sealed') {
    get('packet-status').textContent = 'Sealed original · unopened';
    get('packet-detail').textContent = `${packetSource.window}. Surface read 2.25 right now under either clock; the standard and one-beat-early clocks are not separable without opening. Opening does not consume a boat turn.`;
    get('packet-reading').value = '';
    get('packet-reading').disabled = false;
  } else {
    get('packet-status').textContent = `Read once · actual ${packet.reading} · ${packet.clock} clock`;
    get('packet-detail').textContent = `Opened at boat turn ${packet.openedAtTurn} (no boat turn consumed). Retained actual reading ${packet.reading}; the packet is now a read exhibit and cannot be handed over as an unopened original.`;
    get('packet-reading').value = String(packet.reading);
    get('packet-reading').disabled = true;
    get('open-packet').disabled = true;
  }

  if (!permit) {
    get('permit-status').textContent = 'No committed ticket';
    get('permit-detail').textContent = `Centered ticket: ${tickets.centered.summary} Express ticket is locked until a crew member actually opens the packet and reads 2.75.`;
    get('adopt-centered').disabled = state.turn !== 0 || state.position !== chart.start;
    get('adopt-express').disabled = true;
    get('duty-handoff').textContent = '';
  } else {
    get('permit-status').textContent = permit.valid
      ? `Committed: ${tickets[permit.ticketId].title} · valid`
      : `Committed: ${tickets[permit.ticketId].title} · INVALID`;
    get('permit-detail').textContent = permit.valid
      ? `Order ${permit.orderId} · load ${permit.load} · deadline turn ${permit.deadline} · handoff slot ${permit.slot ?? 'any'} · packet ${permit.packetStatus}${permit.packetReading ? ` ${permit.packetReading}` : ''}.`
      : `The ticket no longer matches the real boat: ${permit.invalidReason}`;
    get('adopt-centered').disabled = true;
    get('adopt-express').disabled = true;
    const next = expectedNext(permit, state);
    const result = handoff(chart, state, packet, permit);
    get('duty-handoff').dataset.state = result.state;
    get('duty-handoff').textContent = result.state === 'underway'
      ? `Next real move required: ${next ? moveLabel[next.type] : '—'}${next?.code ? ` ${next.code}` : ''}.`
      : `${result.message} Gear case slot ${result.checks.gearSlot}; unopened packet still available: ${result.checks.packetStillSealed ? 'yes' : 'no'}.`;
  }
}

function render() {
  get('chart').value = chart.id;
  get('load').value = state.load;
  get('order').value = order;
  get('clock').textContent = `Turn ${state.turn} · Tide ${phase(state.turn)}`;
  get('order-detail').textContent = orders[order].detail;
  const verdict = assess(chart,state,order);
  get('delivery').textContent = verdict.message;
  get('delivery').dataset.state = verdict.state;
  get('reload-cargo').disabled = state.position!==chart.start || get('load').value===state.load;
  get('advance').disabled = state.position===chart.berth;
  get('wait').disabled = state.position===chart.berth;
  get('undo').disabled = !state.history.length;
  showSections(get('clearance'),testPose(chart,state));
  const log = get('log');
  log.replaceChildren();
  for (const entry of [...state.history].reverse()) {
    const report = entry.checks.filter(part => part.water.kind !== 'channel').map(part =>
      part.water.kind === 'sill' ? `${part.region} at ${part.station}, draft ${part.draft} in ${part.water.depth}` : `${part.region} at ${part.station}, top ${part.top} under ${part.water.ceiling}`);
    cells(log,[entry.turn,moveLabel[entry.action.type],entry.position,phase(entry.turn),report.join(' · ') || 'Open channel']);
  }
  get('refusal').hidden = !failure;
  get('refusal-summary').textContent = failure?.reason || '';
  showSections(get('refusal-rows'),failure?.checks || [],true);
  renderDuty();
  draw();
}

function command(value) {
  if (chart.id === 'sill' && permit?.valid) {
    const gate = checkAction(permit, state, value);
    if (!gate.ok) {
      failure = {accepted:false, state, reason:gate.reason, checks:[], proposed:null};
      note(gate.reason,true);
      render();
      return;
    }
  }
  const result = move(chart,state,value);
  failure = result.accepted ? null : result;
  state = result.state;
  if (result.accepted && permit) permit = revalidate(chart, state, packet, permit);
  note(result.accepted ? `Turn ${state.turn} accepted.` : 'The boat and clock hold at the previous turn.',!result.accepted);
  render();
}

function begin(id=chart.id) {
  chart = findChart(id);
  state = atBerth(chart);
  order = chart.defaultOrder;
  failure = null;
  packet = sealedPacket();
  permit = null;
  note();
  render();
}

function commitTicket(id) {
  try {
    permit = adoptTicket(chart, state, packet, id);
    note(`Committed the ${tickets[id].title}; the next real move must match it.`);
  } catch (error) {
    note(error.message, true);
  }
  render();
}

function openThePacket() {
  const raw = get('packet-reading').value;
  if (!raw) { note('Choose the actual reading seen when the packet is opened; do not prefill a forecast.', true); return; }
  try {
    packet = openPacket(packet, {turn:state.turn, reading:Number(raw), source:packetSource});
    if (permit) permit = revalidate(chart, state, packet, permit);
    note(`Packet opened once by hand: actual reading ${packet.reading}, ${packet.clock} clock. No boat turn consumed.`);
    if (packet.reading === SHALLOW_READING) {
      const grounding = earlyClockGrounding(chart);
      note(`Packet opened once by hand: actual 2.25, one-beat-early clock. The express fast ticket is refused: at turn 3 the ${grounding.strike.region} strikes station ${grounding.strike.station} (draft ${grounding.strike.draft} in ${grounding.strike.depth}); the boat clock does not advance.`, true);
    }
  } catch (error) {
    note(error.message, true);
  }
  render();
}

function download(filename, content, mime) {
  const blob = new Blob([content], {type:mime});
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

get('chart').addEventListener('change',e => begin(e.target.value));
get('load').addEventListener('change',e => {get('reload-cargo').disabled=e.target.value===state.load || state.position!==chart.start;});
get('order').addEventListener('change',e => {order=e.target.value; render();});
get('reload-cargo').addEventListener('click',() => command({type:'load',code:get('load').value}));
get('advance').addEventListener('click',() => command({type:'advance'}));
get('wait').addEventListener('click',() => command({type:'wait'}));
get('reset').addEventListener('click',() => begin());
get('undo').addEventListener('click',() => {
  state=undo(chart,state);
  if (permit) permit = revalidate(chart, state, packet, permit);
  failure=null;note('Last accepted turn undone; the ticket was rechecked against the real boat.');render();
});
get('save').addEventListener('click',() => {
  try {
    localStorage.setItem(sessionKey,encode(chart,state,order));
    localStorage.setItem(dutySessionKey,encodeDuty(chart,state,order,packet,permit));
    note(`Saved ${chart.label} at turn ${state.turn}, including packet and ticket state.`);
  } catch (error) {note(error.message,true);}
});
get('open').addEventListener('click',() => {
  try {
    const saved = localStorage.getItem(dutySessionKey) || localStorage.getItem(sessionKey);
    if (!saved) throw new RangeError('Save a voyage before reopening.');
    ({chart,order,state,packet,permit}=decodeDuty(saved));
    failure=null;note(`Reopened ${chart.label} at turn ${state.turn} from the real boat and actual tide evidence.`);render();
  } catch (error) {note(error.message,true);}
});
get('open-packet').addEventListener('click',openThePacket);
get('adopt-centered').addEventListener('click',() => commitTicket('centered'));
get('adopt-express').addEventListener('click',() => commitTicket('express'));
get('download-csv').addEventListener('click',() =>
  download(`trim-dock-${chart.id}-track-turn${state.turn}.csv`, trackCsv(chart,state), 'text/csv'));
get('download-shift').addEventListener('click',() =>
  download(`trim-dock-${chart.id}-shift-turn${state.turn}.json`, shiftFile(chart,state,order,packet,permit), 'application/json'));

new ResizeObserver(draw).observe(get('diagram'));
begin();
