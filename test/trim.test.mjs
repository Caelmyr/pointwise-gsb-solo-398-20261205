import {test} from 'node:test';
import assert from 'node:assert/strict';
import {measure} from '../src/trim.mjs';

test('conserves total mass when it moves between slots',()=> {assert.equal(measure('G.T').total,4); assert.equal(measure('GT.').total,4);});
test('centers two units of draft independently of the layout',()=>assert.equal(measure('.TG').sections[1].draft,2));
test('trim dips the bow and raises the stern under forward moment',()=>assert.deepEqual(measure('T.G').sections.map(p=>p.draft),[1.5,2,2.5]));
test('a mirrored layout reverses the actual center-referenced trim',()=>assert.deepEqual(measure('G.T').sections.map(p=>p.draft),[2.5,2,1.5]));
test('calculates high cargo top separately from trim',()=> {assert.equal(measure('TG.').sections[1].top,2.25); assert.equal(measure('T.G').sections[2].top,1.75);});
