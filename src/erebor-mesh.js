import {worldBox,paintTile,TILE} from './erebor-tiles.js';
import {ereborViewTarget,navigationCells} from './erebor-view-target.js';

// Greedy surface mesh of the same integer cells exported to NBT; no AI illustration.
export function ereborMesh(scene,plan,zoneId,cut=false,navigation=false){const zone=ereborViewTarget(plan,zoneId);if(!zone)throw Error('Unbekannter Bauteil');let local=zone.bounds.map(a=>[...a]);if((zoneId==='E07'||zoneId==='E10')&&scene.palette.some(s=>s.name==='connectedglass:clear_glass_black'))local[0][1]=Math.min(local[0][1],zone.floors[0]-12);if(zoneId==='E39')local=[[-520,-4,-432],[520,34,-336]];if(zoneId==='E25')local[1][2]=872;if(zoneId==='E24')local=[[-920,-46,300],[-520,2,700]];const [lo,hi]=worldBox(plan,...local),size=hi.map((v,i)=>v-lo[i]),volume=size.reduce((a,b)=>a*b,1);if(volume>28000000)throw Error('Vorschau zu groß');const data=new Int16Array(volume);data.fill(-1);const index=(x,y,z)=>(y*size[2]+z)*size[0]+x;
 const end=cut ? [hi[0]-5,hi[1]-5,hi[2]] : hi;
 for (const tile of scene.tiles.values()) {
   const origin=tile.origin;
   if (origin.some((n,i)=>n>=end[i] || n+TILE<=lo[i])) continue;
   const cell=paintTile(scene,tile);
   const from=origin.map((n,i)=>Math.max(lo[i],n));
   const to=origin.map((n,i)=>Math.min(end[i],n+TILE));
   const width=to[0]-from[0];
   for(let y=from[1];y<to[1];y++) for(let z=from[2];z<to[2];z++) {
     const start=((y-origin[1])*TILE+z-origin[2])*TILE+from[0]-origin[0];
     const dest=index(from[0]-lo[0],y-lo[1],z-lo[2]);
     data.set(cell.subarray(start,start+width),dest);
   }
 }
 const glass=scene.palette.findIndex(s=>s.name==='connectedglass:clear_glass_black'),quads=[];
 // Linear strides avoid allocating two coordinate triples and walking them
 // for every cell on every sweep. Boundaries remain empty on the outside.
 const stride=[1,size[0]*size[2],size[0]];
 for(let axis=0;axis<3;axis++) {
   const u=(axis+1)%3,v=(axis+2)%3,W=size[u],H=size[v],mask=new Int32Array(W*H);
   const step=stride[axis],du=stride[u],dv=stride[v];
   for(let plane=0;plane<=size[axis];plane++) {
     const left=plane>0,right=plane<size[axis];
     let at=0;
     for(let j=0;j<H;j++) {
       let offset=plane*step+j*dv;
       for(let i=0;i<W;i++,offset+=du) {
         const aa=left?data[offset-step]:-1, bb=right?data[offset]:-1;
         mask[at++]=aa>0&&bb<=0?aa+1:bb>0&&aa<=0?-(bb+1):
           aa>0&&bb>0&&aa!==bb&&(aa===glass||bb===glass)?(aa===glass?-(bb+1):aa+1):0;
       }
     }
  for(let j=0;j<H;j++)for(let i=0;i<W;){const s=mask[j*W+i];if(!s){i++;continue;}let w=1,h=1;while(i+w<W&&mask[j*W+i+w]===s)w++;outer:while(j+h<H){for(let k=0;k<w;k++)if(mask[(j+h)*W+i+k]!==s)break outer;h++;}quads.push([axis,s>0?1:-1,plane,i,j,w,h,Math.abs(s)-1]);for(let a=0;a<h;a++)mask.fill(0,(j+a)*W+i,(j+a)*W+i+w);i+=w;}
 }}
 return{zone:zoneId,title:zone.title,bounds:[lo,hi],size,palette:scene.palette,quads,cut,partial:zoneId==='E24'||zoneId==='E25'||zoneId==='E39',revision:scene.revision,...navigation?{navigation:navigationCells(data,size,lo,scene.palette,zone.floors.map(y=>y+plan.worldOrigin[1]))}:{},note:'Planblöcke aus der NBT-Geometrie, kein gebauter Weltbestand. Treppen und Slabs sind als volle Rasterzellen vereinfacht. Welt-Schutz-Aussparungen stehen in den Paketberichten.'};
}
