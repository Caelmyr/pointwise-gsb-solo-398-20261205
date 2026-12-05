// DOM wiring for the Shared dock scheduler panel. All scheduling logic lives in
// src/dock.mjs (pure, tested); this module only renders its result.
import {
  arrange, makeScenario, PRESETS, DEFAULT_CONTROLS, reasonMessage,
  notableChecks, SHIP_SPECS, SERVICE_TURNS, MAIN_DOCK, BACKUP_POINT,
} from './dock.mjs';
import {describeLoad} from './cargo.mjs';

const $ = id => document.getElementById(id);
const ORDER_COLOR = {promise: '#f2c779', stern: '#81c4a8'};
const ORDER_LABEL = {promise: 'Promise', stern: 'Stern'};
const ORDER_SHORT = {promise: 'P', stern: 'S'};

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function scrollFrame(table) {
  const frame = h('div', 'table-scroll');
  frame.appendChild(table);
  return frame;
}

function readControls() {
  const num = (id, fallback) => {
    const value = Number($(id).value);
    return Number.isFinite(value) ? value : fallback;
  };
  return {
    promiseDeadline: num('dock-deadline', DEFAULT_CONTROLS.promiseDeadline),
    sillDeparture: num('dock-dep-sill', 0),
    archDeparture: num('dock-dep-arch', 0),
    backupAvailable: $('dock-backup').checked,
    reverify: $('dock-reverify').checked,
  };
}

function writeControls(controls) {
  $('dock-deadline').value = controls.promiseDeadline ?? DEFAULT_CONTROLS.promiseDeadline;
  $('dock-dep-sill').value = controls.sillDeparture ?? 0;
  $('dock-dep-arch').value = controls.archDeparture ?? 0;
  $('dock-backup').checked = controls.backupAvailable ?? true;
  $('dock-reverify').checked = controls.reverify ?? true;
}

function controlsMatchPreset(controls, presetKey) {
  const expected = {...DEFAULT_CONTROLS, ...(PRESETS[presetKey]?.controls ?? {})};
  return Number(controls.promiseDeadline) === Number(expected.promiseDeadline)
    && Number(controls.sillDeparture) === Number(expected.sillDeparture)
    && Number(controls.archDeparture) === Number(expected.archDeparture)
    && Boolean(controls.backupAvailable) === Boolean(expected.backupAvailable)
    && Boolean(controls.reverify) === Boolean(expected.reverify);
}

function syncPresetSelect() {
  const controls = readControls();
  const select = $('dock-preset');
  const match = Object.keys(PRESETS).find(key => controlsMatchPreset(controls, key));
  select.value = match ?? 'custom';
}

function applyPreset(key) {
  const preset = PRESETS[key];
  if (!preset) return;
  writeControls({...DEFAULT_CONTROLS, ...preset.controls});
  $('dock-preset').value = key;
  render();
}

function evidenceTable(track) {
  const rows = notableChecks(track);
  const table = h('table', 'dock-evidence');
  const thead = h('thead');
  const headRow = h('tr');
  for (const label of ['Global beat', 'Hull', 'Station', 'Crossing', 'Draft / depth', 'Top / ceiling', 'Check']) {
    headRow.appendChild(h('th', null, label));
  }
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = h('tbody');
  for (const row of rows) {
    const tr = h('tr', row.reason ? 'bad-row' : '');
    tr.append(
      h('td', null, String(row.globalTurn)),
      h('td', null, row.region),
      h('td', null, String(row.station)),
      h('td', null, row.kind === 'sill' ? `Low Sill sill (tide ${row.tide})` : 'Low Arch arch'),
      h('td', null, row.kind === 'arch' ? '—' : `${row.draft} / ${row.depth}`),
      h('td', null, row.kind === 'arch' ? `${row.top} / ${row.ceiling}` : '—'),
      h('td', null, row.reason || 'Clear'),
    );
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  return scrollFrame(table);
}

function failureTable(track) {
  const checks = track.failure.checks ?? [];
  const table = h('table', 'dock-evidence');
  const thead = h('thead');
  const headRow = h('tr');
  for (const label of ['Hull', 'Station', 'Draft / depth', 'Top / ceiling', 'Check']) headRow.appendChild(h('th', null, label));
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = h('tbody');
  for (const part of checks) {
    const tr = h('tr', part.reason ? 'bad-row' : '');
    tr.append(
      h('td', null, part.region),
      h('td', null, String(part.station)),
      h('td', null, `${part.draft} / ${part.water?.depth ?? '—'}`),
      h('td', null, `${part.top} / ${part.water?.ceiling ?? '—'}`),
      h('td', null, part.reason || 'Clear'),
    );
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  return scrollFrame(table);
}

function renderFleet(result) {
  const wrap = $('dock-fleet');
  wrap.replaceChildren();
  for (const ship of result.scenario.ships) {
    const track = result.tracks.get(ship.id);
    const spec = SHIP_SPECS[ship.id];
    const card = h('div', `fleet-card ${track.ok ? '' : 'fleet-bad'}`);
    const title = h('div', 'fleet-title');
    title.appendChild(h('strong', null, spec.name));
    title.appendChild(h('span', 'fleet-origin', `from ${spec.origin} · chart ${track.chart.id}`));
    card.appendChild(title);

    if (track.ok) {
      card.appendChild(h('p', 'fleet-meta', `Manifest ${track.startLoad} — ${describeLoad(track.startLoad)}`));
      card.appendChild(h('p', 'fleet-meta fleet-arrival',
        `Departure beat ${track.departure} · ${track.arrivalLocal} sailing turns · reached berth 7 on global beat ${track.arrivalGlobal}`));
      card.appendChild(evidenceTable(track));
    } else {
      card.appendChild(h('p', 'fleet-meta fleet-arrival',
        `Departure beat ${track.departure} · the planned track is not voyage-valid`));
      card.appendChild(h('p', 'dock-fail', `Refused on global beat ${track.failure.globalTurn}: ${track.failure.reason}`));
      if ((track.failure.checks ?? []).length) card.appendChild(failureTable(track));
    }
    wrap.appendChild(card);
  }
}

function addGridlines(trackEl, H) {
  for (let t = 0; t <= H; t += 1) {
    const line = h('span', 'tl-gridline');
    line.style.left = `${(t / H) * 100}%`;
    trackEl.appendChild(line);
  }
}

function addMarker(trackEl, beat, H, kind, tag) {
  const marker = h('div', `tl-marker ${kind}`);
  marker.style.left = `${(beat / H) * 100}%`;
  marker.appendChild(h('span', 'tl-marker-tag', tag));
  trackEl.appendChild(marker);
}

function addBlock(trackEl, reservation, H) {
  const color = ORDER_COLOR[reservation.orderId] ?? '#9fc7b8';
  const block = h('div', `tl-block ${reservation.dock === BACKUP_POINT ? 'backup' : reservation.orderId}`);
  block.style.left = `${(reservation.start / H) * 100}%`;
  block.style.width = `${((reservation.end - reservation.start) / H) * 100}%`;
  block.style.borderColor = reservation.dock === BACKUP_POINT ? '#f2c779' : color;
  block.title = `${reservation.orderId} on ${reservation.dock}: beats ${reservation.start}–${reservation.end}`;
  block.appendChild(h('span', 'tl-block-full', `${ORDER_LABEL[reservation.orderId] ?? reservation.orderId} ${reservation.start}–${reservation.end}`));
  block.appendChild(h('span', 'tl-block-short', ORDER_SHORT[reservation.orderId] ?? '·'));
  trackEl.appendChild(block);
}

function renderTimeline(result) {
  const ends = result.reservations.map(r => r.end ?? 0);
  const beats = [...result.tracks.values()].map(t => (t.ok ? t.arrivalGlobal : t.failure?.globalTurn ?? 0));
  const H = Math.max(14, ...ends.map(e => e + 1), ...beats.map(b => b + 2));
  const wrap = $('dock-timeline');
  wrap.replaceChildren();

  const ruler = h('div', 'tl-ruler');
  ruler.appendChild(h('span', 'tl-ruler-label', 'global beat'));
  const rulerTrack = h('div', 'tl-ruler-track');
  for (let t = 0; t <= H; t += 2) {
    const tick = h('span', 'tl-tick', String(t));
    tick.style.left = `${(t / H) * 100}%`;
    rulerTrack.appendChild(tick);
  }
  ruler.appendChild(rulerTrack);
  wrap.appendChild(ruler);

  const rows = [
    {label: 'Low Sill track', render: trackEl => {
      const t = result.tracks.get('sill');
      if (t?.ok) addMarker(trackEl, t.arrivalGlobal, H, 'arrival', `arrive ${t.arrivalGlobal}`);
      else addMarker(trackEl, t.failure.globalTurn, H, 'fail', `refused ${t.failure.globalTurn}`);
    }},
    {label: 'Low Arch track', render: trackEl => {
      const t = result.tracks.get('arch');
      if (t?.ok) addMarker(trackEl, t.arrivalGlobal, H, 'arrival', `arrive ${t.arrivalGlobal}`);
      else addMarker(trackEl, t.failure.globalTurn, H, 'fail', `refused ${t.failure.globalTurn}`);
    }},
    {label: `Main dock · ${SERVICE_TURNS} beats per order`, render: trackEl => {
      const windows = result.reservations.filter(r => r.dock === MAIN_DOCK && r.start != null);
      for (const r of windows) addBlock(trackEl, r, H);
      if (!windows.length) trackEl.appendChild(h('span', 'tl-empty', 'no main-dock window in this arrangement'));
    }},
    {label: 'Backup point · secondary transfer', render: trackEl => {
      if (!result.scenario.backupAvailable) {
        trackEl.appendChild(h('span', 'tl-blocked', 'BLOCKED — backup point closed'));
        return;
      }
      const windows = result.reservations.filter(r => r.dock === BACKUP_POINT && r.start != null);
      for (const r of windows) addBlock(trackEl, r, H);
      if (!windows.length) trackEl.appendChild(h('span', 'tl-empty', 'not used'));
    }},
  ];

  for (const row of rows) {
    const rowEl = h('div', 'tl-row');
    rowEl.appendChild(h('span', 'tl-row-label', row.label));
    const trackEl = h('div', 'tl-track');
    addGridlines(trackEl, H);
    row.render(trackEl);
    rowEl.appendChild(trackEl);
    wrap.appendChild(rowEl);
  }

  const legend = $('dock-legend');
  legend.replaceChildren();
  const chips = [
    ['span', 'legend-chip', 'Promise order block', ORDER_COLOR.promise],
    ['span', 'legend-chip', 'Stern handoff block', ORDER_COLOR.stern],
    ['span', 'legend-chip legend-backup', 'Backup transfer block', null],
    ['span', 'legend-marker', 'Actual arrival / refusal', null],
  ];
  for (const [, cls, text, color] of chips) {
    const chip = h('span', cls, text);
    if (color) chip.style.borderLeftColor = color;
    legend.appendChild(chip);
  }
}

function verificationCell(outcome) {
  const cell = h('td', 'dock-verify');
  const verification = outcome.reservation?.verification;
  if (!outcome.reservation || outcome.reservation.start == null) {
    cell.appendChild(h('span', 'chip bad', 'no window'));
    return cell;
  }
  if (verification?.skipped) {
    cell.appendChild(h('span', 'chip bad', 'not re-verified'));
    return cell;
  }
  for (const check of verification?.checks ?? []) {
    cell.appendChild(h('span', `chip ${check.ok ? 'ok' : 'bad'}`, `${check.ok ? '✓' : '✗'} ${check.code.replace(/-/g, ' ')}`));
  }
  return cell;
}

function renderRows(result) {
  const tbody = $('dock-rows');
  tbody.replaceChildren();
  for (const outcome of result.outcomes) {
    const order = result.scenario.orders.find(o => o.id === outcome.orderId);
    const tr = h('tr', outcome.delivered ? 'row-delivered' : 'row-undelivered');
    tr.appendChild(h('td', null, `${order.name} (${order.id})`));
    const shipCell = h('td');
    shipCell.appendChild(h('div', null, SHIP_SPECS[order.shipId].name));
    shipCell.appendChild(h('div', 'cell-sub', outcome.arrivalBeat == null
      ? 'track never reached berth' : `actual arrival beat ${outcome.arrivalBeat}`));
    tr.appendChild(shipCell);
    const slot = outcome.slot;
    const slotCell = h('td');
    if (!slot.required) {
      slotCell.textContent = 'No slot requirement';
    } else {
      slotCell.appendChild(h('span', slot.directReady ? 'slot-ok' : 'slot-bad',
        `${slot.slotName}: ${slot.heldName} — ${slot.directReady ? 'direct unload ready' : `needs ${slot.cargoName}`}`));
    }
    tr.appendChild(slotCell);
    const res = outcome.reservation;
    tr.appendChild(h('td', null, res?.start == null ? '—' : res.dock === MAIN_DOCK ? 'Main dock (shared)' : 'Backup point'));
    tr.appendChild(h('td', 'num', res?.start == null ? '—' : `${res.start}–${res.end} (${res.duration} beats)`));
    tr.appendChild(h('td', 'num', res?.waitBeats == null ? '—' : `${res.waitBeats} beats`));
    const deadlineCell = h('td', 'num');
    deadlineCell.textContent = String(order.deadline);
    if (res?.end != null && res.end > order.deadline) deadlineCell.className = 'num deadline-late';
    tr.appendChild(deadlineCell);
    tr.appendChild(verificationCell(outcome));
    const resultCell = h('td');
    resultCell.appendChild(h('span', `badge ${outcome.delivered ? 'ok' : 'no'}`,
      outcome.delivered ? `Delivered · beat ${res.end}` : `Not arranged · ${outcome.status}`));
    tr.appendChild(resultCell);
    tbody.appendChild(tr);
  }
}

function renderLedger(result) {
  const tbody = $('dock-ledger');
  tbody.replaceChildren();
  if (!result.ledger.length) {
    const tr = h('tr');
    const td = h('td', 'ledger-empty', 'No transfer records: every placed order used the main dock (or no order reached the port).');
    td.colSpan = 5;
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }
  for (const xfer of result.ledger) {
    const tr = h('tr', 'ledger-row');
    tr.append(
      h('td', 'num', xfer.id),
      h('td', 'num', `${xfer.openedBeat}–${xfer.closedBeat} (${xfer.turns} beats)`),
      h('td', null, `${xfer.orderId} / ${xfer.shipId}`),
      h('td', null, xfer.cargo ?? '—'),
      h('td', 'ledger-route', `${xfer.fromPoint} → ${xfer.toPoint}`),
    );
    tbody.appendChild(tr);
  }
}

function renderReasons(result) {
  const list = $('dock-reasons');
  list.replaceChildren();
  for (const outcome of result.outcomes) {
    const order = result.scenario.orders.find(o => o.id === outcome.orderId);
    const diag = result.diagnoses.find(d => d.orderId === outcome.orderId);
    const li = h('li', `reason-item ${outcome.delivered ? 'reason-ok' : 'reason-bad'}`);
    const head = h('div', 'reason-head');
    head.appendChild(h('strong', null, `${order.name} · ${order.id}`));
    head.appendChild(h('span', `badge ${outcome.delivered ? 'ok' : 'no'}`,
      outcome.delivered ? 'delivered & re-verified' : `not arranged (${outcome.status})`));
    li.appendChild(head);

    const seen = new Set();
    const reasons = [...outcome.reasons, ...(diag?.reasons ?? [])].filter(r => {
      const key = `${r.code}:${r.start ?? ''}:${r.beat ?? ''}:${r.deadline ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (outcome.delivered) {
      li.appendChild(h('p', 'reason-en reason-positive',
        `Scheduled ${outcome.reservation.dock === MAIN_DOCK ? 'on the shared main dock' : 'at the backup point'} for beats ${outcome.reservation.start}–${outcome.reservation.end}; the reservation was re-verified against the actual track and the order counts as unloaded.`));
    }
    if (!reasons.length && !outcome.delivered) {
      li.appendChild(h('p', 'reason-en', 'No feasible arrangement under the current controls.'));
    }
    for (const reason of reasons) {
      li.appendChild(h('p', 'reason-en', `• ${reasonMessage(reason, 'en')}`));
      li.appendChild(h('p', 'reason-zh', `• ${reasonMessage(reason, 'zh')}`));
    }
    list.appendChild(li);
  }

  const explored = result.candidates.length;
  const priority = result.chosen
    ? `Explored ${explored} route/priority arrangements. Chosen priority — main dock: ${result.chosen.mainPriority.join(' → ') || 'none'}; backup: ${result.chosen.backupPriority.join(' → ') || 'none'}.`
    : '';
  list.appendChild(h('li', 'reason-meta', priority));
}

function render() {
  const error = $('dock-error');
  error.hidden = true;
  try {
    const controls = readControls();
    const result = arrange(controls);
    renderFleet(result);
    renderTimeline(result);
    renderRows(result);
    renderLedger(result);
    renderReasons(result);
    $('dock-count').textContent = `${result.delivered.length}/${result.scenario.orders.length} orders delivered · ${result.ledger.length} transfer record${result.ledger.length === 1 ? '' : 's'}`;
    $('dock-count').dataset.state = result.allDelivered ? 'ok' : 'partial';
    syncPresetSelect();
  } catch (error2) {
    error.hidden = false;
    error.textContent = `Scheduler could not recompute: ${error2.message}`;
  }
}

$('dock-preset').addEventListener('change', event => {
  if (event.target.value !== 'custom') applyPreset(event.target.value);
});
for (const id of ['dock-deadline', 'dock-dep-sill', 'dock-dep-arch']) {
  $(id).addEventListener('input', () => { $('dock-preset').value = 'custom'; render(); });
}
for (const id of ['dock-backup', 'dock-reverify']) {
  $(id).addEventListener('change', () => { $('dock-preset').value = 'custom'; render(); });
}
$('dock-run').addEventListener('click', render);
$('dock-reset').addEventListener('click', () => applyPreset('sample7'));

render();
