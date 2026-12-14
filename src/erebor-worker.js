import {serializeCachedJson} from './http-cache.js';
import {parentPort,workerData as d} from 'node:worker_threads';
import {compileErebor} from './erebor-tiles.js';
import {architecturePackage} from './erebor-export.js';
import {ereborMesh} from './erebor-mesh.js';
import {buildEreborDesign} from './erebor-design.js';
import {hallExport} from './erebor-hall-split.js';
import {drawGoldHalls,finishingScene,finishId,finishRoom} from './erebor-gold-halls.js';
import {interiorWorldCheck} from './erebor-interior.js';
import {gateRepair} from './erebor-gate-repair.js';
import {templePackage,templeTiles} from './erebor-temple.js';
import {watchPackage,rollbackExport,watchExport} from './erebor-ravenhill.js';
import {showRavenhillWatch} from './ravenhill-watch.js';
try{if(d.rollbackSources){
 parentPort.postMessage({ok:true,result:rollbackExport(d.project,d.rollbackSources,d.worldDir)});
}else if(d.package===watchPackage){
 parentPort.postMessage({ok:true,result:watchExport(d.project,d.worldDir)});
}else if(d.package===templePackage){
 const result=architecturePackage({revision:5,palette:[{name:'minecraft:air',props:{}}]},templeTiles(d.project),d.worldDir,d.project,true);
 if(result.report.unknownCells||!result.report.files.length)throw Error('Keine offenen bekannten Tempelzellen oder Weltaufnahme unvollständig.');
 parentPort.postMessage({ok:true,result});
}else if(d.gateSources){
 parentPort.postMessage({ok:true,result:gateRepair(d.project,d.gateSources,d.worldDir)});
}else if(d.transferChecks){
 parentPort.postMessage({ok:true,result:d.transferChecks.map(check=>({name:check.name,result:interiorWorldCheck(d.worldDir,{...check,bytes:Buffer.from(check.bytes)})}))});
}else if(d.hallSources){
 parentPort.postMessage({ok:true,result:hallExport(d.hallSources,d.worldDir)});
}else{const plan=d.project.plan,withFinish=Boolean(plan.interiorExpansion&&finishRoom(d.preview));
 const design=buildEreborDesign(plan,withFinish?drawGoldHalls:undefined);
 if(d.preview&&d.correctedRavenhill)showRavenhillWatch(design,plan);
 const extra=plan.interiorExpansion&&(!d.preview&&!d.package||finishId(d.package))?finishingScene(plan,design):null;
 const scene=d.package&&extra?extra:compileErebor(plan,design);let result;
 if(d.preview)result=ereborMesh(scene,d.project.plan,d.preview,d.cut,d.navigation);
 else if(d.package){const p=scene.packages.find(p=>p.id===d.package);if(!p)throw Error('Unbekanntes Architekturpaket');result=architecturePackage(scene,p,d.worldDir,d.project);}
 else result={revision:scene.revision,features:scene.design.features,palette:scene.palette,packages:[...scene.packages,...(extra?.packages||[])].map(({tiles,...p})=>({...p,tiles:tiles.length})),tileCount:scene.tiles.size+(extra?.tiles.size||0),rooms:scene.design.rooms};
 if(d.preview && d.serialize) {
   const {json,etag,gzip}=serializeCachedJson({baseVersion:d.project.version,...result});
   result={json,etag,gzip};
 }
 parentPort.postMessage({ok:true,result});}
}catch(e){parentPort.postMessage({ok:false,error:e.message});}
