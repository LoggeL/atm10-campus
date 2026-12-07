import {parentPort,workerData} from 'node:worker_threads';
import {scanMassifColumn,combineRepairLayers} from './erebor-massif-scan.js';
const regionCache=new Map();
parentPort.on('message',({ix,iz,generation,urnsOnly})=>{
 try{
  const result=scanMassifColumn(workerData.world,workerData.plan,ix,iz,workerData.stations,urnsOnly,regionCache);
  if(generation!==undefined&&!result.missing.length)result.rows=combineRepairLayers(result.rows,workerData.stations);
  parentPort.postMessage(result);
 }
 catch(error){parentPort.postMessage({error:error.message});}
});
