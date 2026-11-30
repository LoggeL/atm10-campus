import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fixture,input,root,stageV1} from './watercity-r010-fixture.js';
import * as ledger from '../src/watercity-r010-ledger.js';
const local=(n,f)=>test(n,{skip:!input},f);
const originals=f=>ledger.sha(Object.keys(f.s.tables).map(t=>[t,f.db.prepare('SELECT * FROM '+t).all()]));
const legacy=f=>ledger.sha({schema:f.db.prepare("SELECT * FROM sqlite_master WHERE name GLOB 'watercity_r010_*' AND name NOT GLOB 'watercity_r010_v2_*' ORDER BY name").all(),row:f.db.prepare('SELECT * FROM watercity_r010_exclusion').all(),audit:f.db.prepare('SELECT * FROM watercity_r010_audit').all()});
local('actual four-file ledger is append-only superseded by the exact five, preserving old evidence and all assignments',async()=>{
 assert.equal(typeof ledger.supersedeR010,'function','missing tested upgrade path');
 const f=fixture();try{
  const old=await stageV1(f),oldBefore=legacy(f),before=originals(f);
  assert.throws(()=>ledger.readR010(f.db),/five-file supersession required/);
  const proof=ledger.reviewR010(f.db,root);
  assert.equal(proof.predecessor.proofSHA256,old.proofSHA256);
  assert.throws(()=>ledger.stageR010(f.db,root,{expectedRevision:0,expectedProofSHA256:ledger.sha(proof)}),/CAS|already/);
  const result=ledger.supersedeR010(f.db,root,{expectedRevision:1,expectedProofSHA256:ledger.sha(proof),expectedPreviousProofSHA256:old.proofSHA256});
  assert.equal(result.policyRevision,2);assert.equal(result.proof.exclusions.length,5);
  assert.equal(legacy(f),oldBefore);assert.equal(originals(f),before);
  assert.equal(result.permission,false);assert.equal(result.nativeReady,false);assert.equal(result.job,null);
  const reopened=new DatabaseSync(f.path);try{assert.equal(ledger.readR010(reopened).proofSHA256,result.proofSHA256);}finally{reopened.close();}
  assert.throws(()=>ledger.supersedeR010(f.db,root,{expectedRevision:1,expectedProofSHA256:ledger.sha(proof),expectedPreviousProofSHA256:old.proofSHA256}),/CAS|already/);
 }finally{f.close();}
});
local('shipped CLI explicitly supersedes a reviewed predecessor and verifies after process exit',async()=>{
 const f=fixture();try{
  const old=await stageV1(f),cli=(...args)=>spawnSync(process.execPath,['src/watercity-r010-admin.mjs','--db',f.path,'--inputs',root,...args],{encoding:'utf8',timeout:30000});
  let r=cli('--review');assert.equal(r.status,0,r.stderr);const review=JSON.parse(r.stdout);
  assert.equal(review.predecessor.proofSHA256,old.proofSHA256);
  r=cli('--supersede','--expected-revision','1','--expected-proof-sha256',review.proofSHA256,'--expected-previous-proof-sha256','0'.repeat(64));
  assert.notEqual(r.status,0);assert.match(r.stderr,/predecessor CAS/);
  r=cli('--supersede','--expected-revision','1','--expected-proof-sha256',review.proofSHA256,'--expected-previous-proof-sha256',old.proofSHA256);assert.equal(r.status,0,r.stderr);
  r=cli('--verify');assert.equal(r.status,0,r.stderr);const verified=JSON.parse(r.stdout);
  assert.equal(verified.policyRevision,2);assert.equal(verified.exclusions.length,5);assert.equal(verified.doorPaths.length,2);assert.equal(verified.permission,false);assert.equal(verified.nativeReady,false);
 }finally{f.close();}
});

local('independent SQLite processes can supersede a predecessor exactly once',async()=>{
 const f=fixture();try{
  const old=await stageV1(f),proof=ledger.reviewR010(f.db,root),before=originals(f);
  const code=`import {DatabaseSync} from 'node:sqlite';import {supersedeR010} from './src/watercity-r010-ledger.js';const db=new DatabaseSync(process.env.COPY);db.exec('PRAGMA busy_timeout=15000');try{console.log(supersedeR010(db,process.env.WATERCITY_R010_ROOT,{expectedRevision:1,expectedProofSHA256:process.env.PROOF,expectedPreviousProofSHA256:process.env.PREVIOUS}).proofSHA256)}finally{db.close()}`;
  const env={...process.env,COPY:f.path,PROOF:ledger.sha(proof),PREVIOUS:old.proofSHA256},exec=promisify(execFile);
  const results=await Promise.allSettled([exec(process.execPath,['--input-type=module','-e',code],{env}),exec(process.execPath,['--input-type=module','-e',code],{env})]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(ledger.readR010(f.db).proofSHA256,ledger.sha(proof));assert.equal(originals(f),before);
 }finally{f.close();}
});
local('mid-supersession DDL failure leaves only the unchanged four-file evidence and no usable stale authority',async()=>{
 const f=fixture();try{
  const old=await stageV1(f),proof=ledger.reviewR010(f.db,root),before=originals(f),oldBefore=legacy(f);
  const db={prepare:sql=>f.db.prepare(sql),exec(sql){if(sql.includes('CREATE TRIGGER watercity_r010_v2_erebor_helpers_insert'))throw Error('injected v2 disk failure');return f.db.exec(sql);}};
  assert.throws(()=>ledger.supersedeR010(db,root,{expectedRevision:1,expectedProofSHA256:ledger.sha(proof),expectedPreviousProofSHA256:old.proofSHA256}),/injected/);
  assert.equal(legacy(f),oldBefore);assert.equal(originals(f),before);
  assert.equal(f.db.prepare("SELECT count(*) n FROM sqlite_master WHERE name GLOB 'watercity_r010_v2_*'").get().n,0);
  assert.throws(()=>ledger.readR010(f.db),/five-file supersession required/);
 }finally{f.close();}
});
local('supersession refuses changed retained bytes and damaged predecessor triggers',async()=>{
 const f=fixture();try{
  const old=await stageV1(f),proof=ledger.reviewR010(f.db,root),opts={expectedRevision:1,expectedProofSHA256:ledger.sha(proof),expectedPreviousProofSHA256:old.proofSHA256};
  f.db.exec("UPDATE erebor_selections SET job=job||' ' WHERE id=30");
  assert.throws(()=>ledger.supersedeR010(f.db,root,opts),/CAS changed/);
  f.db.exec('DROP TRIGGER watercity_r010_erebor_helpers_insert');
  assert.throws(()=>ledger.reviewR010(f.db,root),/missing.*trigger/);
  assert.equal(f.db.prepare("SELECT count(*) n FROM sqlite_master WHERE name GLOB 'watercity_r010_v2_*'").get().n,0);
 }finally{f.close();}
});
local('both original archives are frozen and a lost completed-access dependency fails closed',()=>{
 const f=fixture();try{
  const proof=ledger.reviewR010(f.db,root);ledger.stageR010(f.db,root,{expectedRevision:0,expectedProofSHA256:ledger.sha(proof)});
  for(const part of ['E25_008','E25_009'])assert.throws(()=>f.db.prepare("UPDATE project_architecture_packages SET report_json=report_json||' ' WHERE package_id=?").run(part),/original archive immutable/);
  f.db.prepare('DELETE FROM erebor_finished_plans WHERE name=?').run('EREBOR_E25_BAU_AP1200_M9040_X1120_Y64_Z-9120_R5');
  assert.throws(()=>ledger.readR010(f.db),/completed access dependency changed/);
  assert.throws(()=>ledger.reviewR010(f.db,root),/exact five-original/);
 }finally{f.close();}
});
