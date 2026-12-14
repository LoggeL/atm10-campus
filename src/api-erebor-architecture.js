import {publishedCatalog,architectureSummary as summary} from './project-catalog.js';
import {Worker} from 'node:worker_threads';
import {createHash,randomUUID} from 'node:crypto';
import {requireActor,HttpError} from './auth.js';
import {tx,logActivity} from './db.js';
import {regionMtime} from './region.js';
import {storedZipEntry} from './zip.js';
import {sameArchitectureOutput} from './erebor-export.js';
import {DESIGN_REVISION} from './erebor-design.js';
import {ereborViewTarget} from './erebor-view-target.js';
import {sendPackagePreview} from './preview/service.js';
import {hallPackage,hallParents} from './erebor-hall-split.js';
import {workPart,workPackage} from './erebor-work-parts.js';
import {dispatchRepair,replacementParents,neighborPack} from './erebor-dispatch-repair.js';
import {sendCachedJson} from './http-cache.js';
import {gateRepairId,gateSources} from './erebor-gate-repair.js';
import {decorationPack} from './erebor-temple.js';
import {rollbackPackage,watchPackage,legacyRavenhillFile} from './erebor-ravenhill.js';

export function registerEreborArchitectureRoutes(app,campus,blueprintPreviews){const db=campus.db,previews=new Map(),manifests=new Map();let busy=false;
 db.exec(`CREATE TABLE IF NOT EXISTS project_architecture_packages(project_id TEXT NOT NULL REFERENCES build_projects(id),base_version INTEGER NOT NULL,revision INTEGER NOT NULL,package_id TEXT NOT NULL,sha256 TEXT NOT NULL,zip BLOB NOT NULL,report_json TEXT NOT NULL,saved_at TEXT NOT NULL,user_id INTEGER REFERENCES users(id),PRIMARY KEY(project_id,base_version,revision,package_id))`);
 // Every station checks the catalog stamp. Reading saved_at after the ZIP on every
 // poll otherwise walks hundreds of large packages on the HTTP thread.
 db.exec('CREATE INDEX IF NOT EXISTS idx_architecture_stamp ON project_architecture_packages(project_id,base_version,revision,package_id,sha256,saved_at)');
 const project=req=>{requireActor(req,'read');if(req.params.id!=='erebor')throw new HttpError(404,'Für dieses Projekt gibt es keinen Architekturentwurf.');const row=db.prepare('SELECT * FROM build_projects WHERE id=?').get(req.params.id);if(!row)throw new HttpError(404,'Projekt fehlt');return{id:row.id,version:row.current_version,plan:JSON.parse(row.plan_json)};};
 const compile=data=>new Promise((resolve,reject)=>{
  const w=new Worker(new URL('./erebor-worker.js',import.meta.url),{workerData:data,resourceLimits:{maxOldGenerationSizeMb:512}});
  const timer=setTimeout(()=>{w.terminate();reject(new HttpError(503,'Architekturprüfung hat das Zeitlimit erreicht.'));},90000);
  w.once('message',m=>{clearTimeout(timer);m.ok?resolve(m.result):reject(new HttpError(409,m.error));});
  w.once('error',e=>{clearTimeout(timer);reject(new HttpError(503,'Architektur konnte nicht erstellt werden: '+e.message));});
  w.once('exit',()=>{clearTimeout(timer);reject(new HttpError(503,'Architekturprozess beendet'));});
 });
 const run=async data=>{
  if(busy)throw new HttpError(429,'Ein Architekturpaket wird gerade erstellt.');
  busy=true;
  try {return await compile(data);} finally {busy=false;}
 };
 // Read-only previews and manifests are independent of the exclusive exporter.
 // Share identical work, serialize distinct requests and bound cached mesh bytes.
 let queue=Promise.resolve(), bytes=0;
 const inflight=new Map(), rooms=new Map();
 function readOnly(key,data) {
  if(inflight.has(key))return inflight.get(key);
  if(inflight.size>=12)throw new HttpError(503,'Die 3D-Ansichten sind ausgelastet. Bitte gleich erneut versuchen.');
  const result=queue.then(()=>compile(data)).finally(()=>inflight.delete(key));
  queue=result.catch(()=>{});
  inflight.set(key,result);
  return result;
 }
 const manifest=async p=>{
  const key=p.id+':'+p.version;
  if(!manifests.has(key)){
   const m=await readOnly(key,{project:p});
   manifests.clear();manifests.set(key,m);
  }
  return manifests.get(key);
 };
 const row=(p,id,revision=DESIGN_REVISION,version=p.version)=>db.prepare('SELECT * FROM project_architecture_packages WHERE project_id=? AND base_version=? AND revision=? AND package_id=?').get(p.id,version,revision,id);
 app.get('/api/projects/:id/architecture/baufeld-dekoration.zip',async(req,reply)=>{
  const p=project(req);
  if(p.version!==12||String(p.plan.worldOrigin)!=='384,88,-10000')throw new HttpError(409,'Standort Erebor geändert.');
  return reply.type('application/zip').header('Cache-Control','private, no-store').header('Content-Disposition','attachment; filename="erebor-baufeld-dekoration.zip"').send(decorationPack());
 });
 app.get('/api/projects/:id/architecture/manifest',async(req,reply)=>{
  const p=project(req), m=await manifest(p);
  const contents=req.query.view==='ids'?{revision:m.revision,ids:m.packages.map(row=>row.id)}:m;
  return sendCachedJson(req,reply,{project:p.id,baseVersion:p.version,...contents});
 });
 app.get('/api/projects/:id/architecture/preview',async(req,reply)=>{
  const p=project(req), preview=req.query.zone;
  if(!ereborViewTarget(p.plan,preview))throw new HttpError(400,'Gültiger Bauteil erforderlich');
  const correctedRavenhill=!!db.prepare('SELECT 1 FROM project_architecture_packages WHERE project_id=? AND base_version=? AND revision=? AND package_id=?')
    .get(p.id,p.version,DESIGN_REVISION,watchPackage);
  const cut=req.query.cut==='1', navigation=req.query.navigation==='1';
  const key=JSON.stringify([p.id,p.version,DESIGN_REVISION,preview,correctedRavenhill,cut,navigation]);
  let entry=rooms.get(key);
  if (!entry) {
    entry=await readOnly(key,{project:p,preview,correctedRavenhill,cut,navigation,serialize:true});
    if(!rooms.has(key)){
      entry.size=Buffer.byteLength(entry.json)+(entry.gzip?.length||0);
      if(entry.gzip)entry.gzip=Buffer.from(entry.gzip.buffer,entry.gzip.byteOffset,entry.gzip.byteLength);
      rooms.set(key,entry);bytes+=entry.size;
      while(rooms.size>10||bytes>24*1024*1024){
        const oldest=rooms.keys().next().value;
        bytes-=rooms.get(oldest).size; rooms.delete(oldest);
      }
    }
  } else { rooms.delete(key); rooms.set(key,entry); }
  return sendCachedJson(req,reply,entry);
 });
 app.get('/api/projects/:id/architecture',async(req,reply)=>{
  const {id,version}=project(req);
  const view=['summary','watercity'].includes(req.query.view)?req.query.view:'all';
  return sendCachedJson(req,reply,await publishedCatalog(campus,{id,version,revision:DESIGN_REVISION,view}));
 });
 app.post('/api/projects/:id/architecture/prepare',async req=>{const actor=requireActor(req,'write'),p=project(req),b=req.body;if(!b||b.baseVersion!==p.version)throw new HttpError(409,'Aktuelle baseVersion verwenden.');if(typeof b.dryRun!=='boolean'||!/^([ES]\d{1,2}[AB]?)_\d{3}$/.test(b.package||''))throw new HttpError(400,'dryRun und gültige Paketkennung erforderlich.');const exists=row(p,b.package);
  const split=b.package===hallPackage;
  const parents=replacementParents(b.package);
  const guard=()=>{if(split||parents.length){if(split||!b.dryRun)requireActor(req,'admin');if(p.version!==12||DESIGN_REVISION!==5)throw new HttpError(409,'Standort oder Entwurf geändert.');}};
  guard();
  const prepare=async()=>{
   const spec=workPart(b.package);
   if(spec){
    const position=campus.checkWorkPart(p.version,b.package);
    const source=row(p,spec.part),f=source&&JSON.parse(source.report_json).files.find(t=>t.id===spec.source&&t.sha256===spec.sha256);
    if(!f)throw new HttpError(409,'Originalplan geändert.');
    const out=workPackage(b.package,f,storedZipEntry(source.zip,f.fileName),position);
    const t=out.report.files[0],bytes=storedZipEntry(out.bytes,t.fileName);
    const [check]=await run({worldDir:campus.config.worldSources.live,
     transferChecks:[{bytes,name:t.id,anchor:t.origin,kind:t.kind,details:true}]});
    if(check.result!==true)throw new HttpError(409,'Weltprüfung: '+check.result);
    return out;
   }
   if(b.package===rollbackPackage){
    const sources=[];
    for(const id of ['E27_001','E27_002','E27_003','E03_001']){
     const pkg=row(p,id);
     if(!pkg)throw new HttpError(409,'Veröffentlichte R5-Quelle fehlt: '+id);
     for(const f of JSON.parse(pkg.report_json).files.filter(legacyRavenhillFile)){
      sources.push({f,bytes:storedZipEntry(pkg.zip,f.fileName)});
     }
    }
    if(sources.length!==67)throw new HttpError(409,'Bestand der 67 R5-Bauabschnitte hat sich geändert.');
    return run({project:p,rollbackSources:sources,worldDir:campus.config.worldSources.live});
   }
   if(b.package===watchPackage&&!row(p,rollbackPackage))throw new HttpError(409,'Zuerst den Rückbau am Rabenberg veröffentlichen.');
   if(b.package===gateRepairId){
    const completed=db.prepare('SELECT 1 FROM erebor_finished_plans WHERE version=? AND site=? AND name=?');
    const sources=gateSources.map(([part,id,sha])=>{
      const source=row(p,part),f=source&&JSON.parse(source.report_json).files.find(file=>file.id===id&&file.sha256===sha);
      if(!f||!completed.get(p.version,f.cannon,id))throw new HttpError(409,'Am Tor fehlt eine Originaldatei oder ihre Fertigmeldung: '+id);
      return {f,bytes:storedZipEntry(source.zip,f.fileName)};
    });
    return run({project:p,gateSources:sources,worldDir:campus.config.worldSources.live});
   }
   if(parents.length){
    const {entries,position,candidates}=campus.checkDispatchRepair(p.version,b.package);
    const sources=entries.map(e=>{
     const pkg=row(p,e.part), f=pkg&&JSON.parse(pkg.report_json).files.find(f=>f.id===e.name&&f.sha256===e.sha256);
     if(!f)throw new HttpError(409,'Originaldatei geändert: '+e.name);
     return {f,bytes:storedZipEntry(pkg.zip,f.fileName)};
    });
    const result=dispatchRepair(b.package,sources,position);
    if(neighborPack(b.package)){
     const checks=candidates.map(candidate=>{const {f,bytes}=sources.find(s=>s.f.id===candidate.name);
      return {name:f.id,bytes,anchor:f.origin,kind:f.kind,outdoor:candidate.outdoor,publishedMountainWork:p.version===12&&DESIGN_REVISION===5,details:true};
     });
     if(!checks.length)throw new HttpError(409,'Die Bergspalte wartet auf eine frühere Bauphase oder Geländefreigabe.');
     const verified=await run({worldDir:campus.config.worldSources.live,transferChecks:checks});
     if(!verified.some(row=>row.result===true))throw new HttpError(409,verified.map(row=>row.name+' · '+row.result).join(' / '));
     result.report.ready=verified.filter(row=>row.result===true).map(row=>row.name);
    }
    return result;
   }
   if(!split)return run({project:p,package:b.package,worldDir:campus.config.worldSources.live});
   campus.checkHallSplit(p.version);
   const hallSources=hallParents.map(id=>{
    const pkg=row(p,id.includes('_Y64_')?'E05_001':'E05_003');
    const f=pkg&&JSON.parse(pkg.report_json).files.find(f=>f.id===id);
    if(!f)throw new HttpError(409,'Originalplan fehlt: '+id);
    return {f,bytes:storedZipEntry(pkg.zip,f.fileName)};
   });
   return run({project:p,hallSources,worldDir:campus.config.worldSources.live});
  };
  const convert=b.treeMode==='saplings'&&b.package==='E01_901';
  if(b.treeMode!==undefined&&!convert)throw new HttpError(400,'Baummodus ist nur für die Hanggruppen verfügbar.');
  if(convert&&(!exists||b.previousSha!==exists.sha256))throw new HttpError(409,'Aktuellen Stand der Hanggruppen abrufen.');
  if(exists&&(!convert||JSON.parse(exists.report_json).materials['minecraft:spruce_sapling']))return{unchanged:true,package:summary(exists),worldPlacement:false};
  for(const [k,v]of previews)if(v.expires<Date.now())previews.delete(k);
  if(b.dryRun){if(!campus.config.worldSources.live)throw new HttpError(503,'Gespeicherte Welt fehlt');const out=await prepare();if(project(req).version!==p.version)throw new HttpError(409,'Projekt während Prüfung geändert');const bytes=Buffer.from(out.bytes),sha256=createHash('sha256').update(bytes).digest('hex'),preview=randomUUID();previews.clear();previews.set(preview,{project:p.id,version:p.version,package:b.package,user:actor.user.id,previousSha:exists?.sha256,bytes,sha256,report:out.report,expires:Date.now()+300000});return{dryRun:true,preview,sha256,report:out.report,worldPlacement:false};}
  const v=previews.get(b.preview);if(!v||v.project!==p.id||v.version!==p.version||v.package!==b.package||v.user!==actor.user.id)throw new HttpError(409,'Erst dryRun durchführen.');const worldDir=campus.config.worldSources.live;
  const refresh=v.report.sourceRegions.some(r=>{
   const stamp=regionMtime(worldDir,...r.region);
   return r.changedDuringRead || (stamp?new Date(stamp).toISOString():null)!==r.savedAt;
  });
  if(refresh||neighborPack(b.package)||workPart(b.package)){
   // Repeat protection, terrain and chunk-coverage checks from fresh region
   // buffers. Never publish a preview if any resulting NBT differs.
   const current=await prepare();
   if(!sameArchitectureOutput(v.report,current.report))throw new HttpError(409,'Bauzellen oder Schutzbereich seit dryRun geändert; erneut prüfen.');
   if(neighborPack(b.package)&&!current.report.ready.some(name=>v.report.ready.includes(name)))throw new HttpError(409,'Die geprüften Bauabschnitte sind inzwischen gesperrt.');
  }
  return tx(db,()=>{if(project(req).version!==p.version||row(p,b.package)?.sha256!==v.previousSha)throw new HttpError(409,'Projekt oder Paket inzwischen geändert');const at=new Date().toISOString();
   if(split)campus.checkHallSplit(p.version);
   if(workPart(b.package))campus.checkWorkPart(p.version,b.package);
   if(parents.length){
    const current=campus.checkDispatchRepair(p.version,b.package);
    if(current.entries.some((e,i)=>e.sha256!==v.report.sourceHashes[i])||
       neighborPack(b.package)&&!current.candidates.some(e=>v.report.ready.includes(e.name)))throw new HttpError(409,'Freigabe oder Originaldatei seit Vorschau geändert.');
   }
   if(convert){
    if(v.previousSha!==b.previousSha||v.report.clearBlocks||v.report.unknownCells||v.report.protectedCells)throw new HttpError(409,'Stand oder Bauzellen der Hanggruppen prüfen.');
    db.prepare('UPDATE project_architecture_packages SET sha256=?,zip=?,report_json=?,saved_at=?,user_id=? WHERE project_id=? AND base_version=? AND revision=? AND package_id=? AND sha256=?').run(v.sha256,v.bytes,JSON.stringify(v.report),at,actor.user.id,p.id,p.version,DESIGN_REVISION,b.package,b.previousSha);
   }else db.prepare('INSERT INTO project_architecture_packages VALUES(?,?,?,?,?,?,?,?,?)').run(p.id,p.version,DESIGN_REVISION,b.package,v.sha256,v.bytes,JSON.stringify(v.report),at,actor.user.id);
   logActivity(db,actor,'project.architecture.prepare',p.id,{baseVersion:p.version,revision:DESIGN_REVISION,package:b.package,files:v.report.files.length,blocks:v.report.blocks});previews.delete(b.preview);if(split||parents.length||workPart(b.package))campus.hallSplitPublished();campus.hub?.bump('erebor.catalog');return{saved:true,package:summary(row(p,b.package)),worldPlacement:false};});
 });
 const downloadRow=req=>{const p=project(req),revision=Number(req.query.revision),version=Number(req.query.version);if(!Number.isSafeInteger(revision)||!Number.isSafeInteger(version))throw new HttpError(400,'version und revision fehlen');const r=row(p,req.params.package,revision,version);if(!r)throw new HttpError(404,'Architekturpaket nicht veröffentlicht');return r;};
 app.get('/api/projects/:id/architecture/:package/:file/preview.png',async(req,reply)=>{
  const r=downloadRow(req),file=JSON.parse(r.report_json).files.find(f=>f.id===req.params.file);if(!file)throw new HttpError(404,'Bauplan fehlt');
  reply.header('X-Blueprint-Version',String(r.base_version)).header('X-Architecture-Revision',String(r.revision));
  return sendPackagePreview(req,reply,blueprintPreviews,file,()=>{const bytes=storedZipEntry(r.zip,file.fileName);if(!bytes||createHash('sha256').update(bytes).digest('hex')!==file.sha256)throw new HttpError(503,'Prüfsumme stimmt nicht');return bytes;});
 });
 app.get('/api/projects/:id/architecture/:package.zip',async(req,reply)=>{const r=downloadRow(req);return reply.type('application/zip').header('Cache-Control','private, no-store').header('X-Campus-SHA256',r.sha256).header('Content-Disposition',`attachment; filename="EREBOR_${r.package_id}_R${r.revision}.zip"`).send(Buffer.from(r.zip));});
 app.get('/api/projects/:id/architecture/:package/:file.nbt',async(req,reply)=>{const r=downloadRow(req),f=JSON.parse(r.report_json).files.find(f=>f.id===req.params.file);if(!f)throw new HttpError(404,'Bauplan fehlt');const bytes=storedZipEntry(r.zip,f.fileName);if(!bytes||createHash('sha256').update(bytes).digest('hex')!==f.sha256)throw new HttpError(503,'Prüfsumme stimmt nicht');return reply.type('application/octet-stream').header('Cache-Control','private, no-store').header('X-Campus-SHA256',f.sha256).header('X-Campus-Origin',f.origin.join(',')).header('X-Campus-Cannon',f.cannon).header('Content-Disposition',`attachment; filename="${f.fileName}"`).send(bytes);});
}
