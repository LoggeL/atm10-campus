import {Worker} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {requireActor,HttpError} from './auth.js';
import {tx,logActivity} from './db.js';
import {surfaceParts} from './erebor-surface.js';
import {storedZipEntry} from './zip.js';
import {landscapeProgress,carrySurfaceJobs} from './erebor-landscape-work.js';
import {sendCachedJson} from './http-cache.js';

// Publication totals are distinct from blocks placed in the Minecraft world.
export function surfaceOverview(db,project){
 const v=project.current_version;
 const row=db.prepare('SELECT revision,draft FROM erebor_landscape WHERE project_version=?').get(v);
 if(!row)return null;
 const draft=JSON.parse(row.draft),parts=surfaceParts(JSON.parse(project.plan_json),draft);
 const totals=db.prepare(`SELECT count(*) AS published,coalesce(sum(json_extract(summary,'$.files')),0) AS files,
  coalesce(sum(json_extract(summary,'$.blocks')),0) AS blocks,coalesce(sum(json_extract(summary,'$.trees')),0) AS trees,
  count(CASE WHEN json_extract(summary,'$.treeMode')='saplings' THEN 1 END) AS saplingParts
  FROM erebor_surface_parts WHERE v=? AND r=?`).get(v,row.revision);
 return {revision:row.revision,regions:parts.length,summitY:draft.summit[1],...totals,task:landscapeProgress(db,v,row.revision)};
}

export function registerSurface(app,campus){
 const {db,config}=campus,path='/api/projects/erebor/landschaft/bauplaene';
 db.exec('CREATE TABLE IF NOT EXISTS erebor_surface_parts(v INTEGER,r INTEGER,id TEXT,version INTEGER,summary TEXT,report TEXT,zip BLOB,PRIMARY KEY(v,r,id))');
 db.exec('CREATE INDEX IF NOT EXISTS idx_surface_stamp ON erebor_surface_parts(v,r,id,version)');
 const select=(fields)=>db.prepare('SELECT '+fields+' FROM erebor_surface_parts WHERE v=? AND r=? AND id=?');
 const summary=select('version,summary'),detail=select('report'),download=select('zip');
 function source(){
  const p=db.prepare("SELECT current_version v,plan_json FROM build_projects WHERE id='erebor'").get();
  const d=p&&db.prepare('SELECT revision r,draft FROM erebor_landscape WHERE project_version=?').get(p.v);
  if(!d)throw new HttpError(404,'Kein veröffentlichter Landschaftsentwurf.');
  return {v:p.v,r:d.r,plan:JSON.parse(p.plan_json),draft:JSON.parse(d.draft)};
 }
 let preparing=false,latest=null;
 // Only original, unclaimed files at the bottom of an open column may be
 // split. Never move an active upload or rewrite a completion receipt.
 function eligible(v,r,report){
  const rows=db.prepare('SELECT file,sha,done FROM erebor_surface_dispatch WHERE v=? AND r=?').all(v,r);
  const booked=new Set(rows.map(t=>t.file)),done=new Set(rows.filter(t=>t.done).map(t=>t.file+'|'+t.sha));
  const seen=new Set(),out=[];
  for(const f of [...report.files].sort((a,b)=>a.origin[1]-b.origin[1])){
   if(done.has(f.fileName+'|'+f.sha256))continue;
   const col=f.origin[0]+','+f.origin[2];
   if(seen.has(col))continue;
   seen.add(col);
   if(!booked.has(f.fileName)&&!f.splitFrom&&f.cannon&&f.blocks>1)out.push(f.fileName);
  }
  return out.slice(0,24);
 }
 function partFor(src,id){
  const part=surfaceParts(src.plan,src.draft).find(p=>p.id===id);
  if(!part)throw new HttpError(404,'Region fehlt.');return part;
 }
 app.get(path,async(req,reply)=>{
  requireActor(req,'read');const s=source();
  return sendCachedJson(req,reply,{projectVersion:s.v,revision:s.r,parts:surfaceParts(s.plan,s.draft).map(p=>{
   const r=summary.get(s.v,s.r,p.id);return {id:p.id,published:!!r,version:r?.version??0,...r&&JSON.parse(r.summary)};
  })});
 });
 app.get(path+'/:id',async(req,reply)=>{
  requireActor(req,'read');const s=source(),row=detail.get(s.v,s.r,req.params.id);
  if(!row)throw new HttpError(404,'Paket noch nicht veröffentlicht.');return sendCachedJson(req,reply,JSON.parse(row.report));
 });
 app.get(path+'/:id/:file',async(req,reply)=>{
  requireActor(req,'read');const s=source(),{id,file}=req.params;
  const row=download.get(s.v,s.r,id);
  if(!row)throw new HttpError(404,'Paket nicht gefunden.');
  const packed=file===id+'.zip',data=packed?Buffer.from(row.zip):/^EREBOR_HAUT_[A-Za-z0-9_-]+\.nbt$/.test(file)&&storedZipEntry(row.zip,file);
  if(!data)throw new HttpError(404,'Datei nicht gefunden.');
  return reply.type(packed?'application/zip':'application/octet-stream').header('Content-Disposition','attachment; filename="'+file+'"').send(data);
 });
 app.put(path+'/:id',async req=>{
  const actor=requireActor(req,'write'),s=source(),id=req.params.id,b=req.body,part=partFor(s,id);
  if(s.v!==b?.projectVersion||s.r!==b.revision||typeof b.dryRun!=='boolean'||!Number.isInteger(b.baseVersion))throw new HttpError(409,'Versionsstand prüfen.');
  const keys=[s.v,s.r,id],version=()=>summary.get(...keys)?.version??0;
  const convert=b.treeMode==='saplings';
  const split=b.splitBlocked===true;
  if(b.splitBlocked!==undefined&&(!split||convert||s.v!==12||s.r!==2))
   throw new HttpError(400,'Aufteilung nur für die bestehende Setzlingsplanung.');
  if(b.treeMode!==undefined&&!convert)throw new HttpError(400,'Unbekannter Baummodus.');
  if(version()!==b.baseVersion)throw new HttpError(409,'Paket inzwischen geändert.');
  if(!s.draft.placement?.surfaceOnly||s.draft.placement.excavation!==false||!config.worldSources.live)throw new HttpError(409,'Additiver Entwurf und gespeicherte Welt erforderlich.');
  if(b.dryRun){
   if(preparing)throw new HttpError(429,'Ein Landschaftspaket wird geprüft.');
   preparing=true;
   try{
    const previous=(convert||split)&&select('report,zip').get(...keys);
    if((convert||split)&&!previous)throw new HttpError(404,'Bestehendes Paket fehlt.');
    if(previous)previous.report=JSON.parse(previous.report);
    if(convert&&previous.report.treeMode==='saplings')return {dryRun:true,unchanged:true};
    const selected=split?eligible(s.v,s.r,previous.report):undefined;
    if(split&&!selected.length)return {dryRun:true,unchanged:true,splits:[]};
    const result=await new Promise((resolve,reject)=>{
     const w=new Worker(new URL('./erebor-surface-worker.js',import.meta.url),{workerData:{plan:s.plan,draft:s.draft,world:config.worldSources.live,part,previous,selected}});
     w.once('message',m=>m.error?reject(Error(m.error)):resolve(m));w.once('error',reject);w.once('exit',c=>{if(c)reject(Error('Landschaftsexport unterbrochen.'));});
    });
    if(split&&!result.splits?.length)return {dryRun:true,unchanged:true,splits:[]};
    const {report,zip,splits}=result,preview=createHash('sha256').update(zip).digest('hex');
    latest={keys,baseVersion:b.baseVersion,report,zip,preview,convert,split,splits,user:actor.user.id};
    return {dryRun:true,preview,files:report.files.length,blocks:report.blocks,splits};
   }finally{preparing=false;}
  }
  const check=latest;
  if(!check||check.user!==actor.user.id||check.preview!==b.preview||check.keys.join('/')!==keys.join('/')||check.baseVersion!==b.baseVersion||check.convert!==convert||check.split!==split)throw new HttpError(409,'Vorprüfung erneut ausführen.');
  return tx(db,()=>{
   if(version()!==b.baseVersion)throw new HttpError(409,'Paket inzwischen geändert.');
   if(split){
    const pending=eligible(s.v,s.r,JSON.parse(detail.get(...keys).report));
    if(!check.splits.every(t=>pending.includes(t.file)))throw new HttpError(409,'Bauplan inzwischen vergeben. Bitte erneut prüfen.');
   }
   const report=check.report,stats={files:report.files.length,blocks:report.blocks,trees:report.trees,treeMode:report.treeMode,unknown:report.unknown.length,supportedLater:report.supportedLater,savedAt:report.savedAt};
   if(convert){const old=select('report,zip').get(...keys);carrySurfaceJobs(db,s.v,s.r,JSON.parse(old.report),old.zip,report);}
   db.prepare('INSERT OR REPLACE INTO erebor_surface_parts VALUES(?,?,?,?,?,?,?)').run(...keys,b.baseVersion+1,JSON.stringify(stats),JSON.stringify(report),check.zip);
   logActivity(db,actor,'project.landscape.publish',id,{projectVersion:s.v,revision:s.r,...stats});latest=null;campus.hub?.bumpMany(['erebor.catalog','erebor.dashboard']);return stats;
  });
 });
}
