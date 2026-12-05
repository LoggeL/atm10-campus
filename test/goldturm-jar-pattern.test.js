import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createHash} from 'node:crypto';

const worker=readFileSync(new URL('../public/assets/goldturm-jar-pattern.js',import.meta.url),'utf8');
const installer=readFileSync(new URL('../public/assets/goldturm-jar-muster.py',import.meta.url),'utf8');
test('Homebox verifies the published worker bytes',()=>{
  assert.ok(installer.includes(createHash('sha256').update(worker).digest('hex')));
});

function run({blank=1, full=false, online=true, refuse=false, installed=false, slabs=42, planks=21}={}) {
  class Stack {
    constructor(id){this.id=id}
    isEmpty(){return !this.id}
    is(id){return this.id===id}
    getCount(){return this.count??(this.id?1:0)}
    static isSameItemSameComponents(a,b){return a.id===b.id}
  }
  Stack.EMPTY=new Stack();
  const slots=[new Stack('occupied'),full?new Stack('occupied'):Stack.EMPTY];
  if(slabs<42)slots.push(Stack.EMPTY,Stack.EMPTY);
  const inv={size:()=>slots.length,getStackInSlot:i=>slots[i],insertItem(i,item,sim){
    assert.ok(slots[i].isEmpty());
    if(refuse&&!sim)return item;
    if(!sim)slots[i]=item;
    return Stack.EMPTY;
  }};
  const storage={extract(k,n,mode){if(k==='ars_nouveau:archwood_slab')return Math.min(n,slabs);
    if(k==='ars_nouveau:archwood_planks')return Math.min(n,planks);
    if(k==='ars_nouveau:blue_archwood_log')return 32;
    assert.equal(k,'ae2:blank_pattern');if(!blank)return 0;
    if(mode===1)blank--;return 1},insert(){blank++;return 1}};
  const grid={getCraftingService:()=>({isCraftable:()=>installed}),getStorageService:()=>({getInventory:()=>storage}),equals:x=>x===grid};
  class Matrix {
    isFormed(){return true} getMainNode(){return {isActive:()=>online}}
    getGrid(){return grid} getPatternInventory(){return inv}
  }
  class Pos {constructor(x,y,z){Object.assign(this,{x,y,z})}}
  const jar='ars_nouveau:source_jar', keyMethod='of(net.minecraft.world.level.ItemLike)';
  const decode='decodePattern(net.minecraft.world.item.ItemStack,net.minecraft.world.level.Level)';
  const catalog={
    BlockPos:Pos,BuiltInRegistries:{ITEM:{containsKey:()=>true,get:x=>x,getTag:()=>({isPresent:()=>true,
      get:()=>({iterator:()=>{let more=true;return {hasNext:()=>more,next:()=>{more=false;return {value:()=>'ars_nouveau:blue_archwood_log'}}}}})})},BLOCK:{getKey:x=>x}},
    TagKey:{create:()=>1},Registries:{ITEM:1},
    ResourceLocation:{parse:x=>x},ItemStack:Stack,ArrayList:class extends Array{add(x){this.push(x)}},
    CraftingInput:{of:(w,h,l)=>l},RecipeType:{CRAFTING:1},AEItemKey:{[keyMethod]:x=>x},Actionable:{SIMULATE:0,MODULATE:1},
    PatternDetailsHelper:{encodeCraftingPattern:(recipe,items,out)=>{
      if(out.id===jar) {assert.equal(items.filter(x=>x.id==='ars_nouveau:archwood_slab').length,6);
        assert.equal(items.filter(x=>x.id==='minecraft:glass').length,2);assert.ok(items[4].isEmpty())}
      return new Stack('encoded:'+out.id)},
      [decode]:stack=>({getPrimaryOutput:()=>({what:()=>({equals:x=>stack.id==='encoded:'+x})})})},TileAssemblerMatrixPattern:Matrix
  };
  let result=null,tick;
  const level={hasChunkAt:()=>true,getBlockState:()=>({getBlock:()=>'advancedperipherals:me_bridge'}),
    getBlockEntity:pos=>pos.x===48?{getGridNode:()=>({isActive:()=>true,getGrid:()=>grid})}:
      pos.x===72&&pos.y===104&&pos.z===40?new Matrix():null,
    getRecipeManager:()=>({getRecipeFor:(_,items)=>({isPresent:()=>true,get:()=>({value:()=>({assemble:()=>{
      const [id,count]=items[0].id==='ars_nouveau:archwood_planks'?['ars_nouveau:archwood_slab',6]:
        items[0].id==='ars_nouveau:blue_archwood_log'?['ars_nouveau:archwood_planks',4]:[jar,1];
      const output=new Stack(id);output.count=count;return output}})})})}),
    registryAccess:()=>({})};
  runInNewContext(worker,{Java:{loadClass:id=>catalog[id.split('.').at(-1)]},ServerEvents:{tick:fn=>{tick=fn}},
    JsonIO:{read:path=>path.includes('request')?{run:'a'.repeat(32),until:Date.now()+120000}:result,
      write:(_,r)=>{result=r}}});
  for(let i=0;i<60;i++)tick({server:{overworld:()=>level}});
  return {result,blank,slots};
}

test('installs once and charges one blank in the active tower matrix',()=>{
  const {result,blank,slots}=run();assert.equal(result.ok,true);assert.equal(blank,0);
  assert.deepEqual(slots.map(s=>s.id),['occupied','encoded:ars_nouveau:source_jar']);
});
test('refusal, absent blank, absent slot or offline matrix preserves inventory',()=>{
  for(const opts of [{refuse:true},{blank:0},{full:true},{online:false}]) {
    const {result,blank,slots}=run(opts);assert.equal(result.ok,false);assert.equal(blank,opts.blank??1);
    assert.equal(slots[0].id,'occupied');assert.notEqual(slots[1].id,'encoded:ars_nouveau:source_jar');
  }
  const existing=run({installed:true});assert.equal(existing.result.ok,true);assert.equal(existing.blank,1);
});
test('four slabs add only the required missing wood patterns',()=>{
  const first=run({blank:3,slabs:4,planks:0});assert.equal(first.result.ok,true);assert.equal(first.blank,0);
  assert.deepEqual(first.slots.map(s=>s.id),['occupied','encoded:ars_nouveau:archwood_planks','encoded:ars_nouveau:archwood_slab','encoded:ars_nouveau:source_jar']);
  const second=run({blank:2,slabs:4,planks:21});assert.equal(second.result.ok,true);assert.equal(second.blank,0);
  assert.equal(second.slots[1].id,'encoded:ars_nouveau:archwood_slab');
});
