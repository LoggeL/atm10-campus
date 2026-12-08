import test from 'node:test';
import assert from 'node:assert/strict';
import {legacyStateReader,matchesLegacy} from '../src/erebor-ravenhill.js';
import {interiorFrontier} from '../src/erebor-interior.js';

test('rollback preserves the gate and validates the original stair orientation',()=>{
 const stair={name:'minecraft:stone_brick_stairs',props:{facing:'west',half:'bottom'}};
 const op=(g,x,X,s)=>({g,a:[x,0,0],b:[X,1,1],s});
 const tile={origin:[0,0,0],ops:[op('E03',0,1,1),op('E27',0,4,2),op('E03',2,3,1),op('PROTECTED',3,4,3)]};
 const get=legacyStateReader({tiles:new Map([['0_0_0',tile]]),palette:[{name:'minecraft:air'},{name:'minecraft:stone_bricks'},stair,{name:'minecraft:structure_void'}]});
 for(const x of [0,2,3,4])assert.equal(get(x,0,0),null);
 assert.ok(matchesLegacy(get(1,0,0),{Name:stair.name,Properties:{facing:'west',half:'bottom',shape:'outer_left'}}));
 assert.ok(!matchesLegacy(get(1,0,0),{Name:stair.name,Properties:{facing:'east',half:'bottom'}}));
});
test('a held legacy plan cannot block the corrected blueprint on a higher level',()=>{
 const file=(name,y,stage,part)=>({name,origin:[416,y,-10272],size:[32,32,32],sourceVersion:12,group:'E27',stage,part});
 const old=file('EREBOR_E27_BAU_K14_X416_Y64_Z-10272_R5',64,'build','E27_001');
 const build=file('EREBOR_E27_REST_BAU_K14_X416_Y128_Z-10272_R10',128,'build','E27_909');
 const cut=file('EREBOR_E27_REST_AUSHUB_K14_X416_Y64_Z-10272_R9',64,'clear','E27_908');
 assert.deepEqual(interiorFrontier([old,build],new Set(),true),[build]);
 assert.deepEqual(interiorFrontier([old,cut,build],new Set(),true),[cut]);
});
