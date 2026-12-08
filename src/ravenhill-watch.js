import {mountainTop} from './project-stone.js';

// World coordinates of the surveyed rock spur, facing the eastern valley.
// The open watch court, bifurcated ruined tower and frozen cliff follow
// the Ravenhill environment plates by Wētā artist Jens Kafitz. Dimensions
// are adapted to the local rock, without extending the mountain into the lake.
export function ravenhillWatch(plan){
 const cells=new Map(),footings=new Map(),floor=new Map();
 const rock=(x,z)=>mountainTop(plan,x,z);
 const put=(x,y,z,name,props={})=>cells.set([x,y,z].join(','),{name:'minecraft:'+name,props});
 const variant=(x,y,z)=>Math.abs(x*31+y*73+z*17)%19;
 const masonry=(x,y,z)=>variant(x,y,z)<3?'cracked_stone_bricks':'stone_bricks';
 const floorY=x=>x<404?Math.max(144,143+x-400):146-Math.min(6,Math.max(0,x-423));
 const stairs=facing=>({facing,half:'bottom',shape:'straight',waterlogged:'false'});
 // The west entrance meets the rock; the court steps down towards the lookout.
 for(let z=-10279;z<=-10246;z++)for(let x=400;x<=444;x++){
  const entrance=x<=408&&Math.abs(z+10259)<=2;
  const tower=x>=406&&x<=422&&z>=-10278&&z<=-10261&&
   Math.max(0,409-x,x-419)+Math.max(0,-10275-z,z+10264)<=3;
  const court=x>=406&&x<=444&&z>=-10269&&z<=-10246&&
   Math.max(0,410-x,x-439)+Math.max(0,-10266-z,z+10250)<=5;
  if(!(entrance||tower||court))continue;
  const deck=floorY(x),ground=rock(x,z);
  if(ground==null||ground>deck||deck-ground>16)throw Error('Auflager außerhalb des vermessenen Sporns: '+[x,z]);
  footings.set([x,z].join(','),ground);
  floor.set([x,z].join(','),deck);
  for(let y=ground+1;y<=deck;y++){
   const face=y>=deck-2;
   const block=y===deck?((x+z)%8===0?'polished_tuff':'stone_bricks'):
    face?masonry(x,y,z):variant(x,y,z)%4===0?'andesite':'tuff';
   put(x,y,z,block);
  }
  if(x>=401&&x<=402&&entrance)put(x,deck+1,z,'stone_brick_stairs',stairs('east'));
  if(x>=424&&x<=429)put(x,deck+1,z,'stone_brick_stairs',stairs('west'));
 }
 // Faceted tower. Its tall paired jambs frame the valley; broken wall tops
 // step down toward the court, revealing the hollow inside the tower.
 const towerCell=(x,z)=>x>=407&&x<=421&&z>=-10277&&z<=-10262&&
  Math.max(0,410-x,x-418)+Math.max(0,-10274-z,z+10265)<=3;
 for(let x=407;x<=421;x++)for(let z=-10277;z<=-10262;z++){
  if(!towerCell(x,z))continue;
  const wall=[[2,0],[-2,0],[0,2],[0,-2]].some(([dx,dz])=>!towerCell(x+dx,z+dz));
  if(!wall)continue;
  const dx=x-414,dz=z+10270,rear=dz<0;
  const crest=rear?22+Math.floor(Math.abs(dx)*1.3):13+Math.abs(dx);
  for(let h=1;h<=crest;h++){
   const entry=dz>=6&&Math.abs(dx)<=2&&h<=8-Math.max(0,Math.abs(dx)-1);
   const slit=(Math.abs(dx)<=2&&rear||Math.abs(dz)<=2&&Math.abs(dx)>=6)&&h>=11&&h<=19-Math.abs(rear?dx:dz);
   if(entry||slit)continue;
   const pillar=Math.abs(dx)>=4&&rear||Math.abs(dx)>=6&&Math.abs(dz)>=3;
   if(h>=25&&Math.abs(dx)<4)continue;
   let block=pillar?'polished_tuff':masonry(x,146+h,z);
   if(h===8||h===20)block=pillar?'chiseled_tuff_bricks':'tuff_bricks';
   put(x,146+h,z,block);
  }
 }
 // Fragment of the lower watch hall: three stone frames, broken at different
 // heights. The middle passage remains at least three blocks wide throughout.
 for(const x of [431,436,441])for(let z=-10265;z<=-10255;z++){
  const d=Math.min(z+10265,-10255-z),h=x===431?13:x===436?11:8;
  for(let y=1;y<=h;y++){
   if(d>=2&&y<h-Math.min(3,d-1))continue;
   if(x===441&&z>=-10261&&z<=-10257&&y>4)continue;
   if(x===441&&d>=2)continue;
   put(x,140+y,z,d<2?'polished_tuff':'tuff_bricks');
  }
 }
 // Broken parapets along the exposed edges, ending before the entrance.
 for(const [key,y] of floor){
  const [x,z]=key.split(',').map(Number);
  if(x<415||z<-10254||floor.has([x,z+1].join(',')))continue;
  if(x===433||x===434)continue;
  const h=x%7===0?4:x%5===0?1:2;
  for(let i=1;i<=h;i++)put(x,y+i,z,i===h?'polished_tuff':masonry(x,y+i,z));
 }
 // Solid snow on sheltered masonry ledges survives daylight in the modpack.
 const crowns=[];
 for(const [key,block] of cells){
  const [x,y,z]=key.split(',').map(Number);
  if(y>=150&&block.name!=='minecraft:stone_brick_stairs'&&!cells.has([x,y+1,z].join(','))&&
     (x+2*z)%7===0)crowns.push([x,y+1,z]);
 }
 for(const [x,y,z] of crowns)put(x,y,z,'snow_block');
 // A frozen fall follows the actual south-facing cliff lip. Each hanging
 // column is capped over its rock edge; no water updates or source blocks.
 for(let x=436;x<=444;x++){
  for(let z=-10251;z<=-10234;z++){
   const top=rock(x,z),next=rock(x,z+1);
   if(top==null||top<120||next!=null&&next>top-14)continue;
   footings.set([x,z].join(','),top);
   put(x,top+1,z,'packed_ice');put(x,top+1,z+1,'packed_ice');
   const depth=8+Math.round(10*Math.sin((x-435)*Math.PI/10));
   for(let h=0;h<depth;h++)put(x,top-h,z+1,x%4===0?'blue_ice':'packed_ice');
   break;
  }
 }
 return {cells,footings};
}

// The archived R5 source remains reproducible. Render the corrected design
// in previews from the same world-oriented cells used by the cannon export.
export function showRavenhillWatch(design,plan){
 const [ox,oy,oz]=plan.worldOrigin;
 design.ops=design.ops.filter(o=>o.g!=='E27');
 design.group='E27';
 const inverse={west:'north',north:'east',east:'south',south:'west'};
 for(const [key,s] of ravenhillWatch(plan).cells){
  const [x,y,z]=key.split(',').map(Number),props={...s.props};
  if(props.facing)props.facing=inverse[props.facing];
  design.p(oz-z-1,y-oy,x-ox,{name:s.name,props});
 }
}
