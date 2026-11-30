import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
export const input=process.env.WATERCITY_R010_CAPTURE;
export const root=process.env.WATERCITY_R010_ROOT;
export const ids=[
 'EREBOR_E25_BAU_AP1040_M9200_X1088_Y64_Z-9152_R5',
 'EREBOR_E25_AUSHUB_AP1040_M9200_X1088_Y64_Z-9152_R5',
 'EREBOR_E25_BAU_AP1200_M9200_X1120_Y64_Z-9152_R5',
 'EREBOR_E25_AUSHUB_AP1200_M9200_X1120_Y64_Z-9152_R5',
 'EREBOR_E25_BAU_AP1040_M9040_X1088_Y64_Z-9120_R5'];
// Exercise the actual predecessor implementation, not an invented old schema.
export async function stageV1(f){
 const base='dea7727ed496989a3fecabe7ca63a34103132dbf';
 const repo=new URL('../',import.meta.url),src=new URL('../src/',import.meta.url);
 for(const name of ['watercity-r010-ledger.js','watercity-r010-exclusion.js','watercity-r010-exclusion.json']){
  let raw=execFileSync('git',['show',base+':src/'+name],{cwd:repo,encoding:'utf8'});
  if(name.endsWith('.js'))raw=raw.replaceAll(/from '(\.\/[^']+)'/g,(_,p)=>"from '"+(p==='./watercity-r010-exclusion.js'?'./watercity-r010-exclusion.mjs':p==='./watercity-r010-exclusion.json'?'./watercity-r010-exclusion.json':new URL(p,src).href)+"'");
  writeFileSync(join(f.dir,name.replace(/\.js$/,'.mjs')),raw);
 }
 const m=await import(pathToFileURL(join(f.dir,'watercity-r010-ledger.mjs')).href),proof=m.reviewR010(f.db,root);
 return m.stageR010(f.db,root,{expectedRevision:0,expectedProofSHA256:m.sha(proof)});
}
let captured;
export function fixture(){
 const s=captured??=JSON.parse(readFileSync(input));
 const dir=mkdtempSync(join(process.env.TMPDIR,'r010-test-')),path=join(dir,'copy.sqlite'),db=new DatabaseSync(path);
 db.exec(`CREATE TABLE build_projects(id,current_version,plan_json);
 CREATE TABLE project_architecture_packages(project_id,base_version,revision,package_id,sha256,report_json,zip,saved_at,user_id,PRIMARY KEY(project_id,base_version,revision,package_id));
 CREATE TABLE erebor_selections(id INTEGER PRIMARY KEY,version,site,name,sha,job,bytes,previous,status);
 CREATE TABLE watercity_dispatch(id INTEGER PRIMARY KEY,slot,closed,at,state,placed,total,detail);
 CREATE UNIQUE INDEX watercity_open_slot ON watercity_dispatch(slot) WHERE closed=0;
 CREATE TABLE erebor_helpers(version,site,slot,name,job,completed,message);
 CREATE TABLE erebor_queue_sites(site PRIMARY KEY,state,payload);
 CREATE TABLE erebor_finished_plans(version,site,name,finished_at);
 CREATE TABLE project_stone_packages(project_id,version,cannon,part,report_json);
 CREATE TABLE activity(at,action,target,detail_json);
 CREATE TABLE erebor_automatic(version,site,enabled,started_upload,PRIMARY KEY(version,site));
 CREATE TABLE erebor_helper_mode(version PRIMARY KEY,enabled);
 CREATE TABLE erebor_massif_control(v PRIMARY KEY,stoneOnly);
 CREATE TABLE erebor_queue_config(id,version,enabled,phase,archive,lease,expires);`);
 db.exec('BEGIN');
 db.prepare('INSERT INTO build_projects VALUES(?,?,?)').run(s.project.id,s.project.current_version,s.project.plan_json);
 for(const p of s.packs)db.prepare('INSERT INTO project_architecture_packages VALUES(?,?,?,?,?,?,?,?,?)')
 .run(p.project_id,p.base_version,p.revision,p.package_id,p.sha256,p.report_json,p.zip?Buffer.from(p.zip,'base64'):null,p.saved_at,p.user_id);
 for(const t of Object.keys(s.tables))for(const row of s.tables[t]){
  const keys=Object.keys(row),known=db.prepare('PRAGMA table_info('+t+')').all().map(r=>r.name),ks=keys.filter(k=>known.includes(k));
  db.prepare('INSERT INTO '+t+'('+ks.join(',')+') VALUES('+ks.map(()=>'?').join(',')+')').run(...ks.map(k=>row[k]?.base64?Buffer.from(row[k].base64,'base64'):row[k]));
 }
 db.exec('COMMIT');
 return {db,s,path,dir,close(){db.close();rmSync(dir,{recursive:true,force:true});}};
}
