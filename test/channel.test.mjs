import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findChart,crossing,phase} from '../src/channel.mjs';
const sill=findChart('sill');

test('uses each actual tide phase modulo four',()=>assert.deepEqual([0,1,2,3,4,7].map(phase),[0,1,2,3,0,3]));
test('TRAP-01 sill depth is available only at the correct station and tide',()=> {assert.equal(crossing(sill,4,3).depth,2.75);assert.equal(crossing(sill,4,5).depth,2.25);assert.equal(crossing(sill,5,5).depth,4);});
test('measures a low ceiling independently of underwater depth',()=>assert.deepEqual(crossing(findChart('arch'),5,2),{station:5,tide:2,depth:4,ceiling:2.1,kind:'arch'}));
test('includes the outer hull beyond each berth center',()=> {assert.equal(crossing(sill,-1,0).station,-1);assert.equal(crossing(sill,8,0).station,8);assert.equal(crossing(sill,9,0),null);});
test('rejects unknown charts and fractional game time',()=> {assert.throws(()=>findChart('unknown'));assert.throws(()=>phase(1.25));});
