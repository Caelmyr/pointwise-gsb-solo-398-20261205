import {arrangements, describeLoad} from './cargo.mjs';
import {charts, findChart, crossing, phase} from './channel.mjs';
import {measure} from './trim.mjs';
import {atBerth, move, testPose, undo} from './voyage.mjs';
import {assess, orders} from './orders.mjs';
import {encode, decode, sessionKey} from './history.mjs';

const get = id => document.getElementById(id);
const option = (select, value, label) => select.add(new Option(label, value));
for (const chart of charts) option(get('chart'),chart.id,chart.label);
for (const code of arrangements) option(get('load'),code,describeLoad(code));
for (const order of Object.values(orders)) option(get('order'),order.id,order.title);

let chart = charts[0];
let state = atBerth(chart);
let order = chart.defaultOrder;
let failure = null;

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
  draw();
}

function command(value) {
  const result = move(chart,state,value);
  failure = result.accepted ? null : result;
  state = result.state;
  note(result.accepted ? `Turn ${state.turn} accepted.` : 'The boat and clock hold at the previous turn.',!result.accepted);
  render();
}

function begin(id=chart.id) {
  chart = findChart(id);
  state = atBerth(chart);
  order = chart.defaultOrder;
  failure = null;
  note();
  render();
}

get('chart').addEventListener('change',e => begin(e.target.value));
get('load').addEventListener('change',e => {get('reload-cargo').disabled=e.target.value===state.load || state.position!==chart.start;});
get('order').addEventListener('change',e => {order=e.target.value; render();});
get('reload-cargo').addEventListener('click',() => command({type:'load',code:get('load').value}));
get('advance').addEventListener('click',() => command({type:'advance'}));
get('wait').addEventListener('click',() => command({type:'wait'}));
get('reset').addEventListener('click',() => begin());
get('undo').addEventListener('click',() => {state=undo(chart,state);failure=null;note('Last accepted turn undone.');render();});
get('save').addEventListener('click',() => {
  try {localStorage.setItem(sessionKey,encode(chart,state,order));note(`Saved ${chart.label} at turn ${state.turn}.`);}
  catch (error) {note(error.message,true);}
});
get('open').addEventListener('click',() => {
  try {
    const saved = localStorage.getItem(sessionKey);
    if (!saved) throw new RangeError('Save a voyage before reopening.');
    ({chart,order,state}=decode(saved));failure=null;note(`Opened ${chart.label} at turn ${state.turn}.`);render();
  } catch (error) {note(error.message,true);}
});

new ResizeObserver(draw).observe(get('diagram'));
begin();
