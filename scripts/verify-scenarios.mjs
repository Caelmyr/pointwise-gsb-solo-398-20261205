#!/usr/bin/env node
// Independent scenario verifier for the Trim Dock counterweight receipts.
// Usage: node scripts/verify-scenarios.mjs
import {expressTrial, sealedTrial, pilotTrial} from '../src/scenarios.mjs';
import {assess} from '../src/orders.mjs';

const fmt = n => Number(n).toFixed(2);
const line = (label, state, verdict) => {
  console.log(`\n=== ${label} ===`);
  console.log(`verdict: ${verdict.state} — ${verdict.message}`);
  for (const d of verdict.dimensions) console.log(`  [${d.ok ? 'ok' : 'XX'}] ${d.label}: ${d.detail}`);
  for (const e of state.history) {
    const burdens = e.checks.map(p => `${p.region[0]}@x${p.station} d${fmt(p.draft)}/w${p.water.depth}${p.reason ? ' BLOCK' : ''}`).join('  ');
    const cross = e.checks.filter(p => p.water.kind !== 'channel')
      .map(p => `${p.region}@x${p.station} ${p.water.kind} t${p.water.tide} ${fmt(p.draft)}/${p.water.depth}`).join('; ');
    console.log(`beat ${e.turn} ${e.action.type}${e.action.delta ? `(δ${e.action.delta > 0 ? '+' : ''}${e.action.delta})` : ''} p${e.position} cw${e.cw} tide${e.turn % 4} | ${burdens}${cross ? ` || CROSS ${cross}` : ''}`);
  }
};

const express = expressTrial();
line('EXPRESS 快递单 (7 beats, ≤2 combos)', express.state, express.verdict);
const sealed = sealedTrial();
line('SEALED-RAIL 封轨单 (9 beats, CW locked)', sealed.state, sealed.verdict);

const pilot = pilotTrial();
console.log('\n=== REQUESTED PILOT after Express beat 5: in-place Head→Mid ===');
console.log(`accepted: ${pilot.result.accepted}`);
console.log(`reason: ${pilot.result.reason}`);
console.log(`proposed: beat ${pilot.result.proposed.turn}, center x${pilot.result.proposed.position}, cw=${pilot.result.proposed.cw}`);
for (const p of pilot.result.checks) {
  console.log(`  ${p.region}@x${p.station}: draft ${fmt(p.draft)} vs depth ${p.water.depth} (tide ${p.water.tide}) top ${fmt(p.top)} vs ceiling ${p.water.ceiling} — ${p.reason || 'clear'}`);
}
console.log(`held state still at turn ${pilot.atBeat5.turn}, position ${pilot.atBeat5.position}, cw ${pilot.atBeat5.cw}, history ${pilot.atBeat5.history.length} beats`);

console.log('\n=== Cross-order re-verification of the same true trajectories ===');
console.log('express script under sealed:', assess(express.chart, express.state, 'sealed').state);
console.log('sealed script under express:', assess(sealed.chart, sealed.state, 'express').state);

const ok = express.verdict.state === 'accepted'
  && sealed.verdict.state === 'accepted'
  && pilot.result.accepted === false
  && assess(express.chart, express.state, 'sealed').state === 'refused'
  && assess(sealed.chart, sealed.state, 'express').state === 'refused';
console.log(`\nSPEC VERIFICATION ${ok ? 'PASSED' : 'FAILED'}`);
process.exit(ok ? 0 : 1);
