import {test} from 'node:test';
import assert from 'node:assert/strict';
import {atBerth,move,replay} from '../src/voyage.mjs';
import {findChart} from '../src/channel.mjs';
const sill=findChart('sill'),arch=findChart('arch');
const advance={type:'advance'},wait={type:'wait'},aft={type:'load',code:'G.T'};
const repeated=n=>Array.from({length:n},()=>advance);

test('full forward route checks bow and stern crossing the same sill on different turns',()=> {const r=replay(sill,repeated(7));assert.deepEqual([r.history[2].checks[2].station,r.history[2].checks[2].water.depth,r.history[4].checks[0].station,r.history[4].checks[0].water.depth],[4,2.75,4,2.25]);});
test('TRAP-02 stern has to clear even when the midship is safe',()=> {const s=replay(sill,[aft,...repeated(4)]);const r=move(sill,s,advance);assert.equal(r.state,s);assert.match(r.reason,/Stern at 4: not enough depth/);assert.equal(r.checks[1].reason,'');});
test('TRAP-03 a wait can ground a heavy bow at a falling tide',()=> {const s=replay(sill,repeated(3));const r=move(sill,s,wait);assert.equal(r.state,s);assert.match(r.reason,/Bow at 4: not enough depth/);assert.equal(r.proposed.turn,4);});
test('TRAP-04 a centered high crate hits the arch before the draft binds',()=> {const s=replay(arch,repeated(4));const r=move(arch,s,advance);assert.equal(r.state,s);assert.match(r.reason,/Midship at 5: not enough overhead/);assert.equal(r.checks[1].draft,2);});
test('TRAP-05 reloading can only occur at the home dock',()=> {const s=replay(sill,[advance]);assert.equal(move(sill,s,aft).state,s);assert.equal(move(sill,atBerth(sill),aft).state.turn,1);});
