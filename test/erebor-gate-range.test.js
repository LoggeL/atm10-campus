import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {tileNBT} from '../src/erebor-tiles.js';
import {gateInRange} from '../src/erebor-gate-range.js';

const origin=[384,192,-10144],at=[199,96,-10020];
function fixture(indices,kind){
  const cells=new Int16Array(32768).fill(-1);
  for(const i of indices)cells[i]=kind==='clear'?0:1;
  const {bytes}=tileNBT([{name:'minecraft:air'},{name:'minecraft:stone'}],cells,kind);
  const id='EREBOR_E02_'+(kind==='clear'?'AUSHUB':'BAU')+'_K14_X384_Y192_Z-10144_R5';
  return {bytes,f:{id,kind,origin,size:[32,32,32],group:'E02',blocks:indices.length,sha256:createHash('sha256').update(bytes).digest('hex')}};
}
test('only proven void padding can be discounted at the upper gate',()=>{
  for(const kind of ['build','clear']){
    const {bytes,f}=fixture([29*32],kind),read=()=>bytes;
    assert.ok(gateInRange(f,at,read));
    assert.equal(gateInRange({...f,blocks:2},at,read),false);
    assert.equal(gateInRange({...f,group:'E05'},at,()=>assert.fail()),false);
    assert.equal(gateInRange(f,[0,0,0],()=>assert.fail()),false);
    assert.throws(()=>gateInRange({...f,sha256:'bad'},at,read),/Prüfsumme/);
    const far=fixture([29*32,31+31*1024],kind);
    assert.equal(gateInRange(far.f,at,()=>far.bytes),false);
  }
});
