import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encode,decode} from '../src/history.mjs';
import {atBerth,replay,undo,move} from '../src/voyage.mjs';
import {findChart} from '../src/channel.mjs';
import {assess} from '../src/orders.mjs';
const chart=findChart('sill');
const advance={type:'advance'};
const moves=Array.from({length:7},()=>advance);

test('round trips a voyage by its accepted actual commands',()=> {const s=replay(chart,moves.slice(0,3)); assert.deepEqual(decode(encode(chart,s,'express')).state,s);});
test('TRAP-07 undo and reopen do not keep an old delivered status',()=> {const previous=undo(chart,replay(chart,moves)); const restored=decode(encode(chart,previous,'express')).state;assert.equal(restored.turn,6);assert.equal(assess(chart,restored,'express').state,'underway');});
test('refused waits never become serialized commands',()=> {const s=replay(chart,moves.slice(0,3)); const r=move(chart,s,{type:'wait'});assert.equal(JSON.parse(encode(chart,r.state,'express')).commands.length,3);});
test('unknown saved order and unsupported version are refused',()=> {assert.throws(()=>decode('{"version":1,"chart":"sill","order":"unknown"}'));assert.throws(()=>decode('{"version":0}'));});
test('save validation rejects mismatched charts and illegal commands',()=> {assert.throws(()=>encode(chart,atBerth(findChart('arch')),'express'));assert.throws(()=>decode('{"version":1,"chart":"sill","order":"express","commands":[{"type":"jump"}]}'));});
