import {crossing} from './channel.mjs';
import {assign} from './cargo.mjs';
import {measure} from './trim.mjs';
import {atBerth, move} from './voyage.mjs';
import {encode} from './history.mjs';

// Two paper books describe one physical voyage:
//   the shore gauge book only notes a hull section while it passes a gauged
//   (sill or arch) station, and stamps it with the turn's real tide phase;
//   the centre/cargo book logs the midship station and the actual cargo
//   arrangement on every turn, except for a single torn-out page.
export const regions = Object.freeze(['Stern', 'Midship', 'Bow']);
const indexOfRegion = region => {
  const index = regions.indexOf(region);
  if (index < 0) throw new RangeError('A shore entry names a Stern, Midship or Bow section.');
  return index;
};

function wholeTurn(turn) {
  if (!Number.isInteger(turn) || turn < 1) throw new RangeError('Book pages use whole turns starting at 1.');
  return turn;
}

// Extract the shore gauge book from a fully replayed voyage: one entry per
// section per turn while that section occupies a non-channel gauged station.
export function gaugeReadings(chart, state) {
  if (chart.id !== state.chart) throw new RangeError('The voyage belongs to a different chart.');
  const entries = [];
  for (const entry of state.history) {
    for (const check of entry.checks) {
      if (check.water.kind === 'channel') continue;
      entries.push({turn: entry.turn, region: check.region, station: check.station,
        draft: check.draft, depth: check.water.depth, tide: check.water.tide});
    }
  }
  return entries;
}

// Extract the centre/cargo book, optionally tearing out one page.
export function centreEntries(chart, state, missingTurn = null) {
  if (chart.id !== state.chart) throw new RangeError('The voyage belongs to a different chart.');
  if (missingTurn !== null) wholeTurn(missingTurn);
  return state.history
    .filter(entry => entry.turn !== missingTurn)
    .map(entry => ({turn: entry.turn, centre: entry.position, load: entry.load}));
}

// Build the teaching dossier: a complete shore gauge book plus a centre book
// with exactly one missing page. The missing page is deliberately chosen in
// the pre-departure loiter so two action prefixes stay compatible.
export function buildDossier(chart, state, missingTurn) {
  wholeTurn(missingTurn);
  if (!state.history.some(entry => entry.turn === missingTurn)) {
    throw new RangeError('The torn page must belong to the logged voyage.');
  }
  return {chart: chart.id, missingTurn,
    gauge: gaugeReadings(chart, state),
    centre: centreEntries(chart, state, missingTurn)};
}

// Check a single shore entry against the original channel and the actual
// draft implied by the load that was on board at that turn. Each section is
// measured at the station its own hull occupied on that turn, never at the
// midship station. Returns a human contradiction reason, or '' when sound.
export function auditGauge(chart, entry, load) {
  if (!entry || typeof entry !== 'object') return 'A shore entry needs turn, region and station.';
  const turn = wholeTurn(entry.turn);
  const index = indexOfRegion(entry.region);
  assign(load);
  const profile = measure(load);
  const section = profile.sections[index];
  const station = entry.station;
  const water = crossing(chart, station, turn);
  if (!water) return `Turn ${turn}: station ${station} is outside the channel.`;
  if (water.kind === 'channel') return `Turn ${turn}: station ${station} has no shore gauge.`;
  if (entry.tide !== water.tide) return `Turn ${turn}: the entry tide ${entry.tide} is incompatible with the real tide ${water.tide}.`;
  if (entry.depth !== water.depth) return `Turn ${turn}: the gauged depth ${entry.depth} is incompatible with the real tide ${water.tide} (${water.depth}).`;
  if (entry.draft !== section.draft) return `Turn ${turn}: the section draft ${entry.draft} does not match the actual ${load} draft ${section.draft}.`;
  return '';
}

function loadAt(centre, turn) {
  const page = centre.find(entry => entry.turn === turn);
  return page ? page.load : null;
}

function validateDossier(chart, dossier) {
  if (!dossier || typeof dossier !== 'object') throw new RangeError('A dossier holds two paper books.');
  if (dossier.chart !== chart.id) throw new RangeError('The books belong to a different chart.');
  if (dossier.missingTurn !== null) wholeTurn(dossier.missingTurn);
  if (dossier.pageTurn !== undefined) wholeTurn(dossier.pageTurn);
  for (const book of ['gauge', 'centre']) {
    if (!Array.isArray(dossier[book])) throw new RangeError(`The ${book} book is a list of pages.`);
  }
  const turns = new Set();
  for (const page of dossier.centre) {
    wholeTurn(page.turn);
    if (turns.has(page.turn)) throw new RangeError('The centre book logs each turn at most once.');
    turns.add(page.turn);
    if (!Number.isInteger(page.centre)) throw new RangeError('A centre page records a whole midship station.');
    assign(page.load);
  }
  if (dossier.missingTurn !== null && turns.has(dossier.missingTurn)) throw new RangeError('The missing page cannot also appear in the centre book.');
  const seen = new Set();
  for (const entry of dossier.gauge) {
    wholeTurn(entry.turn);
    indexOfRegion(entry.region);
    const key = `${entry.turn}:${entry.region}`;
    if (seen.has(key)) throw new RangeError('Each section is gauged at most once on a turn.');
    seen.add(key);
  }
}

function shared(values) {
  return values.every(value => value === values[0]) ? values[0] : null;
}

// Re-enact every action sequence that both books still permit. The original
// channel module supplies tide and clearance; the actual drafts come from
// measure(); the voyage module enforces that cargo is only moved at the
// loading dock. Results are hypotheses (status 'ambiguous' or
// 'contradiction'), never official arrival history.
export function reconstruct(chart, dossier) {
  validateDossier(chart, dossier);
  const {missingTurn, gauge, centre} = dossier;
  // The torn page stays the boundary of the ambiguous prefix even after a
  // real-ship record fills it in. A fully complete book has no boundary.
  const supplied = missingTurn === null;
  const boundary = missingTurn ?? dossier.pageTurn ?? 0;
  const horizon = centre.reduce((last, page) => Math.max(last, page.turn), 0);

  // Audit every surviving shore entry up front using the load shown by the
  // centre book on that turn (the torn page is a dock turn with no gauge).
  for (const entry of gauge) {
    const load = loadAt(centre, entry.turn);
    if (!load) return {status: 'contradiction', reason: `Turn ${entry.turn}: a shore entry exists for a page the centre book does not show.`, candidates: []};
    const reason = auditGauge(chart, entry, load);
    if (reason) return {status: 'contradiction', reason, candidates: []};
  }

  // Only cargo codes the paper trail actually mentions may appear in a
  // hypothesis; the missing page cannot smuggle in an unlogged arrangement.
  const allowedLoads = [...new Set(centre.map(page => page.load))];
  const gaugeAt = turn => gauge.filter(entry => entry.turn === turn);
  const queue = [{state: atBerth(chart), actions: []}];
  const leaves = [];

  while (queue.length) {
    const node = queue.shift();
    const turn = node.state.turn;
    if (turn >= horizon) {
      leaves.push(node);
      continue;
    }
    const commands = [{type: 'advance'}, {type: 'wait'},
      ...(node.state.position === chart.start
        ? allowedLoads.filter(code => code !== node.state.load).map(code => ({type: 'load', code}))
        : [])];
    for (const command of commands) {
      const result = move(chart, node.state, command);
      if (!result.accepted) continue;
      const next = result.state;
      const page = centre.find(entry => entry.turn === next.turn);
      if (page && (page.centre !== next.position || page.load !== next.load)) continue;
      // Before the page is supplied, the torn turn is the only turn the
      // centre book is allowed not to cover.
      if (!page && !(next.turn === boundary && !supplied)) continue;
      const expected = gaugeAt(next.turn);
      const actual = gaugeReadings(chart, {...next, history: [next.history.at(-1)]});
      const same = expected.length === actual.length && expected.every((entry, i) => {
        const found = actual[i];
        return found && entry.region === found.region && entry.station === found.station &&
          entry.draft === found.draft && entry.depth === found.depth && entry.tide === found.tide;
      });
      if (!same) continue;
      queue.push({state: next, actions: [...node.actions, command]});
    }
  }

  // The ambiguous prefix covers every turn before the first page the centre
  // book still shows. With a torn turn 1 page the first surviving page is
  // turn 2, so the two loiter turns form the prefix; once the page is
  // supplied, or in a complete book, every turn has a page and only the
  // pre-log state precedes it.
  const firstSeen = centre.reduce((first, page) => Math.min(first, page.turn), Infinity);
  const prefixLength = Number.isFinite(firstSeen) && !supplied ? firstSeen : 0;
  const candidates = leaves
    .map(node => ({
      actions: node.actions,
      prefix: node.actions.slice(0, prefixLength),
      load: node.state.load,
      finalCentre: node.state.position,
      finalTurn: node.state.turn,
      // The book view: while a page is torn, no hypothesis is allowed to
      // silently fill it in.
      centreLog: supplied && !dossier.pageTurn ? centreEntries(chart, node.state)
        : centreEntries(chart, node.state, boundary),
    }))
    .sort((a, b) => JSON.stringify(a.prefix).localeCompare(JSON.stringify(b.prefix)));

  if (!candidates.length) {
    return {status: 'contradiction', reason: 'No sequence of real sailing actions satisfies both paper books.', candidates: []};
  }
  const facts = {
    load: shared(candidates.map(candidate => candidate.load)),
    finalCentre: shared(candidates.map(candidate => candidate.finalCentre)),
    finalTurn: shared(candidates.map(candidate => candidate.finalTurn)),
    centreLog: candidates.length === 1 ? candidates[0].centreLog : null,
  };
  const missing = {
    turn: supplied ? null : boundary,
    question: !supplied && candidates.length > 1
      ? `Confirm the centre book page for turn ${boundary}: the load code on board at the loading dock.`
      : null,
  };
  return {status: candidates.length > 1 ? 'ambiguous' : 'recovered', candidates, facts, missing};
}

// A handoff may confirm only the facts every surviving hypothesis shares.
export function handoff(result) {
  if (result.status === 'contradiction') return {confirmed: {}, note: result.reason};
  return {confirmed: {...result.facts}, note: result.status === 'ambiguous'
    ? `Partial handoff: ${result.candidates.length} action prefixes remain compatible; the torn page is not history.`
    : 'The books pin down one complete action sequence.'};
}

// The one real-ship record worth checking to finish a recovery: the torn
// centre-book page itself. Which page to ask for is left to this call.
export function recordNeeded(result) {
  if (result.status !== 'ambiguous' || result.missing.turn === null) return null;
  return {book: 'centre', turn: result.missing.turn, fields: ['centre', 'load'], question: result.missing.question};
}

function withPage(dossier, page) {
  if (!page || page.turn !== dossier.missingTurn) {
    throw new RangeError('The extra record must be the torn centre-book page.');
  }
  wholeTurn(page.turn);
  if (!Number.isInteger(page.centre)) throw new RangeError('The recovered page needs a whole midship station.');
  assign(page.load);
  return {...dossier, pageTurn: dossier.missingTurn, missingTurn: null,
    centre: [...dossier.centre, page].sort((a, b) => a.turn - b.turn)};
}

// Re-run the recovery once one real-ship record is supplied.
export function supplyPage(chart, dossier, page) {
  return reconstruct(chart, withPage(dossier, page));
}

// A reconstruction only becomes an official voyage when the books leave a
// single hypothesis. Ambiguous or contradicted reconstructions are refused,
// so a guess can never be auto-promoted into arrival history.
export function commitReconstruction(chart, result, order) {
  if (result.status !== 'recovered' || result.candidates.length !== 1) {
    throw new RangeError('Only a fully recovered, unambiguous voyage can enter official history.');
  }
  const [candidate] = result.candidates;
  let state = atBerth(chart);
  for (const command of candidate.actions) {
    const outcome = move(chart, state, command);
    if (!outcome.accepted) throw new RangeError(outcome.reason);
    state = outcome.state;
  }
  return encode(chart, state, order);
}
