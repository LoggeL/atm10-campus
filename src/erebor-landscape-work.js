import {createHash} from 'node:crypto';
import {storedZipEntry} from './zip.js';
import {ereborUploadName} from './erebor-file.js';
import {inRange} from './erebor-interior.js';
import {isDeepStrictEqual as same} from 'node:util';
const groveSlots=new Set(['K10G','K10I','K01A','K04E','K31A','K31B']);
export function oldTreeInput(key,job){
 const d=job?.desired,s=job?.source;
 if(!s||!d||d.version!==12||d.owner!=='Erebor'||job.phase!=='build'||d.rotation!=='none'||d.mirror!=='none'||
    !same(job.size,[32,32,32])||!Object.keys(job.materials??{}).some(id=>id.endsWith('_leaves'))||
    d.file!==ereborUploadName(d.blueprint+'.nbt',d.sha256)||s.sha256!==d.sha256)return false;
 return job.surface===true&&s.fileName===d.blueprint+'.nbt'||
  job.interior===true&&groveSlots.has(key)&&s.part==='E01_901'&&s.name===d.blueprint;
}

export function readySurface(job,report,key){
 const signal=report?.stations?.[key],d=job?.desired;
 const grove=groveSlots.has(key)&&job?.interior===true&&job.source?.part==='E01_901';
 return report?.ereborProjectWork===1&&report.surfaceModeTracker===1&&(job?.surface===true||grove)&&
  job.phase==='build'&&!job.started&&!job.tainted&&!job.placed&&d?.owner==='Erebor'&&
  d.options?.replace_mode===0&&d.options.skip_missing===false&&d.options.replace_block_entities===false&&
  signal?.state==='PAUSED'&&signal.status==='ready'&&signal.ready&&signal.aligned&&
  signal.fuel>0&&signal.placed===0&&signal.owner===d.owner&&signal.upload===d.file&&
  same(signal.anchor,d.anchor)&&same(signal.size,job.size)&&same(signal.options,[0,false,false]);
}

const catalogs=new WeakMap();
// The Homebox derives a surface upload from the coordinates and the actual
// NBT hash. Keep the two archive names separate for dispatch and receipts.
function coordinateName(pos){
 const [x,y,z]=pos;
 return 'EREBOR_HAUT_R'+(x>>9)+'_'+(z>>9)+'_X'+x+'_Y'+y+'_Z'+z;
}
export function surfaceTransport(args){
 const d=args?.desired;
 if(args?.kind!=='surface'||args.version!==12||!Array.isArray(d?.anchor)||
    !/_[AB]$/.test(d.blueprint))return args;
 const name=coordinateName(d.anchor);
 if(![name+'_A',name+'_B'].includes(d.blueprint)||d.file!==ereborUploadName(name+'.nbt',d.sha256))
  throw Error('Außenhaut-Teilplan und Druckeranker weichen ab.');
 return {...args,desired:{...d,blueprint:name}};
}
// Use the very same content-addressed upload on the first-ready fast path.
// The normal retained-job validation still rereads the published bytes and world.
export function expectedSurfaceUpload(job){
 const d=job?.desired;
 if(!job?.surface||d?.version!==12||!Array.isArray(d.anchor)||d.anchor.length!==3||
    !d.anchor.every(Number.isSafeInteger)||!d.blueprint)return null;
 const name=coordinateName(d.anchor);
 if(!/_[AB]$/.test(d.blueprint))return ereborUploadName(d.blueprint+'.nbt',d.sha256);
 if(![name+'_A',name+'_B'].includes(d.blueprint)||job.source?.r!==2||
    job.source.fileName!==d.blueprint+'.nbt'||job.source.sha256!==d.sha256)return null;
 return ereborUploadName(name+'.nbt',d.sha256);
}
export function rejectedSplit(job){
 const d=job?.desired,s=job?.source;
 if(!job?.surface||job.loaded||job.started||job.startPending||job.placed||job.seen||job.tainted||
    job.selection||d?.version!==12||d.owner!=='Erebor'||s?.r!==2||!Array.isArray(d.anchor)||
    !same(d.options,{replace_mode:0,replace_block_entities:false,skip_missing:false}))return false;
 const name=coordinateName(d.anchor);
 return [name+'_A',name+'_B'].includes(d.blueprint)&&s.fileName===d.blueprint+'.nbt'&&
  s.sha256===d.sha256&&d.file===ereborUploadName(s.fileName,d.sha256);
}
// These particular inputs were removed before Create could issue a finish receipt.
const releasedSurfaceJobs=new Map([
 ['K20A','EREBOR_HAUT_R-3_-20_X-1312_Y64_Z-9792'],
 ['K20B','EREBOR_HAUT_R-3_-20_X-1344_Y64_Z-10016'],
 ['K36A','EREBOR_HAUT_R-1_-18_X-480_Y64_Z-9056'],
]);
export function releasedSurface(site,slot,job,signal){
 return job?.loaded===true&&!job.replayedAfterRelease&&job.phase==='build'&&
  ((job.surface===true&&job.desired?.blueprint===releasedSurfaceJobs.get(site+slot))||!!oldTreeInput(site+slot,job))&&job.desired?.owner==='Erebor'&&
  signal?.ready===true&&signal.state==='STOPPED'&&signal.status==='idle'&&signal.empty===true&&signal.upload===''&&!signal.finish;
}
export function initLandscapeWork(db){
 db.exec(`CREATE TABLE IF NOT EXISTS erebor_surface_dispatch(v INTEGER,r INTEGER,file TEXT,sha TEXT,site TEXT,slot TEXT,done INTEGER DEFAULT 0,PRIMARY KEY(v,r,file,sha))`);
 db.exec(`CREATE TABLE IF NOT EXISTS erebor_surface_legacy(v INTEGER,r INTEGER,file TEXT,sha TEXT,next_sha TEXT,entry TEXT,nbt BLOB,PRIMARY KEY(v,r,file,sha))`);
}
export function carrySurfaceJobs(db,v,r,old,zip,next){
 const updated=new Map(next.files.map(f=>[f.fileName,f.sha256]));
 const find=db.prepare('SELECT site,slot,done FROM erebor_surface_dispatch WHERE v=? AND r=? AND file=? AND sha=?');
 const keep=db.prepare('INSERT INTO erebor_surface_legacy VALUES(?,?,?,?,?,?,?)');
 const carry=db.prepare('INSERT INTO erebor_surface_dispatch(v,r,file,sha,site,slot,done) VALUES(?,?,?,?,?,?,?)');
 for(const f of old.files){
  const sha=updated.get(f.fileName);
  if(sha===f.sha256)continue;
  const key=[v,r,f.fileName,f.sha256],row=find.get(...key);
  if(!row)continue;
  if(!row.done){
   const data=storedZipEntry(zip,f.fileName);
   if(!data||createHash('sha256').update(data).digest('hex')!==f.sha256)throw Error('Vorherige aktive NBT nicht bestätigt.');
   keep.run(...key,sha??null,JSON.stringify(f),data);
  }
  if(sha)carry.run(v,r,f.fileName,sha,row.site,row.slot,row.done);
 }
}
export function landscapeFiles(db,v,r){
 const parts=db.prepare('SELECT id,version FROM erebor_surface_parts WHERE v=? AND r=? ORDER BY id').all(v,r);
 const key=JSON.stringify([v,r,parts]);
 const cached=catalogs.get(db);
 if(cached?.key===key)return cached.files;
 const query=db.prepare('SELECT report FROM erebor_surface_parts WHERE v=? AND r=? AND id=?');
 const files=[];
 for(const part of parts)for(const f of JSON.parse(query.get(v,r,part.id).report).files){
  files.push({...f,part:part.id,r});
 }
 files.sort((a,b)=>a.origin[1]-b.origin[1]||a.fileName.localeCompare(b.fileName));
 catalogs.set(db,{key,files});
 return files;
}
function book(db,v,r){
 return new Map(db.prepare('SELECT file,sha,done,site,slot FROM erebor_surface_dispatch WHERE v=? AND r=?').all(v,r).map(e=>[e.file+'|'+e.sha,e]));
}
export function landscapeProgress(db,v,r){
 const task={total:0,done:0,inProgress:0,open:0};
 const booked=book(db,v,r);
 for(const f of landscapeFiles(db,v,r)){
  const row=booked.get(f.fileName+'|'+f.sha256);
  task.total++;task[row?(row.done?'done':'inProgress'):'open']++;
 }
 return task;
}
export function landscapeQueue(db){
 initLandscapeWork(db);
 const revision=v=>db.prepare('SELECT revision FROM erebor_landscape WHERE project_version=?').get(v)?.revision;
 function restore(v,source){
  const row=db.prepare('SELECT report,zip FROM erebor_surface_parts WHERE v=? AND r=? AND id=?').get(v,source.r,source.part);
  let f=row&&JSON.parse(row.report).files.find(f=>f.fileName===source.fileName&&f.sha256===source.sha256);
  let bytes;
  if(f)bytes=storedZipEntry(row.zip,f.fileName);
  else{
   const previous=db.prepare('SELECT entry,nbt FROM erebor_surface_legacy WHERE v=? AND r=? AND file=? AND sha=?').get(v,source.r,source.fileName,source.sha256);
   if(previous){f=JSON.parse(previous.entry);bytes=Buffer.from(previous.nbt);}
  }
  if(!f)throw Error('Veröffentlichter Landschaftsplan hat sich geändert.');
  if(!bytes||createHash('sha256').update(bytes).digest('hex')!==f.sha256)throw Error('Landschaftsdatei stimmt nicht mit dem Paket überein.');
  if(f.splitFrom&&f.splitFrom!==coordinateName(f.origin)+'.nbt')throw Error('Außenhaut-Ursprung geändert.');
  const desired={file:ereborUploadName(f.splitFrom??f.fileName,f.sha256),blueprint:f.fileName.slice(0,-4),sha256:f.sha256,anchor:f.origin,version:v,owner:'Erebor',mirror:'none',rotation:'none',options:{replace_mode:0,replace_block_entities:false,skip_missing:false}};
  return {bytes,job:{desired,size:[32,32,32],blocks:f.blocks,materials:f.materials,source,phase:'build',surface:true,loaded:false,seen:0}};
 }
 const deferred=new Map();
 // These two operators requested an in-progress revision change. The native
 // printer must release the old input before the new reservation is adopted.
 const requestedSwitch=new Map([
  ['K20C','campus_88d06245-a7f8-8d0d-95f6-f57c2d1e7b00.nbt'],
  ['K36C','campus_cec97c6f-482e-8dcc-90b3-eb8186b1ab16.nbt'],
 ]);
 function successor(v,site,slot,job){
  if(!job?.surface||!job.loaded||requestedSwitch.get(site+slot)!==job.desired.file)return null;
  const s=job.source;
  const next=db.prepare(`SELECT l.next_sha sha FROM erebor_surface_legacy l
   JOIN erebor_surface_dispatch old ON old.v=l.v AND old.r=l.r AND old.file=l.file AND old.sha=l.sha
   JOIN erebor_surface_dispatch n ON n.v=l.v AND n.r=l.r AND n.file=l.file AND n.sha=l.next_sha
   WHERE l.v=? AND l.r=? AND l.file=? AND l.sha=? AND old.site=? AND old.slot=?
    AND n.site=old.site AND n.slot=old.slot AND n.done=0 AND old.done=0`).get(v,s.r,s.fileName,s.sha256,site,slot);
  if(!next||revision(v)!==s.r)return null;
  return {...s,sha256:next.sha};
 }
 function idleRevision(v,site,slot,job){
  const s=job.source,d=job.desired;
  const ref=oldTreeInput(site+slot,job);
  if(!s||d.version!==v||(releasedSurfaceJobs.get(site+slot)!==d.blueprint&&!ref)||d.blueprint+'.nbt'!==s.fileName||
     d.sha256!==s.sha256||d.file!==ereborUploadName(s.fileName,s.sha256)||revision(v)!==s.r)return null;
  const row=db.prepare('SELECT report FROM erebor_surface_parts WHERE v=? AND r=? AND id=?').get(v,s.r,s.part);
  const file=row&&JSON.parse(row.report).files.find(f=>f.fileName===s.fileName&&same(f.origin,d.anchor));
  if(!file||!same(job.size,[32,32,32])||(ref&&(file.sha256===s.sha256||Object.keys(file.materials).some(id=>id.endsWith('_leaves')))))return null;
  const owns=db.prepare('SELECT 1 FROM erebor_surface_dispatch WHERE v=? AND r=? AND file=? AND sha=? AND site=? AND slot=? AND done=0');
  const reserved=sha=>owns.get(v,s.r,s.fileName,sha,site,slot);
  if(!reserved(s.sha256)||!reserved(file.sha256))return null;
  if(file.sha256!==s.sha256&&!db.prepare('SELECT 1 FROM erebor_surface_legacy WHERE v=? AND r=? AND file=? AND sha=? AND next_sha=?')
     .get(v,s.r,s.fileName,s.sha256,file.sha256))return null;
  return {...s,sha256:file.sha256};
 }
 return {restore,successor,idleRevision,releasePrevious(v,site,slot,job){
  const s=job.source;
  if(!db.prepare('DELETE FROM erebor_surface_dispatch WHERE v=? AND r=? AND file=? AND sha=? AND site=? AND slot=? AND done=0').run(v,s.r,s.fileName,s.sha256,site,slot).changes)throw Error('Vorherige Reservierung hat gewechselt.');
 },finish(v,site,slot,job){
  const s=job.source;
  const changed=db.prepare('UPDATE erebor_surface_dispatch SET done=1 WHERE v=? AND r=? AND site=? AND slot=? AND file=? AND sha=? AND done=0').run(v,s.r,site,slot,s.fileName,s.sha256);
  if(!changed.changes)throw Error('Landschaftsreservierung passt nicht zur Kanone.');
  const old=db.prepare('SELECT next_sha FROM erebor_surface_legacy WHERE v=? AND r=? AND file=? AND sha=?').get(v,s.r,s.fileName,s.sha256);
  if(old?.next_sha)db.prepare('UPDATE erebor_surface_dispatch SET done=1 WHERE v=? AND r=? AND site=? AND slot=? AND file=? AND sha=?').run(v,s.r,site,slot,s.fileName,old.next_sha);
 },async candidate(p,site,slot,pos,verify,explain=()=>{},retained=null){
  const v=p.current_version,r=revision(v);
  if(r==null||retained&&retained.source?.r!==r)return null;
  const booked=book(db,v,r),columns=new Set();
  const occupied=new Set(db.prepare('SELECT file FROM erebor_surface_dispatch WHERE v=? AND done=0').all(v).map(row=>row.file));
  const owns=(f,row)=>row&&!row.done&&row.site===site&&row.slot===slot&&!db.prepare(`SELECT 1 FROM erebor_surface_dispatch
   WHERE v=? AND file=? AND done=0 AND NOT(r=? AND sha=? AND site=? AND slot=?)`).get(v,f.fileName,r,f.sha256,site,slot);
  let checks=0;
  for(const f of landscapeFiles(db,v,r)){
   const col=f.origin[0]+','+f.origin[2],existing=booked.get(f.fileName+'|'+f.sha256);
   if(existing?.done)continue;
   if(columns.has(col))continue;
   columns.add(col);
   if(retained&&(f.fileName!==retained.source.fileName||f.sha256!==retained.source.sha256||f.part!==retained.source.part))continue;
   if(!inRange(f.origin,[32,32,32],pos)||!retained&&occupied.has(f.fileName))continue;
   if(retained&&!owns(f,existing))return null;
   const key=f.fileName+f.sha256,cached=deferred.get(key);
   if(cached?.until>Date.now()){explain('Außenhaut: Weltprüfung',f.fileName,cached.reason);continue;}
   if(++checks>3)break;
   const source={r,part:f.part,fileName:f.fileName,sha256:f.sha256};
   const pkg=restore(v,source);
   const check=await verify(pkg);
   if(check!==true){
    const reason=typeof check==='string'?check:'Ziel oder Untergrund nicht freigegeben';
    deferred.set(key,{until:Date.now()+300000,reason});explain('Außenhaut: Weltprüfung',f.fileName,reason);continue;
   }
   if(retained){
    const after=book(db,v,r),first=landscapeFiles(db,v,r).find(g=>g.origin[0]===f.origin[0]&&g.origin[2]===f.origin[2]&&!after.get(g.fileName+'|'+g.sha256)?.done);
    if(revision(v)!==r||!same(first,f)||!owns(f,after.get(f.fileName+'|'+f.sha256))||!same(restore(v,source).job,pkg.job))return null;
    return pkg; // Read-only revalidation of the exact existing dispatch.
   }
   return {...pkg,entry:source,release(){
    if(revision(v)!==r||!landscapeFiles(db,v,r).some(g=>g.fileName===f.fileName&&g.sha256===f.sha256))throw Error('Landschaftsrevision hat gewechselt.');
    db.prepare('INSERT INTO erebor_surface_dispatch(v,r,file,sha,site,slot) VALUES(?,?,?,?,?,?)').run(v,r,f.fileName,f.sha256,site,slot);
   }};
  }
  return null;
 }};
}
