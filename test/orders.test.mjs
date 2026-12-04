import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assess} from '../src/orders.mjs';
import {replay} from '../src/voyage.mjs';
import {findChart} from '../src/channel.mjs';
const sill=findChart('sill'),arch=findChart('arch');
const advances=Array.from({length:7},()=>({type:'advance'}));
const bow=replay(sill,advances);
const stern=replay(sill,[{type:'load',code:'G.T'},{type:'wait'},...advances]);

test('express accepts seven actual turns at the berth',()=>assert.equal(assess(sill,bow,'express').state,'accepted'));
test('TRAP-06 handoff accepts actual heavy cargo aft at turn nine',()=> {assert.equal(assess(sill,stern,'aft').state,'accepted');assert.match(assess(sill,stern,'express').message,/Turn 9/);});
test('same location with wrong unloading slot is refused',()=>assert.match(assess(sill,bow,'aft').message,/stern handoff slot/));
test('departing and incomplete plans stay underway',()=>assert.equal(assess(sill,replay(sill,advances.slice(0,6)),'express').state,'underway'));
test('low arch delivery after fixing the load can still meet the standard time',()=>assert.equal(assess(arch,replay(arch,[{type:'load',code:'T.G'},...advances]),'standard').state,'accepted'));
