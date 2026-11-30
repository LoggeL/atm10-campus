// Offline/read-only collision proof and insert-only durable retirement ledger.
// No native grants, jobs, uploads, world checks, completion or receipt writes.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {R010,r010Excluded,assertR010Allowed,filterR010} from './watercity-r010-exclusion.js';
import {HttpError} from './auth.js';
import {parseNBT,decodeMaybeCompressed} from './nbt.js';
import {storedZipEntry} from './zip.js';
import {DESIGN_REVISION} from './erebor-design.js';
import {ereborUploadName} from './erebor-file.js';
const need=(ok,msg)=>{if(!ok)throw new HttpError(409,'Watercity R0-10: '+msg);};
const norm=v=>v instanceof Uint8Array?{sha256:sha(v)}:v===null||typeof v!=='object'?v:Array.isArray(v)?v.map(norm):Object.fromEntries(Object.keys(v).sort().map(k=>[k,norm(v[k])]));
export const canonical=v=>JSON.stringify(norm(v));
export const sha=v=>createHash('sha256').update(typeof v==='string'||v instanceof Uint8Array?v:canonical(v)).digest('hex');
const key=p=>p.join(',');
const vector=(p,size=false)=>Array.isArray(p)&&p.length===3&&p.every(n=>Number.isSafeInteger(n)&&(!size||n>0));
function input(root){
 const plan=join(root,'joint-523f88e9d31f/outputs/priority-ten');
 const manifest=readFileSync(join(plan,'manifest.json')),raw=readFileSync(join(plan,'plots/R0-10.json.gz'));
 const starter=readFileSync(join(root,'rebuild-h_azfweg/starter-exact-additive-mask.json'));
 need(sha(manifest)===R010.manifestSHA256&&sha(raw)===R010.plotSHA256&&sha(starter)===R010.starterSHA256,'fixed sealed inputs drift');
 const plot=JSON.parse(gunzipSync(raw)),placed=JSON.parse(starter);
 const houses=new Map(plot.houseTargets.map(t=>[key(t.pos),t]));
 need(houses.size===R010.houseTargets&&plot.homes.length===2&&plot.parcel==='R0-10','exact two-house target set');
 const remaining=new Set(houses.keys()),guard=new Set(houses.keys()),access=new Set();
 let floors=0;
 for(const [p,state] of placed){
  need(vector(p),'invalid starter position');guard.add(key(p));
  if(houses.has(key(p))){need(same(houses.get(key(p)).state,state),'starter/house target divergence');remaining.delete(key(p));floors++;}
  else for(let dy=1;dy<=2;dy++){const k=key([p[0],p[1]+dy,p[2]]);guard.add(k);access.add(k);}
 }
 need(placed.length===548&&floors===320&&remaining.size===830,'exact additive starter reconciliation');
 return {houses,remaining,guard,access};
}
export function sourceCoverage(db,guard){
 const relevant=[],packs=db.prepare("SELECT package_id,sha256,report_json FROM project_architecture_packages WHERE project_id='erebor' AND base_version=12 AND revision=5 ORDER BY package_id").all();
 const points=[...guard].map(k=>k.split(',').map(Number)),lo=[0,1,2].map(i=>Math.min(...points.map(p=>p[i]))),hi=[0,1,2].map(i=>Math.max(...points.map(p=>p[i])));let files=0;
 for(const p of packs){
  const report=JSON.parse(p.report_json);need(Array.isArray(report.files),'unknown publication files');
  let hit=p.package_id==='E25_008';
  for(const f of report.files){
   files++;need(vector(f.origin)&&vector(f.size,true),'unknown full published box');
   if(f.origin.every((n,i)=>n<=hi[i]&&n+f.size[i]>lo[i])&&points.some(pos=>pos.every((n,i)=>n>=f.origin[i]&&n<f.origin[i]+f.size[i])))hit=true;
  }
  if(hit)relevant.push({part:p.package_id,zipSHA256:p.sha256,reportSHA256:sha(p.report_json)});
 }
 return {relevant,packages:packs.length,files};
}
function retained(db){
 const open=db.prepare('SELECT * FROM watercity_dispatch WHERE closed=0 ORDER BY slot').all();
 need(open.length===9&&new Set(open.map(d=>d.slot)).size===9&&open.every(d=>/^P0[123][ABC]$/.test(d.slot)),'exact nine retained dispatches');
 return open.map(d=>{
  const selection=db.prepare('SELECT * FROM erebor_selections WHERE id=?').get(d.id);
  need(selection?.version===12&&selection.status==='waiting'&&!r010Excluded(selection),'retained selection identity/status');
  return {dispatch:d,selection};
 });
}
function unused(db){
 for(const r of db.prepare('SELECT * FROM erebor_selections WHERE version=12').all())need(!r010Excluded(r)&&!r010Excluded(JSON.parse(r.job)),'excluded original already selected');
 for(const r of db.prepare('SELECT * FROM erebor_helpers WHERE version=12').all())need(!r010Excluded(r)&&(!r.job||!r010Excluded(JSON.parse(r.job))),'excluded original helper reservation');
 for(const r of db.prepare('SELECT state FROM erebor_queue_sites').all())need(!r010Excluded(JSON.parse(r.state)?.job),'excluded original main reservation');
 for(const r of db.prepare('SELECT name FROM erebor_finished_plans WHERE version=12').all())need(!r010Excluded(r),'excluded original has receipt');
}
export function reviewR010(db,root){
 const p=db.prepare("SELECT current_version,plan_json FROM build_projects WHERE id='erebor'").get();
 need(p?.current_version===12&&DESIGN_REVISION===5&&sha(p.plan_json)===R010.planSHA256,'plan/protection/version drift');
 const {houses,remaining,guard,access}=input(root),coverage=sourceCoverage(db,guard),points=[...guard].map(k=>k.split(',').map(Number));
 const overlaps=[],remainingUnion=new Set(),accessThreats=[],clearanceOnly=[];let decoded=0,paddingOnly=0;
 for(const c of coverage.relevant){
  const p=db.prepare("SELECT zip,report_json,sha256 FROM project_architecture_packages WHERE project_id='erebor' AND base_version=12 AND revision=5 AND package_id=?").get(c.part);
  need(p.zip&&sha(p.zip)===p.sha256,'original ZIP drift: '+c.part);
  for(const f of JSON.parse(p.report_json).files){
   if(!points.some(pos=>pos.every((n,i)=>n>=f.origin[i]&&n<f.origin[i]+f.size[i])))continue;
   const bytes=storedZipEntry(p.zip,f.fileName);need(bytes&&sha(bytes)===f.sha256,'original NBT drift');
   const n=parseNBT(decodeMaybeCompressed(bytes)).value;
   need(same(n.size,f.size)&&Array.isArray(n.blocks)&&Array.isArray(n.palette),'unknown original volume');decoded++;
   const hits=new Set(),accessHits=new Set(),guardHits=new Set();
   for(const b of n.blocks){
    need(vector(b.pos)&&b.pos.every((v,i)=>v>=0&&v<n.size[i])&&n.palette[b.state],'invalid original cell');
    if(n.palette[b.state].Name==='minecraft:structure_void')continue;
    const k=key(b.pos.map((v,i)=>v+f.origin[i]));
    if(guard.has(k))guardHits.add(k);
    if(remaining.has(k)){hits.add(k);remainingUnion.add(k);}
    // Existing access floor targets stay intact. Air-only legacy clears cannot
    // obstruct clearance, but a future solid build must be accounted for.
    if(access.has(k)&&!['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(n.palette[b.state].Name))accessHits.add(k);
   }
   if(hits.size)overlaps.push({id:f.id,part:c.part,sha256:f.sha256,kind:f.kind,overlap:hits.size});
   if(accessHits.size)accessThreats.push({id:f.id,part:c.part,sha256:f.sha256,overlap:accessHits.size,excluded:r010Excluded(f),finished:!!db.prepare('SELECT 1 FROM erebor_finished_plans WHERE version=12 AND site=? AND name=?').get(f.cannon,f.id)});
   if(!guardHits.size)paddingOnly++;
   else if(!hits.size&&!accessHits.size)clearanceOnly.push({id:f.id,sha256:f.sha256,guardWrites:guardHits.size});
  }
 }
 need(overlaps.length===4&&overlaps.every(o=>R010.exclusions.some(e=>e.id===o.id&&e.sha256===o.sha256&&e.part===o.part))&&remainingUnion.size===830,'exact four-file collision proof changed');
 unused(db);
 return {id:R010.id,manifestSHA256:R010.manifestSHA256,planSHA256:R010.planSHA256,houseTargets:houses.size,starterHouseTargets:320,remainingHouseTargets:remaining.size,
  remainingOverlap:remainingUnion.size,exclusions:overlaps.sort((a,b)=>a.id.localeCompare(b.id)),accessThreats,catalogPackages:coverage.packages,catalogFiles:coverage.files,
  coverage:coverage.relevant,guard:[...guard].sort(),decoded,paddingOnly,clearanceOnly,retained:norm(retained(db)),permission:false,nativeReady:false,job:null};
}
const table='watercity_r010_exclusion',audit='watercity_r010_audit';
export const hasR010=db=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE name GLOB 'watercity_r010_*'").get();
const quote=v=>"'"+v.replaceAll("'","''")+"'";
function forbiddenSQL(json){
 const names=R010.exclusions.flatMap(e=>[e.id,e.fileName]);
 const uploads=R010.exclusions.map(e=>ereborUploadName(e.fileName,e.sha256));
 const shas=R010.exclusions.map(e=>e.sha256);
 return `(json_extract(${json},'$.desired.blueprint') IN (${names.map(quote)}) OR json_extract(${json},'$.desired.file') IN (${uploads.map(quote)}) OR json_extract(${json},'$.desired.sha256') IN (${shas.map(quote)}))`;
}
function triggers(){
 const out=[];
 for(const t of [table,audit])for(const event of ['INSERT','UPDATE','DELETE'])out.push({name:t+'_'+event.toLowerCase(),sql:`CREATE TRIGGER ${t}_${event.toLowerCase()} BEFORE ${event} ON ${t} BEGIN SELECT RAISE(ABORT,'Watercity R0-10 immutable exclusion'); END`});
 const names=R010.exclusions.map(e=>quote(e.id)).join(','),shas=R010.exclusions.map(e=>quote(e.sha256)).join(',');
 for(const t of ['erebor_selections','erebor_helpers','erebor_queue_sites','erebor_finished_plans'])for(const event of ['INSERT','UPDATE']){
  const job=t==='erebor_queue_sites'?"json_extract(NEW.state,'$.job')":'NEW.job';
  const scalar=t==='erebor_queue_sites'?'0':`NEW.name IN (${names})`;
  const check=t==='erebor_finished_plans'?scalar:`(${scalar}${t==='erebor_selections'?` OR NEW.sha IN (${shas})`:''} OR CASE WHEN json_valid(${job}) THEN ${forbiddenSQL(job)} ELSE 0 END)`;
  const name='watercity_r010_'+t+'_'+event.toLowerCase();
  out.push({name,sql:`CREATE TRIGGER ${name} BEFORE ${event} ON ${t} WHEN ${check} BEGIN SELECT RAISE(ABORT,'Watercity R0-10 original legacy file excluded'); END`});
 }
 for(const event of ['UPDATE','DELETE']){
  const name='watercity_r010_source_'+event.toLowerCase();
  out.push({name,sql:`CREATE TRIGGER ${name} BEFORE ${event} ON project_architecture_packages WHEN OLD.project_id='erebor' AND OLD.base_version=12 AND OLD.revision=5 AND OLD.package_id='E25_008' BEGIN SELECT RAISE(ABORT,'Watercity R0-10 original archive immutable'); END`});
 }
 return out;
}
export function stageR010(db,root,{expectedRevision,expectedProofSHA256}={}){
 need(expectedRevision===0&&!hasR010(db),'initial CAS lost or already staged');
 need(/^[a-f0-9]{64}$/.test(expectedProofSHA256??''),'exact reviewed proof SHA required');
 db.exec('BEGIN IMMEDIATE');
 try{
  need(!hasR010(db),'initial CAS lost or already staged');
  const proof=reviewR010(db,root),proofSHA256=sha(proof);
  need(proofSHA256===expectedProofSHA256,'review/retained/source CAS changed');
  db.exec(`CREATE TABLE ${table}(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL CHECK(revision=1),proof TEXT NOT NULL,proof_sha TEXT NOT NULL);
   CREATE TABLE ${audit}(id TEXT PRIMARY KEY,proof_sha TEXT NOT NULL);`);
  db.prepare(`INSERT INTO ${table} VALUES(1,1,?,?)`).run(canonical(proof),proofSHA256);
  db.prepare(`INSERT INTO ${audit} VALUES(?,?)`).run(R010.id,proofSHA256);
  for(const t of triggers())db.exec(t.sql);
  const result=readR010(db);db.exec('COMMIT');return result;
 }catch(e){db.exec('ROLLBACK');throw e;}
}
export function readR010(db){
 need(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table),'durable exclusion missing');
 const row=db.prepare(`SELECT * FROM ${table} WHERE id=1`).get();
 need(row?.revision===1&&sha(row.proof)===row.proof_sha,'durable proof integrity');
 const proof=JSON.parse(row.proof);need(proof.id===R010.id&&proof.manifestSHA256===R010.manifestSHA256,'fixed exclusion identity drift');
 for(const t of triggers())need(db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?").get(t.name)?.sql===t.sql,'missing/changed exclusion trigger: '+t.name);
 need(db.prepare(`SELECT proof_sha FROM ${audit} WHERE id=?`).get(R010.id)?.proof_sha===row.proof_sha,'durable exclusion audit missing');
 const p=db.prepare("SELECT current_version,plan_json FROM build_projects WHERE id='erebor'").get();
 need(p?.current_version===12&&DESIGN_REVISION===5&&sha(p.plan_json)===proof.planSHA256,'plan/protection/version drift');
 need(same(sourceCoverage(db,new Set(proof.guard)).relevant,proof.coverage),'source coverage drift; reprove lane before use');
 for(const c of proof.coverage){
  const p=db.prepare("SELECT zip FROM project_architecture_packages WHERE project_id='erebor' AND base_version=12 AND revision=5 AND package_id=?").get(c.part);
  need(p?.zip&&sha(p.zip)===c.zipSHA256,'original archive bytes drift');
 }
 return {proofSHA256:row.proof_sha,proof,permission:false,nativeReady:false,job:null};
}

// Include package provenance and geometry, not only caller-editable group labels.
const scoped=f=>/^E2[56]_/.test(f?.part??'')||/^E2[56]$/.test(f?.group??'')||/^EREBOR_E2[56]_/.test(f?.id??f?.name??f?.desired?.blueprint??'')||
 ((f?.origin??f?.desired?.anchor)?.every((n,i)=>n<=[1138,72,-9102][i]&&n+(f?.size?.[i]??32)>[1101,63,-9138][i]));
export function assertR010Context(db,file){
 assertR010Allowed(file);
 if(scoped(file)&&hasR010(db))readR010(db);
}
export function filterR010Catalog(db,files){
 if(files.some(scoped)&&hasR010(db))readR010(db);
 return filterR010(files);
}
