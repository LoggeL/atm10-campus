import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {createSession,resolveActor} from '../src/auth.js';
import {registerWaterQueue} from '../src/watercity-queue.js';
import {fixture,input,root} from './watercity-r010-fixture.js';
import {reviewR010,stageR010,sha} from '../src/watercity-r010-ledger.js';
async function http(f,check){
 f.db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,username,role,disabled_at);INSERT INTO users VALUES(1,'fixture','admin',NULL);CREATE TABLE sessions(token_hash,user_id,created_at,expires_at)");
 const session=createSession(f.db,1),app=Fastify();await app.register(cookie);
 app.addHook('onRequest',async req=>{req.actor=resolveActor(f.db,req);});
 registerWaterQueue(app,{db:f.db,config:{worldSources:{live:'.'}}},check);
 const post=(slot,body,auth=true)=>app.inject({method:'POST',url:'/api/projects/erebor/wasserstadt/betrieb/'+slot+'/plan',headers:auth?{cookie:'campus_session='+session.token,'x-campus-csrf':'1'}:{},payload:{baseVersion:12,computer:{P01:92,P02:94,P03:93}[slot.slice(0,3)],...body}});
 return {app,post};
}
const local=(n,f)=>test(n,{skip:!input},f);
local('authenticated registered handler preserves all nine retained assignments after exclusion',async()=>{
 const f=fixture();let h;try{
  const proof=reviewR010(f.db,root);stageR010(f.db,root,{expectedRevision:0,expectedProofSHA256:sha(proof)});
  const before=sha(f.db.prepare('SELECT * FROM erebor_selections ORDER BY id').all());
  h=await http(f,async()=>{throw Error('retained read must never access world');});
  assert.equal((await h.post('P01A',{dryRun:true},false)).statusCode,401);
  for(const row of proof.retained){const r=await h.post(row.dispatch.slot,{dryRun:true});assert.equal(r.statusCode,200,r.body);assert.equal(r.json().id,row.selection.id);}
  assert.equal(sha(f.db.prepare('SELECT * FROM erebor_selections ORDER BY id').all()),before);
 }finally{if(h)await h.app.close();f.close();}
});
local('post-await same-version plan drift cannot commit an ordinary cached Watercity candidate',async()=>{
 const f=fixture();let h;try{
  const proof=reviewR010(f.db,root);stageR010(f.db,root,{expectedRevision:0,expectedProofSHA256:sha(proof)});
  f.db.exec('DELETE FROM watercity_dispatch WHERE id=30;DELETE FROM erebor_selections WHERE id=30');
  let mutate=false;
  h=await http(f,async()=>{if(mutate)f.db.prepare("UPDATE build_projects SET plan_json=plan_json||' ' WHERE id='erebor'").run();return true;});
  const pre=await h.post('P01A',{dryRun:true});assert.equal(pre.statusCode,200,pre.body);
  const before=sha(f.db.prepare('SELECT * FROM erebor_selections ORDER BY id').all());
  mutate=true;const result=await h.post('P01A',{dryRun:false,expect:pre.json().job.desired.blueprint});
  assert.equal(result.statusCode,409,result.body);assert.match(result.body,/plan|protection|drift/);
  assert.equal(sha(f.db.prepare('SELECT * FROM erebor_selections ORDER BY id').all()),before);
 }finally{if(h)await h.app.close();f.close();}
});
