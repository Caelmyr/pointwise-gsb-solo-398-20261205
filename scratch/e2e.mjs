import {writeFileSync} from 'node:fs';
import {atBerth, replay, move} from '/workspace/src/voyage.mjs';
import {findChart} from '/workspace/src/channel.mjs';
import {sealedPacket, openPacket, packetSource, DEEP_READING, SHALLOW_READING} from '/workspace/src/seal.mjs';
import {adoptTicket, revalidate, handoff, earlyClockGrounding} from '/workspace/src/duty.mjs';
import {encodeDuty, decodeDuty, trackCsv, shiftFile} from '/workspace/src/history.mjs';

const sill = findChart('sill');
const adv = {type:'advance'};

// ---- Ticket A: centered, packet never opened ----
{
  const packet = sealedPacket();
  const permit0 = adoptTicket(sill, atBerth(sill), packet, 'centered');
  const state = replay(sill, [{type:'load',code:'.GT'}, ...Array(7).fill(adv)]);
  const permit = revalidate(sill, state, packet, permit0);
  const h = handoff(sill, state, packet, permit);
  console.log('A centered:', h.state, '| turn', state.turn, '| load', state.load, '| gear slot', h.checks.gearSlot, '| unopened packet left:', h.checks.packetStillSealed);
  writeFileSync('/workspace/scratch/out/centered-turn8-track.csv', trackCsv(sill,state));
  writeFileSync('/workspace/scratch/out/centered-turn8-shift.json', shiftFile(sill,state,'standard',packet,permit));
  // reopen round trip
  const r = decodeDuty(encodeDuty(sill,state,'standard',packet,permit));
  console.log('A reopen: turn', r.state.turn, 'load', r.state.load, 'packet', r.packet.status, 'permit valid', r.permit.valid);
}

// ---- Ticket B: human opens packet, actual 2.75, express ----
{
  let packet = openPacket(sealedPacket(), {turn:0, reading:DEEP_READING, source:packetSource});
  const permit0 = adoptTicket(sill, atBerth(sill), packet, 'express');
  const state = replay(sill, Array(7).fill(adv));
  const permit = revalidate(sill, state, packet, permit0);
  const h = handoff(sill, state, packet, permit);
  console.log('B express :', h.state, '| turn', state.turn, '| load', state.load, '| gear slot', h.checks.gearSlot, '| actual reading', h.checks.actualReading, '| unopened left:', h.checks.packetStillSealed);
  writeFileSync('/workspace/scratch/out/express-turn7-track.csv', trackCsv(sill,state));
  writeFileSync('/workspace/scratch/out/express-turn7-shift.json', shiftFile(sill,state,'express',packet,permit));
  // packet cannot be opened twice
  try { openPacket(packet, {turn:1, reading:SHALLOW_READING, source:packetSource}); console.log('ERROR: reopened!'); }
  catch (e) { console.log('B second open refused:', e.message.slice(0,60)+'...'); }
}

// ---- Shallow 2.25: express must be refused and the boat stays held ----
{
  const packet = openPacket(sealedPacket(), {turn:0, reading:SHALLOW_READING, source:packetSource});
  try { adoptTicket(sill, atBerth(sill), packet, 'express'); console.log('ERROR: issued!'); }
  catch (e) { console.log('C express refused on 2.25:', e.message.slice(0,80)+'...'); }
  const g = earlyClockGrounding(sill);
  console.log('C grounding detail: turn', g.turn, g.strike.region, 'station', g.strike.station, 'draft', g.strike.draft, 'depth', g.strike.depth, '| boat held at center', g.position);
  // centered ticket remains available even with a shallow reading
  const permit = adoptTicket(sill, atBerth(sill), packet, 'centered');
  console.log('C centered still committable after shallow open:', permit.valid);
}

// ---- midway save & reopen ----
{
  const packet = sealedPacket();
  const permit0 = adoptTicket(sill, atBerth(sill), packet, 'centered');
  let s = replay(sill, [{type:'load',code:'.GT'}, adv, adv]);
  const mid = encodeDuty(sill, s, 'standard', packet, revalidate(sill,s,packet,permit0));
  const r = decodeDuty(mid);
  // continue from the real boat
  const rest = replay(sill, [...r.state.history.map(e=>e.action), ...Array(5).fill(adv)]);
  const permit = revalidate(sill, rest, r.packet, r.permit);
  console.log('D midway reopen + continue: turn', rest.turn, 'position', rest.position, 'permit', permit.valid, handoff(sill,rest,r.packet,permit).state);
}

// ---- reject: promise-only edits / foreign packet / forecast as reading ----
{
  try { openPacket(sealedPacket(), {turn:0, reading:2.5, source:packetSource}); }
  catch (e) { console.log('E forecast refused:', e.message); }
  try { openPacket(sealedPacket(), {turn:0, reading:DEEP_READING, source:{...packetSource, route:'arch'}}); }
  catch (e) { console.log('E foreign packet refused:', e.message.slice(0,55)+'...'); }
}
