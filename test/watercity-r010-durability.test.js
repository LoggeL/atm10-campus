import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fixture,input,root} from './watercity-r010-fixture.js';
import {productionStore} from '../src/erebor-production.js';
import {reviewR010,stageR010,readR010,hasR010,sha,assertR010Context} from '../src/watercity-r010-ledger.js';
const local=(n,f)=>test(n,{skip:!input},f);
local('executable review/apply/verify uses the real copied DB and insert-only CAS',()=>{
 const f=fixture();try{
  const cli=(...args)=>spawnSync(process.execPath,['src/watercity-r010-admin.mjs','--db',f.path,'--inputs',root,...args],{encoding:'utf8',timeout:30000});
  let r=cli('--review');assert.equal(r.status,0,r.stderr);const proof=JSON.parse(r.stdout);
  r=cli('--apply','--expected-revision','0','--expected-proof-sha256',proof.proofSHA256);assert.equal(r.status,0,r.stderr);
  r=cli('--verify');assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout).proofSHA256,proof.proofSHA256);
  assert.equal(JSON.parse(r.stdout).permission,false);assert.equal(JSON.parse(r.stdout).nativeReady,false);
 }finally{f.close();}
});
local('independent SQLite processes race to exactly one durable initial exclusion',async()=>{
 const f=fixture();try{
  const proof=reviewR010(f.db,root);
  const code=`import {DatabaseSync} from 'node:sqlite';import {stageR010} from './src/watercity-r010-ledger.js';let db=new DatabaseSync(process.env.COPY);db.exec('PRAGMA busy_timeout=15000');try{let r=stageR010(db,process.env.WATERCITY_R010_ROOT,{expectedRevision:0,expectedProofSHA256:process.env.PROOF});console.log(r.proofSHA256)}finally{db.close()}`;
  const exec=promisify(execFile),env={...process.env,COPY:f.path,PROOF:sha(proof)};
  const result=await Promise.allSettled([exec(process.execPath,['--input-type=module','-e',code],{env}),exec(process.execPath,['--input-type=module','-e',code],{env})]);
  assert.equal(result.filter(r=>r.status==='fulfilled').length,1);assert.equal(readR010(f.db).proofSHA256,sha(proof));
 }finally{f.close();}
});
local('partial trigger installation rolls back without changing originals',()=>{
 const f=fixture();try{
  const proof=reviewR010(f.db,root),before=sha(f.db.prepare('SELECT * FROM erebor_selections ORDER BY id').all());
  const db={prepare:sql=>f.db.prepare(sql),exec(sql){if(sql.includes('CREATE TRIGGER watercity_r010_v2_erebor_helpers_insert'))throw Error('injected disk/DDL failure');return f.db.exec(sql);}};
  assert.throws(()=>stageR010(db,root,{expectedRevision:0,expectedProofSHA256:sha(proof)}),/injected/);
  assert.equal(hasR010(f.db),false);assert.equal(sha(f.db.prepare('SELECT * FROM erebor_selections ORDER BY id').all()),before);
 }finally{f.close();}
});
local('new foreign-group source in the lane invalidates cached routes while unrelated groups remain usable',()=>{
 const f=fixture();try{
  const proof=reviewR010(f.db,root);stageR010(f.db,root,{expectedRevision:0,expectedProofSHA256:sha(proof)});
  const production=productionStore(f.db);production.catalog(f.s.project,'AP1040_M9200');
  const report={files:[{id:'renamed',fileName:'renamed.nbt',group:'E24',kind:'build',origin:[1104,63,-9138],size:[32,32,32],cannon:'AP1040_M9200',sha256:'f'.repeat(64)}]};
  f.db.prepare("INSERT INTO project_architecture_packages(project_id,base_version,revision,package_id,sha256,report_json,zip) VALUES('erebor',12,5,'E24_999','new',?,NULL)").run(JSON.stringify(report));
  assert.throws(()=>production.catalog(f.s.project,'AP1040_M9200'),/source coverage drift/);
  assert.throws(()=>assertR010Context(f.db,{group:'other',part:'E25_008'}),/source coverage drift/);
  assert.doesNotThrow(()=>assertR010Context(f.db,{group:'E01',part:'E01_901',origin:[-100,100,100],size:[32,32,32]}));
 }finally{f.close();}
});
local('changed same-version retained bytes lose the initial compare-and-set',()=>{
 const f=fixture();try{
  const proof=reviewR010(f.db,root);f.db.exec("UPDATE erebor_selections SET job=job||' ' WHERE id=30");
  assert.throws(()=>stageR010(f.db,root,{expectedRevision:0,expectedProofSHA256:sha(proof)}),/CAS changed/);assert.equal(hasR010(f.db),false);
 }finally{f.close();}
});
