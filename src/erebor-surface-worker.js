import {parentPort,workerData} from 'node:worker_threads';
import {buildSurfacePart} from './erebor-surface.js';
import {convertSurfaceTrees} from './erebor-saplings.js';
import {splitSurface} from './erebor-surface-split.js';
try{
 const {plan,draft,part,world,previous,selected}=workerData;
 const {report,zip,splits}=selected?splitSurface(previous,world,selected):
    previous?convertSurfaceTrees(previous.report,previous.zip):buildSurfacePart(plan,draft,part,world);
 // Small ZIPs can share Node's non-transferable pooled Buffer.
 parentPort.postMessage({report,zip,splits});
}catch(e){parentPort.postMessage({error:e.message});}
