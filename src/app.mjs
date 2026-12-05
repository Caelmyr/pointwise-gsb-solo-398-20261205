import {assign, arrangements, describeLoad} from './cargo.mjs';
import {charts, findChart, crossing, phase} from './channel.mjs';
import {measure} from './trim.mjs';
import {notchAt} from './rail.mjs';
import {atBerth, move, testPose, undo} from './voyage.mjs';
import {assess, orders, comboCount} from './orders.mjs';
import {encode, decode, sessionKey} from './history.mjs';
import {tightestLine, downloadEvidence} from './evidence.mjs';
import {
  BENCH_LOAD, expressPlan, sealedPlan, expressToBeat5, pilotCommand,
} from './scenarios.mjs';

const get = id => document.getElementById(id);
const option = (select, value, label) => select.add(new Option(label, value));
for (const chart of charts) option(get('chart'), chart.id, chart.label);
for (const code of arrangements) option(get('load'), code, describeLoad(code));
for (const orderDef of Object.values(orders)) {
  option(get('order'), orderDef.id, `${orderDef.title}${orderDef.zh ? ` · ${orderDef.zh}` : ''}`);
}

let chart = charts[0];
let order = chart.defaultOrder;
let state = atBerth(chart, {load: BENCH_LOAD, cw: 0});
let failure = null;
let attempts = [];
let selectedBeat = null;

const actionLabel = {
  advance: 'Advance · 前进一站',
  wait: 'Wait · 泊位等一拍',
  load: 'Load · 装货',
  shift: 'Shift CW · 只拨配重过一拍',
  combo: 'Combined · 合动（拨一档+前进）',
};

function cwShort(cw) {
  const n = notchAt(cw ?? 0);
  return `${n.label} ${n.zh} (d${n.distance > 0 ? '+' : ''}${n.distance})`;
}
function cwFull(cw) {
  const n = notchAt(cw ?? 0);
  const profile = measure(state.load ?? 'G.T', cw ?? 0);
  return `${n.label} / ${n.zh}（距离 ${n.distance}，配重力矩 ${profile.counterMoment >= 0 ? '+' : ''}${profile.counterMoment}；总力矩 ${profile.moment}）`;
}

function note(text = '', bad = false) {
  get('status').textContent = text;
  get('status').dataset.bad = String(bad);
}

function td(text, className = '') {
  const cell = document.createElement('td');
  cell.textContent = text;
  if (className) cell.className = className;
  return cell;
}

function showSections(body, parts, reasons = false) {
  body.replaceChildren();
  for (const part of parts) {
    const row = body.insertRow();
    if (reasons && part.reason) row.className = 'bad-row';
    row.insertCell().textContent = part.region;
    row.insertCell().textContent = `x${part.station}`;
    row.insertCell().textContent = `${part.draft.toFixed(2)} / ${part.water.depth}`;
    row.insertCell().textContent = `${part.top.toFixed(2)} / ${part.water.ceiling}`;
    const checkCell = row.insertCell();
    if (reasons) {
      checkCell.textContent = part.reason || 'Clear';
    } else {
      const line = tightestLine(part);
      const span = document.createElement('span');
      span.className = `tight ${part.reason ? 'pressed' : 'clear'}`;
      span.textContent = `${line.axis === 'depth' ? 'Draft vs depth' : 'Top vs ceiling'} margin ${line.margin >= 0 ? '+' : ''}${line.margin.toFixed(2)}${part.reason ? ` — ${part.reason}` : ''}`;
      checkCell.append(span);
    }
  }
}

function draw() {
  const canvas = get('diagram');
  const {width, height} = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const density = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  const g = canvas.getContext('2d');
  g.scale(density, density);
  const edge = 15, surface = height * .48, stride = (width - edge * 2) / 10, units = (height - 31 - surface) / 4;
  const xAt = station => edge + (station + 1) * stride;
  g.font = '11px system-ui';
  for (let location = -1; location <= 8; location++) {
    const section = crossing(chart, location, state.turn);
    const x = xAt(location);
    g.fillStyle = section.kind === 'sill' ? '#315b57' : '#214b49';
    g.fillRect(x, surface, stride, section.depth * units);
    g.strokeStyle = '#4a7166';
    g.strokeRect(x, surface, stride, section.depth * units);
    if (section.kind === 'arch') {
      g.fillStyle = '#cfaa73';
      g.fillRect(x, surface - section.ceiling * units - 9, stride, 9);
      g.fillStyle = '#dad0aa';
      g.fillText('Arch', x + 2, surface - section.ceiling * units - 13);
    }
    if (section.kind === 'sill') {
      g.fillStyle = '#927448';
      g.fillRect(x, surface + section.depth * units, stride, (4 - section.depth) * units);
      g.fillStyle = '#f2c779';
      g.fillText('Sill 浅坎', x + 2, surface + section.depth * units + 12);
    }
    g.fillStyle = location === chart.berth ? '#f2c779' : '#b7d0c8';
    g.fillText(String(location), x + 3, height - 8);
  }
  const profile = measure(state.load, state.cw ?? 0);
  for (const part of profile.sections) {
    const x = xAt(state.position + part.offset), deck = surface - (3 - part.draft) * units;
    g.fillStyle = '#abd4c6';
    g.fillRect(x + 2, deck, stride - 4, 3 * units);
    g.fillStyle = '#36645a';
    g.fillRect(x + 4, surface + 4, stride - 8, Math.max(2, part.draft * units - 6));
    if (part.item.weight) {
      g.fillStyle = part.item.color;
      g.fillRect(x + 5, deck - part.item.rise * units, stride - 10, part.item.rise * units);
    }
  }
  // Counterweight marker sits at the rail notch's own segment station.
  if (chart.rail) {
    const cwStation = state.position + (state.cw ?? 0);
    const x = xAt(cwStation) + stride / 2;
    const y = height - 22;
    g.fillStyle = '#c98f5e';
    g.beginPath(); g.arc(x, y, 4.5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#f2c779'; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = '#ffd9b8'; g.font = 'bold 9px system-ui';
    g.textAlign = 'center';
    g.fillText('CW', x, y - 7);
    g.textAlign = 'left';
  }
}

function renderChecklist(verdict) {
  const ul = get('order-checks');
  ul.replaceChildren();
  for (const dim of verdict.dimensions) {
    const li = document.createElement('li');
    li.className = dim.ok ? 'ok' : 'bad';
    const mark = document.createElement('span');
    mark.className = 'mark';
    mark.textContent = dim.ok ? '✓' : '✕';
    const body = document.createElement('span');
    body.textContent = dim.label;
    const detail = document.createElement('span');
    detail.className = 'dim-detail';
    detail.textContent = dim.detail;
    body.append(detail);
    li.append(mark, body);
    ul.append(li);
  }
}

function cwEndShort(cw) {
  const d = cw ?? 0;
  return d === -1 ? 'Tail −1' : d === 1 ? 'Head +1' : 'Mid 0';
}

function renderCrossOrders() {
  const body = get('cross-rows');
  body.replaceChildren();
  for (const id of ['express', 'sealed']) {
    let verdict;
    try { verdict = assess(chart, state, id); } catch { continue; }
    const def = orders[id];
    const tr = document.createElement('tr');
    const nameCell = td(`${def.title}${def.zh ? ` ${def.zh}` : ''}`, 'receipt-name');
    tr.append(nameCell);
    const stateCell = td();
    const badge = document.createElement('span');
    badge.className = `badge ${verdict.state}`;
    badge.textContent = verdict.state;
    stateCell.append(badge);
    tr.append(stateCell);
    tr.append(td(`${verdict.counts.turn}/${def.deadline}`, 'num'));
    tr.append(td(def.maxCombos === undefined ? '—' : `${verdict.counts.combos}/${def.maxCombos}`, 'num'));
    tr.append(td(String(verdict.counts.cwMoves), 'num'));
    const endCell = td(cwEndShort(verdict.counts.cw), 'num');
    endCell.title = cwShort(verdict.counts.cw);
    tr.append(endCell);
    body.append(tr);
  }
}

function renderBeatInspector() {
  const picker = get('beat-picker');
  const turns = state.history.map(entry => entry.turn);
  if (selectedBeat === null || !turns.includes(selectedBeat)) {
    selectedBeat = turns.length ? turns[turns.length - 1] : null;
  }
  picker.replaceChildren();
  if (!turns.length) {
    picker.add(new Option('No accepted beat yet', ''));
    picker.disabled = true;
  } else {
    picker.disabled = false;
    for (const entry of state.history) {
      picker.add(new Option(`Beat ${entry.turn} · ${actionLabel[entry.action.type] ?? entry.action.type} · CW ${cwShort(entry.cw ?? 0)}`, String(entry.turn)));
    }
    picker.value = String(selectedBeat);
  }
  const body = get('beat-rows');
  body.replaceChildren();
  const meta = get('beat-meta');
  const crossing = get('beat-crossing');
  const entry = state.history.find(e => e.turn === selectedBeat) ?? state.history[state.history.length - 1];
  if (!entry) {
    meta.textContent = 'No accepted beat yet — run a canonical script or issue Advance / Wait / a rail shift.';
    crossing.textContent = '';
    crossing.className = 'beat-crossing none';
    return;
  }
  meta.textContent = `Beat ${entry.turn} · ${actionLabel[entry.action.type] ?? entry.action.type} · center station x${entry.position} · tide phase ${phase(entry.turn)} · CW ${cwFull(entry.cw ?? 0)} · true load ${entry.load}`;
  const cargoItems = assign(entry.load);
  entry.checks.forEach((part, index) => {
    const cargo = cargoItems[index];
    const line = tightestLine(part);
    const tr = body.insertRow();
    tr.insertCell().textContent = part.region;
    const cargoCell = tr.insertCell();
    const cargoName = document.createElement('b');
    cargoName.className = `cargo-${cargo.id === '.' ? '.' : cargo.id.toLowerCase()}`;
    cargoName.textContent = cargo.id === '.' ? 'Empty 空槽' : `${cargo.id} ${cargo.label}`;
    const cargoSub = document.createElement('span');
    cargoSub.className = 'cargo-cell';
    cargoSub.textContent = cargo.weight ? `weight ${cargo.weight} · rise ${cargo.rise}` : 'no cargo';
    cargoCell.append(cargoName, cargoSub);
    tr.insertCell().textContent = `x${part.station}`;
    tr.insertCell().textContent = part.draft.toFixed(2);
    tr.insertCell().textContent = String(part.water.depth);
    tr.insertCell().textContent = part.top.toFixed(2);
    tr.insertCell().textContent = String(part.water.ceiling);
    const bindCell = tr.insertCell();
    const span = document.createElement('span');
    span.className = `tight ${part.reason || line.margin <= 0.3 ? 'pressed' : 'clear'}`;
    span.textContent = `${line.axis === 'depth' ? 'depth' : 'overhead'} margin ${line.margin >= 0 ? '+' : ''}${line.margin.toFixed(2)}${part.reason ? ` · ${part.reason}` : ''}`;
    bindCell.append(span);
  });
  const records = entry.checks.filter(p => p.water.kind !== 'channel');
  if (!records.length) {
    crossing.textContent = '过坎证据：this beat only meets open channel stations (depth 4, ceiling 5).';
    crossing.className = 'beat-crossing none';
  } else {
    crossing.className = 'beat-crossing';
    crossing.innerHTML = '';
    const lines = records.map(p => {
      const margin = p.water.depth - p.draft;
      return `${p.region} at x${p.station} (${p.water.kind}, tide ${p.water.tide}): draft ${p.draft.toFixed(2)} / depth ${p.water.depth} · margin ${margin >= 0 ? '+' : ''}${margin.toFixed(2)} · ${p.reason ? `BLOCKED ${p.reason}` : 'CLEARED 过坎'}`;
    });
    crossing.textContent = `过坎证据：${lines.join(' ｜ ')}`;
  }
}

function renderAttempts() {
  const panel = get('attempts-panel');
  panel.hidden = !attempts.length;
  const body = get('attempts-body');
  body.replaceChildren();
  for (const attempt of [...attempts].reverse()) {
    const tr = body.insertRow();
    tr.insertCell().textContent = `held beat ${attempt.heldTurn}`;
    const pose = attempt.proposed;
    tr.insertCell().textContent = pose
      ? `proposed beat ${pose.turn} · center x${pose.position} · load ${pose.load}`
      : `illegal command ${JSON.stringify(attempt.cmd)}`;
    tr.insertCell().textContent = pose ? cwFull(pose.cw ?? 0) : '—';
    const reasonCell = tr.insertCell();
    const tag = document.createElement('span');
    tag.className = 'rolled-tag';
    tag.textContent = 'ROLLED BACK';
    const reason = document.createElement('span');
    reason.className = 'attempt-reason';
    reason.textContent = attempt.reason;
    reasonCell.append(tag, reason);
  }
}

function renderLog() {
  const log = get('log');
  log.replaceChildren();
  for (const entry of [...state.history].reverse()) {
    const checks = entry.checks;
    const tr = document.createElement('tr');
    if (checks.some(part => part.water.kind !== 'channel')) tr.className = 'cross-row';
    tr.append(td(String(entry.turn)));
    const actionCell = td('', 'act');
    let label = actionLabel[entry.action.type] ?? entry.action.type;
    if (entry.action.type === 'shift' || entry.action.type === 'combo') {
      label += ` (δ${entry.action.delta > 0 ? '+' : ''}${entry.action.delta})`;
    }
    actionCell.textContent = label;
    tr.append(actionCell);
    tr.append(td(cwShort(entry.cw ?? 0), 'cw'));
    tr.append(td(`phase ${phase(entry.turn)}`));
    tr.append(td(checks.map(p => p.draft.toFixed(2)).join(' · '), 'burden'));
    const binding = entry.binding;
    const bindCell = td(binding
      ? `${binding.region}@x${binding.station} ${binding.axis === 'depth' ? 'depth' : 'top'} m${binding.margin >= 0 ? '+' : ''}${binding.margin.toFixed(2)}`
      : '—', 'binding');
    if (binding && binding.margin <= 0.3) bindCell.classList.add('hot');
    tr.append(bindCell);
    const slots = assign(entry.load).map((item, i) => {
      const span = document.createElement('span');
      span.className = `cargo-${item.id === '.' ? '.' : item.id.toLowerCase()}`;
      span.textContent = item.id === '.' ? '·' : item.id;
      span.title = `${['Stern', 'Mid', 'Bow'][i]}: ${item.label}`;
      return span;
    });
    const slotCell = td('');
    slotCell.append(...slots);
    tr.append(slotCell);
    const report = checks.filter(part => part.water.kind !== 'channel').map(part => {
      const margin = part.water.depth - part.draft;
      return `${part.region} x${part.station} ${part.water.kind} t${part.water.tide}: ${part.draft.toFixed(2)}/${part.water.depth}${part.reason ? ' BLOCK' : ` ok(m${margin.toFixed(2)})`}`;
    }).join('；');
    tr.append(td(report || 'Open channel 开阔段', 'ev'));
    log.append(tr);
  }
}

function renderRail() {
  const hasRail = Boolean(chart.rail);
  const railBox = get('rail-panel');
  railBox.classList.toggle('no-rail', !hasRail);
  const locked = orders[order]?.rail === 'locked';
  railBox.classList.toggle('locked', Boolean(locked));
  get('rail-chart-note').textContent = hasRail ? 'Low Sill only' : '';
  const cw = state.cw ?? 0;
  for (const btn of document.querySelectorAll('.rail-notch')) {
    btn.classList.toggle('active', Number(btn.dataset.d) === cw);
    btn.disabled = !hasRail || locked || state.position === chart.berth;
  }
  get('cw-step-down').disabled = !hasRail || locked || state.position === chart.berth || cw <= -1;
  get('cw-step-up').disabled = !hasRail || locked || state.position === chart.berth || cw >= 1;
  get('cw-combine').disabled = !hasRail || locked || state.position === chart.berth;
  const profile = measure(state.load, cw);
  get('cw-readout').textContent = hasRail
    ? `Current CW 当拍配重：${cwShort(cw)} ｜ cargo moment ${profile.cargoMoment} + rail ${profile.counterMoment >= 0 ? '+' : ''}${profile.counterMoment} = ${profile.moment} ｜ center draft ${profile.centerDraft}`
    : 'This route has no counterweight rail; trim follows cargo only.';
  const comboEl = get('combo-count');
  const maxCombos = orders[order]?.maxCombos;
  if (maxCombos === undefined) comboEl.textContent = `${comboCount(state)} combined beat(s)`;
  else comboEl.textContent = `${comboCount(state)} / ${maxCombos}`;
}

function render() {
  get('chart').value = chart.id;
  get('load').value = state.load;
  get('order').value = order;
  get('clock').textContent = `Beat/turn ${state.turn} · Tide phase ${phase(state.turn)}`;
  get('order-detail').textContent = orders[order].detail;
  const verdict = assess(chart, state, order);
  get('delivery').textContent = verdict.message;
  get('delivery').dataset.state = verdict.state;
  renderChecklist(verdict);
  renderCrossOrders();
  get('reload-cargo').disabled = state.position !== chart.start || get('load').value === state.load;
  get('advance').disabled = state.position === chart.berth;
  get('wait').disabled = state.position === chart.berth;
  get('undo').disabled = !state.history.length;
  showSections(get('clearance'), testPose(chart, state));
  get('refusal').hidden = !failure;
  get('refusal-summary').textContent = failure?.reason || '';
  if (failure?.proposed && Number.isInteger(failure.proposed.cw)) {
    const p = failure.proposed;
    const pm = measure(p.load, p.cw);
    get('refusal-cw').textContent = `Proposed counterweight 拟试配重：${cwFull(p.cw)} ｜ proposed beat ${p.turn} · center x${p.position} · proposed trim moment ${pm.moment} (cargo ${pm.cargoMoment} + rail ${pm.counterMoment >= 0 ? '+' : ''}${pm.counterMoment})。State, slots, CW and tide stay at beat ${state.turn}.`;
  } else {
    get('refusal-cw').textContent = failure ? 'No valid whole-ship pose was produced for this command; nothing was submitted.' : '';
  }
  showSections(get('refusal-rows'), failure?.checks || [], true);
  renderRail();
  renderBeatInspector();
  renderAttempts();
  renderLog();
  draw();
}

function command(cmd) {
  const result = move(chart, state, cmd);
  if (result.accepted) {
    failure = null;
    state = result.state;
    selectedBeat = state.history.length ? state.history[state.history.length - 1].turn : null;
    note(`Beat ${state.turn} accepted (${actionLabel[cmd.type] ?? cmd.type}).`);
  } else {
    failure = result;
    attempts.push({
      id: attempts.length + 1, cmd, heldTurn: state.turn,
      proposed: result.proposed ?? null, reason: result.reason, checks: result.checks ?? [],
    });
    note(`Refused — last pose, three cargo slots, counterweight and tide hold at beat ${state.turn}. ${result.reason}`, true);
  }
  render();
  return result;
}

function rejectPolicy(reason, cmd) {
  const result = {accepted: false, state, reason, checks: [], proposed: null};
  failure = result;
  attempts.push({id: attempts.length + 1, cmd, heldTurn: state.turn, proposed: null, reason, checks: []});
  note(reason, true);
  render();
}

function begin(id = chart.id, orderId) {
  chart = findChart(id);
  const nextOrder = orderId ?? chart.defaultOrder;
  order = orders[nextOrder] ? nextOrder : chart.defaultOrder;
  state = chart.rail ? atBerth(chart, {load: BENCH_LOAD, cw: 0}) : atBerth(chart);
  failure = null;
  attempts = [];
  selectedBeat = null;
  get('cw-combine').checked = false;
  note();
  render();
}

function emitRail(delta) {
  if (!chart.rail) return;
  if (orders[order]?.rail === 'locked') {
    rejectPolicy(`Sealed-rail receipt (封轨单): the counterweight rail is sealed at Mid — no notch move is allowed on this work order.`, {type: 'shift', delta});
    return;
  }
  const combined = get('cw-combine').checked;
  command(combined ? {type: 'combo', delta} : {type: 'shift', delta});
}

function loadPlan(kind) {
  const spec = kind === 'sealed'
    ? {receipt: 'sealed', commands: sealedPlan}
    : {receipt: 'express', commands: expressPlan};
  chart = findChart('sill');
  order = spec.receipt;
  state = atBerth(chart, {load: BENCH_LOAD, cw: 0});
  failure = null;
  attempts = [];
  selectedBeat = null;
  get('cw-combine').checked = false;
  render();
  for (const cmd of spec.commands) {
    const result = command(cmd);
    if (!result.accepted) {
      note(`Canonical ${kind} script stopped at beat ${state.turn + 1}: ${result.reason}`, true);
      return;
    }
  }
  const verdict = assess(chart, state, order);
  note(`Canonical ${kind} script complete — verification: ${verdict.state} at beat ${state.turn}. ${verdict.message}`, verdict.state !== 'accepted');
}

function stagePilot() {
  chart = findChart('sill');
  order = 'express';
  state = atBerth(chart, {load: BENCH_LOAD, cw: 0});
  failure = null;
  attempts = [];
  selectedBeat = null;
  get('cw-combine').checked = false;
  render();
  for (const cmd of expressToBeat5) {
    const result = command(cmd);
    if (!result.accepted) return;
  }
  command(pilotCommand);
  note('Pilot rolled back as specified: the boat holds at beat 5 (turn 5 · center x5 · CW Head). The proposed in-place shift to Mid would be beat 6 at tide phase 2: Stern stays at x4 with draft 2.50 against shallow depth 2.25. Continue the original plan by ticking Combine and shifting Head→Mid (the beat-6 combined move advances to x6 and clears).', true);
}

get('chart').addEventListener('change', e => begin(e.target.value));
get('load').addEventListener('change', e => {
  get('reload-cargo').disabled = e.target.value === state.load || state.position !== chart.start;
});
get('order').addEventListener('change', e => {
  const id = e.target.value;
  const def = orders[id];
  if (def?.chart && def.chart !== chart.id) {
    begin(def.chart, id);
  } else {
    order = id;
    failure = null;
    note();
    render();
  }
});
get('reload-cargo').addEventListener('click', () => command({type: 'load', code: get('load').value}));
get('advance').addEventListener('click', () => command({type: 'advance'}));
get('wait').addEventListener('click', () => command({type: 'wait'}));
get('reset').addEventListener('click', () => begin(chart.id, order));
get('undo').addEventListener('click', () => {
  state = undo(chart, state);
  failure = null;
  selectedBeat = state.history.length ? state.history[state.history.length - 1].turn : null;
  note('Last accepted beat undone; the true history and manifest were rebuilt.');
  render();
});
get('save').addEventListener('click', () => {
  try {
    localStorage.setItem(sessionKey, encode(chart, state, order));
    note(`Saved ${chart.label} / ${orders[order].title} at beat ${state.turn} (actions and manifest).`);
  } catch (error) { note(error.message, true); }
});
get('open').addEventListener('click', () => {
  try {
    const saved = localStorage.getItem(sessionKey);
    if (!saved) throw new RangeError('Save a voyage before reopening.');
    const restored = decode(saved);
    chart = restored.chart;
    order = restored.order;
    state = restored.state;
    failure = null;
    attempts = [];
    selectedBeat = state.history.length ? state.history[state.history.length - 1].turn : null;
    note(`Opened ${chart.label} / ${orders[order].title} at beat ${state.turn}.`);
    render();
  } catch (error) { note(error.message, true); }
});
get('download').addEventListener('click', () => {
  try {
    const packet = downloadEvidence(chart, state, order, attempts);
    note(`Downloaded evidence JSON: ${packet.beats.length} beats, ${packet.crossingEvidence.length} crossing records, ${packet.rolledBackPilots.length} rolled-back pilot(s) — pilots are flagged crossed:false.`);
  } catch (error) { note(error.message, true); }
});
get('cw-step-down').addEventListener('click', () => emitRail(-1));
get('cw-step-up').addEventListener('click', () => emitRail(+1));
for (const btn of document.querySelectorAll('.rail-notch')) {
  btn.addEventListener('click', () => {
    const target = Number(btn.dataset.d);
    const current = state.cw ?? 0;
    if (target === current) { note('The counterweight is already on this notch.'); return; }
    const delta = target - current;
    if (Math.abs(delta) !== 1) {
      btn.classList.add('jump-blocked');
      setTimeout(() => btn.classList.remove('jump-blocked'), 420);
      command({type: 'shift', delta});
      return;
    }
    emitRail(delta);
  });
}
get('beat-picker').addEventListener('change', e => {
  selectedBeat = Number(e.target.value);
  renderBeatInspector();
});
get('plan-express').addEventListener('click', () => loadPlan('express'));
get('plan-sealed').addEventListener('click', () => loadPlan('sealed'));
get('plan-pilot').addEventListener('click', stagePilot);

new ResizeObserver(draw).observe(get('diagram'));
begin('sill', 'express');
