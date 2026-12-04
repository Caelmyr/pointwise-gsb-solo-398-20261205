import {test} from 'node:test';
import assert from 'node:assert/strict';
import {arrangements,assign,describeLoad} from '../src/cargo.mjs';

test('keeps the original cargo identity by actual slot', () => assert.deepEqual(assign('T.G').map(item=>item.id),['T','.','G']));
test('tracks different heights and weight for same deck', () => assert.deepEqual(assign('G.T').map(item=>[item.weight,item.rise]),[[3,1.25],[0,0],[1,.5]]));
test('rejects two copies of one item', () => assert.throws(()=>assign('G.G'),/two different/));
test('rejects a cargo with the wrong number of slots', () => assert.throws(()=>assign('GT'),/two different/));
test('six valid layouts name their true received slots', () => {assert.equal(new Set(arrangements).size,6); assert.match(describeLoad('.TG'),/Stern Empty.*Midship Tool box.*Bow Gear case/);});
