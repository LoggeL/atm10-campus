#!/usr/bin/env node
// Explicit local/installed admin command, never a browser upload or native route.
import {DatabaseSync} from 'node:sqlite';
import {parseArgs} from 'node:util';
import {lstatSync,realpathSync} from 'node:fs';
import {resolve} from 'node:path';
import {reviewR010,stageR010,supersedeR010,readR010,sha} from './watercity-r010-ledger.js';
const {values:v}=parseArgs({options:{db:{type:'string'},inputs:{type:'string'},review:{type:'boolean'},apply:{type:'boolean'},supersede:{type:'boolean'},verify:{type:'boolean'},'expected-revision':{type:'string'},'expected-proof-sha256':{type:'string'},'expected-previous-proof-sha256':{type:'string'}},strict:true});
if(!v.db||[v.review,v.apply,v.supersede,v.verify].filter(Boolean).length!==1||(!v.verify&&!v.inputs))throw Error('Use --db EXISTING_FILE --inputs SEALED_ROOT with exactly one of --review, --apply, --supersede, --verify.');
const path=resolve(v.db),st=lstatSync(path);
if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||realpathSync(path)!==path)throw Error('DB must be an existing regular non-symlink, non-hardlinked file.');
if(v.apply&&(v['expected-revision']!=='0'||!/^[a-f0-9]{64}$/.test(v['expected-proof-sha256']??'')))throw Error('Apply requires --expected-revision 0 and the exact --expected-proof-sha256 from review.');
if(v.supersede&&(v['expected-revision']!=='1'||!['expected-proof-sha256','expected-previous-proof-sha256'].every(k=>/^[a-f0-9]{64}$/.test(v[k]??''))))throw Error('Supersede requires --expected-revision 1 and exact reviewed/current predecessor proof hashes.');
const db=new DatabaseSync(path,{readOnly:!v.apply&&!v.supersede});
try{
 let result;
 if(v.apply||v.supersede){db.exec('PRAGMA busy_timeout=15000');result=(v.supersede?supersedeR010:stageR010)(db,v.inputs,{expectedRevision:v.supersede?1:0,expectedProofSHA256:v['expected-proof-sha256'],expectedPreviousProofSHA256:v['expected-previous-proof-sha256']});}
 else {db.exec('BEGIN');try{result=v.verify?readR010(db):(()=>{const proof=reviewR010(db,v.inputs);return {proof,proofSHA256:sha(proof)};})();}finally{db.exec('ROLLBACK');}}
 const p=result.proof;
 console.log(JSON.stringify({id:p.id,policyRevision:p.policyRevision,predecessor:p.predecessor,proofSHA256:result.proofSHA256,manifestSHA256:p.manifestSHA256,catalogPackages:p.catalogPackages,catalogFiles:p.catalogFiles,decoded:p.decoded,
  remainingHouseTargets:p.remainingHouseTargets,remainingOverlap:p.remainingOverlap,exclusions:p.exclusions,houseCollisions:p.houseCollisions,doorPaths:p.doorPaths,accessFloors:p.accessFloors,accessHeadroom:p.accessHeadroom,completedAccessThreats:p.accessThreats.filter(t=>!t.excluded&&t.finished),accessBlockers:p.accessThreats.filter(t=>!t.excluded&&!t.finished),
  retainedSelectionIds:p.retained.map(r=>r.selection.id),permission:false,nativeReady:false,job:null},null,2));
}finally{db.close();}
