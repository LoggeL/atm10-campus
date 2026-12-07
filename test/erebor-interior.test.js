import test from 'node:test';
import assert from 'node:assert/strict';
import {Region} from '../src/region.js';
import {tileNBT} from '../src/erebor-tiles.js';
import {interiorColumns,inRange,interiorFrontier,interiorGroup,interiorWorldCheck,terrainWork} from '../src/erebor-interior.js';
test('independent excavation levels can run together while construction waits for lower or occupied tiles',()=>{
 const file=(name,stage,y,x=0)=>({name,stage,origin:[x,y,0],size:[32,32,32],group:'E31'});
 const low=file('low','clear',32),lowBuild=file('floor','build',32);
 const high=file('high','clear',64),highBuild=file('gallery','build',64),other=file('other','build',0,32);
 const open=[lowBuild,highBuild,low,high,other];
 const names=(files,taken=[])=>interiorFrontier(files,new Set(taken)).map(f=>f.name);
 assert.deepEqual(names(open,['low']),['other','high']);
 assert.deepEqual(names(open,['gallery']),['other','low']);
 assert.deepEqual(names([lowBuild,highBuild,other]),['other','floor']);
 assert.deepEqual(names([highBuild]),['gallery']);
});
test('interior reservation covers cross-column tiles and excludes outlying corners and outdoor groups',()=>{
 assert.deepEqual(interiorColumns([60,0,-8],[32,32,32],[0,-40,0]),[[0,-1],[0,0],[1,-1],[1,0]]);
 assert.equal(inRange([240,0,0],[32,32,32],[0,0,0]),false);
 assert.equal(interiorGroup('E25'),false);assert.equal(interiorGroup('E15'),false);assert.equal(interiorGroup('E10'),true);
});
test('interior world proof rejects unknown terrain and protects a machine just across the tile edge',t=>{
 let be=[],absent=false,block='minecraft:stone';
 t.mock.method(Region,'open',()=>({chunk:(cx,cz)=>absent?null:{xPos:cx,zPos:cz,Status:'full',sections:[{Y:0,block_states:{palette:[{Name:block}]}}],block_entities:cx===-1&&cz===0?be:[]}}));
 const cells=new Uint8Array(32768);cells[0]=1;
 const {bytes}=tileNBT([{}, {name:'minecraft:gold_block'}],cells,'surface'),args={bytes,kind:'build',anchor:[0,0,0]};
 assert.equal(interiorWorldCheck('.',args),true);
 be=[{x:-1,y:0,z:0}];assert.equal(interiorWorldCheck('.',args),false);
 be=[{x:-1,y:0,z:0,id:'naturesaura:aura_bloom'}];assert.equal(interiorWorldCheck('.',args),true);
 for(const y of [0,1]){be=[{x:0,y,z:0,id:'naturesaura:aura_bloom'}];assert.equal(interiorWorldCheck('.',args),false);}
 for(const id of ['evilcraft:blood_stain','productivetrees:pollinated_leaves']){
  be=[{x:-1,y:0,z:0,id}];assert.equal(interiorWorldCheck('.',args),true);
  be=[{x:0,y:1,z:0,id}];assert.equal(interiorWorldCheck('.',args),false);
 }
 be=[{x:-1,y:0,z:0,id:'minecraft:beehive'}];assert.equal(interiorWorldCheck('.',args),false);
 be=[];block='ae2:controller';assert.equal(interiorWorldCheck('.',args),false);
 absent=true;assert.equal(interiorWorldCheck('.',args),false);
});
test('surface admits supported air, preserves existing stone and confirms only the exact finished block',t=>{
 let block='minecraft:air';
 t.mock.method(Region,'open',()=>({chunk:(x,z)=>({xPos:x,zPos:z,Status:'minecraft:full',sections:[{Y:-1,block_states:{palette:[{Name:'minecraft:stone'}]}},{Y:0,block_states:{palette:[{Name:block}]}}]})}));
 const cells=new Uint8Array(32768);cells[0]=1;
 const {bytes}=tileNBT([{}, {name:'minecraft:snow_block'}],cells,'surface');
 const plan={bytes,kind:'surface',anchor:[0,0,0]};
 assert.ok(interiorWorldCheck('.',plan));
 assert.equal(interiorWorldCheck('.',{...plan,completed:true}),false);
 block='minecraft:stone';assert.equal(interiorWorldCheck('.',plan),false);
 assert.match(interiorWorldCheck('.',{...plan,details:true}),/0 \/ 0 \/ 0: minecraft:stone vorhanden, minecraft:snow_block geplant/);
 block='minecraft:snow_block';assert.ok(interiorWorldCheck('.',{...plan,completed:true}));
 const soil={...plan,bytes:tileNBT([{}, {name:'minecraft:dirt'}],cells,'surface').bytes};
 block='minecraft:grass_block';
 assert.equal(interiorWorldCheck('.',soil),false);
 assert.equal(interiorWorldCheck('.',{...soil,resumeSurface:true}),true);
 assert.equal(interiorWorldCheck('.',{...soil,resumeSurface:true,completed:true}),false);
 block='minecraft:stone';
 assert.equal(interiorWorldCheck('.',{...soil,resumeSurface:true}),false);
});
test('published tunnel cuts and terrace foundations allow only the matching terrain operation',t=>{
 const entry={revision:5,group:'E23',stage:'clear',origin:[608,32,-9696],name:'EREBOR_E23_AUSHUB_K26_X608_Y32_Z-9696_R5'};
 assert.equal(terrainWork(12,'K26',entry),'E23');
 assert.equal(terrainWork(12,'K25',entry),null);
 assert.equal(terrainWork(12,'K26',{...entry,origin:[608,64,-9696]}),null);
 const terrace={revision:5,group:'E20',stage:'build',origin:[576,32,-10208],name:'EREBOR_E20_BAU_K37_X576_Y32_Z-10208_R5'};
 assert.equal(terrainWork(12,'K37',terrace),'E20');
 let state={Name:'minecraft:coal_ore'},protectedBlocks=[];
 t.mock.method(Region,'open',()=>({chunk:(x,z)=>({xPos:x,zPos:z,Status:'full',sections:[{Y:0,block_states:{palette:[state]}}],block_entities:protectedBlocks})}));
 const cells=new Int16Array(32768).fill(-1);cells[0]=0;
 const cut={bytes:tileNBT([{name:'minecraft:air'}],cells,'clear').bytes,anchor:[0,0,0],kind:'clear',terrainWorkGroup:'E23'};
 assert.equal(interiorWorldCheck('.',cut),true);
 assert.equal(interiorWorldCheck('.',{...cut,completed:true}),false);
 assert.equal(interiorWorldCheck('.',{...cut,terrainWorkGroup:null}),false);
 state={Name:'minecraft:water'};assert.equal(interiorWorldCheck('.',cut),false);
 cells[0]=1;
 const build=name=>tileNBT([{}, {name}],cells,'surface').bytes;
 const base={anchor:[0,0,0],kind:'build',outdoor:true,terrainWorkGroup:'E20',bytes:build('minecraft:stone_bricks')};
 assert.equal(interiorWorldCheck('.',base),true);
 assert.equal(interiorWorldCheck('.',{...base,terrainWorkGroup:null}),false);
 assert.equal(interiorWorldCheck('.',{...base,bytes:build('minecraft:stone_brick_stairs')}),false);
 state={Name:'minecraft:ice'};assert.equal(interiorWorldCheck('.',base),true);
 state={Name:'minecraft:glow_lichen'};assert.equal(interiorWorldCheck('.',base),true);
 assert.equal(interiorWorldCheck('.',{...base,bytes:build('minecraft:stone_brick_stairs')}),false);
 protectedBlocks=[{x:1,y:0,z:0}];assert.equal(interiorWorldCheck('.',base),false);
 protectedBlocks=[];state={Name:'ae2:controller'};assert.equal(interiorWorldCheck('.',base),false);
 const surface={anchor:[0,1,0],kind:'surface',bytes:build('minecraft:dirt')};
 state={Name:'minecraft:snow',Properties:{layers:'1'}};
 assert.equal(interiorWorldCheck('.',surface),true);
 assert.equal(interiorWorldCheck('.',{...surface,completed:true}),false);
 state.Properties.layers='2';assert.equal(interiorWorldCheck('.',surface),false);
});
