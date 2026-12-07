import {supportsAlignment} from './feeder-version.js';
// All privileged requests originate here, never in the browser or CC computer.
import { createHmac, randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { requireActor, HttpError } from './auth.js';
import { logActivity, now } from './db.js';
import { cannonRange } from './cannon-range.js';
import { createCannonDiscovery } from './cannon-discovery.js';
import { createCannonProgress } from './cannon-progress.js';
import { createCannonReads } from './cannon-reads.js';
import {assertR010Allowed} from './watercity-r010-exclusion.js';

export function bridgeClient(config) {
  return async (action, obj) => {
    if(['apply','prepare','start','erebor-prepare','erebor-start'].includes(action))assertR010Allowed(obj);
    if (!config.cannonBridgeUrl || !config.cannonBridgeSecret || config.cannonBridgeSecret.length < 32) throw new HttpError(503,'Live-Bridge nicht konfiguriert; keine Materialfreigabe.');
    const path='/campus/'+action, body=JSON.stringify(obj), stamp=String(Math.floor(Date.now()/1000)), nonce=randomBytes(24).toString('base64url');
    const signature=createHmac('sha256',config.cannonBridgeSecret).update(path+'\n'+stamp+'\n'+nonce+'\n'+body).digest('hex');
    let res;
    const urnJob=['erebor-prepare','erebor-start'].includes(action)&&obj.desired?.blueprint?.includes('_URN_');
    const timeoutSeconds=urnJob?25:10;
    try { res=await fetch(config.cannonBridgeUrl+path,{method:'POST',headers:{'content-type':'application/json','X-Campus-Time':stamp,'X-Campus-Nonce':nonce,'X-Campus-Signature':signature},body,signal:AbortSignal.timeout(timeoutSeconds*1000),redirect:'error'}); }
    catch (e) {
      const code=e.cause?.code;
      if(e.name==='TimeoutError'||code==='UND_ERR_HEADERS_TIMEOUT')throw new HttpError(503,'Live-Bridge: keine Antwort innerhalb von '+timeoutSeconds+' Sekunden.');
      if(code==='ECONNREFUSED')throw new HttpError(503,'Live-Bridge: Verbindung am konfigurierten Port abgelehnt.');
      if(['ENOTFOUND','EAI_AGAIN','EHOSTUNREACH','ENETUNREACH','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT'].includes(code))throw new HttpError(503,'Live-Bridge: Host nicht erreichbar ('+code+').');
      throw new HttpError(503,'Live-Bridge: Verbindung unterbrochen; Material gesperrt.');
    }
    let data; try { data=await res.json(); } catch { throw new HttpError(503,'Ungültige Live-Probe; Material gesperrt.'); }
    if (!res.ok) throw new HttpError(res.status===401 ? 503 : 409,data.error || 'Live-Probe abgelehnt.');
    return data;
  };
}

const same=isDeepStrictEqual;
// Stopped (not paused) with no printer state: the only native state in which
// the controller may swap the schematic. The controller re-checks this itself.
export function cannonReset(o) {
  const p=o?.printer;
  return o?.state==='STOPPED'&&o.amountPlaced===0&&o.amountToPlace===0&&o.flyingBlocks===0&&!!p&&typeof p==='object'&&!('Anchor' in p)&&!('CurrentPos' in p)&&
    Array.isArray(p.DeferredBlocks)&&p.DeferredBlocks.length===0&&p.EntityProgress===-1&&p.PrintStage==='BLOCKS';
}
// A player's own schematic in the input is never replaced.
export function foreignInput(o,binding) {
  const c=o?.components||{};
  return !!o?.item&&!(o.item==='create:schematic'&&c['create:schematic_owner']===binding.owner&&/^campus_[0-9a-f-]{36}\.nbt$/.test(c['create:schematic_file']||''));
}
// Create clears slot 0 on finish/expiry, and players may take the schematic out.
// A fully stopped, reset cannon without input cannot print anything: the old
// receipt is void, but nothing about the build result is inferred from it.
export function emptyStopped(o) {
  return !!o&&Number.isFinite(o.at)&&Math.abs(Date.now()/1000-o.at)<=15&&o.inputEmpty===true&&!o.item&&cannonReset(o);
}
export function verifyAlignment(desired,o,receipt) {
  if(!receipt || !same(desired,receipt))return 'Gewählte Bauplanversion noch nicht sicher angewendet. Stoppen/zurücksetzen und Anwenden wiederholen.';
  if(!o || !Number.isFinite(o.at) || Math.abs(Date.now()/1000-o.at)>15)return 'Live-Probe fehlt oder ist veraltet.';
  if(o.fileHash!==desired.sha256)return 'Datei-/Revisionshash stimmt nicht mit der gewählten Campus-Version überein.';
  if(desired.options && !same(o.options,desired.options))return 'Kanonen-Einstellungen stimmen nicht mit dem vorbereiteten Plan überein.';
  const expected={'create:schematic_file':desired.file,'create:schematic_owner':desired.owner,'create:schematic_anchor':desired.anchor,'create:schematic_rotation':desired.rotation,'create:schematic_mirror':desired.mirror,'create:schematic_deployed':1};
  if(o.item!=='create:schematic' || Object.entries(expected).some(([k,v])=>!same(o.components?.[k],v)))return 'Schematic-Datei, Owner, Anker, Rotation oder Spiegelung abweichend.';
  if(!['STOPPED','RUNNING','PAUSED'].includes(o.state))return 'Unbekannter nativer Kanonenzustand.';
  if(!o.printer || typeof o.printer!=='object')return 'Printer-Zustand unbekannt.';
  if(o.state!=='STOPPED' && !same(o.printer.Anchor,desired.anchor))return 'Aktiver Printer-Cache hat einen anderen/unbekannten Anker.';
  if(o.printer.Anchor && !same(o.printer.Anchor,desired.anchor))return 'Printer-Cache stimmt nicht mit dem Sollanker überein.';
  return null;
}

export function registerAlignment(app, campus, schematics) {
  const db=campus.db;
  const progress=createCannonProgress(db,()=>app.updates?.publish('cannons'));
  db.exec(`CREATE TABLE IF NOT EXISTS cannon_alignment (name TEXT PRIMARY KEY COLLATE NOCASE, binding_json TEXT NOT NULL, applied_json TEXT, last_error TEXT, updated_at TEXT NOT NULL);`);
  const row=name=>db.prepare('SELECT * FROM cannons WHERE name = ?').get(name);
  const record=name=>db.prepare('SELECT * FROM cannon_alignment WHERE name = ?').get(name);
  const request=campus.config.cannonBridgeRequest || bridgeClient(campus.config);
  const readCannon=createCannonReads(request);
  let discovery;
  const check=name=>{const r=row(name);if(!r)throw new HttpError(404,'Station nicht gefunden.');return r;};
  const admin=req=>{
    const actor=requireActor(req,'admin');
    if(req.method!=='GET' && req.headers.origin && req.headers.origin!==campus.config.publicUrl)throw new HttpError(403,'Fremder Origin abgelehnt.');
    return actor;
  };
  const desiredFor=(r,rec)=>{
    if(!r.blueprint_id)return null;
    const bp=campus.getBlueprint(r.blueprint_id),v=campus.version(bp.id,r.version),binding=JSON.parse(rec.binding_json);
    if(bp.archived)throw new HttpError(409,'Bauplan archiviert.');
    const sc=schematics.view(r.name);
    if(sc.settings.enabled) {
      const job=sc.job;
      if(!job || ['empty','outofrange'].includes(job.state))return null;
      return {file:job.fileName,sha256:job.sha256,owner:binding.owner,anchor:job.origin,rotation:'none',mirror:'none',blueprint:job.blueprint,version:job.version,assignment:r.assignment,
        options:{replace_mode:sc.settings.replaceMode,skip_missing:sc.settings.skipMissing,replace_block_entities:!sc.settings.protectBlockEntities}};
    }
    return {file:bp.fileName,sha256:v.sha256,owner:binding.owner,anchor:v.origin,rotation:'none',mirror:'none',blueprint:bp.id,version:v.version,assignment:r.assignment};
  };
  const disabled={state:'disabled',enabled:false,binding:null,desired:null,observed:null,message:'Ausrichtung deaktiviert: keine bestätigte Blockbindung. Bestehender Materialfluss unverändert.'};
  const observedStates=new Map();
  // Read-only browser observation cache (0 RCON on routine GET /api/cannons).
  // Safety-critical gates (feeder /plan, prepare, start, apply, bind) ALWAYS read live.
  const observedCache=new Map();
  const freshReadAt=new Map();
  const cannonViewCacheMs=campus.config.cannonViewCacheMs ?? (campus.config.cannonBridgeRequest ? 0 : Number(process.env.CANNON_VIEW_CACHE_MS ?? 60_000));
  const freshRateLimitMs=campus.config.cannonFreshRateLimitMs ?? 10_000;
  const cacheObserved=(name,binding,observed)=>{
    if(binding&&observed)observedCache.set(name.toLowerCase(),{binding,observed,at:Date.now()});
  };
  const notifyView=(name,result)=>{
    const o=result.observed;
    const signature=JSON.stringify([result.state,result.message,result.discovery?.state,result.discovery?.message,result.discovery?.computerId,o?.state,o?.status,o?.amountPlaced,o?.amountToPlace,o?.flyingBlocks,o?.fileHash,o?.options,o?.components,result.nativeProgress?.state]);
    if(observedStates.get(name)!==signature){observedStates.set(name,signature);app.updates?.publish('cannons',name);}
    return result;
  };
  const view=async(name,{notify=false,cached=false,fresh=false,rateLimit=false}={})=>{
    // Browser reads must never trigger an SSE -> GET -> SSE feedback loop while
    // native counters advance. Only scheduled observations and actions publish.
    const found=discovery?.view(name);
    const finish=result=>{
      const latest=discovery?.view(name);
      const enriched={...result,...(latest?{discovery:latest}:{}),...(latest&&latest.state!=='bound'?{enabled:true,state:'pending',observed:null,message:latest.message}:{})};
      return notify?notifyView(name,enriched):enriched;
    };
    const rec=record(name);
    if(found && found.state!=='bound')return finish({enabled:true,state:'pending',binding:rec?JSON.parse(rec.binding_json):null,desired:null,observed:null,message:found.message});
    if(!rec)return finish({...disabled});
    let desired=null;const binding=JSON.parse(rec.binding_json);
    const key=name.toLowerCase();
    const rateLimited=fresh&&rateLimit&&observedCache.has(key)&&(Date.now()-(freshReadAt.get(key)||0))<freshRateLimitMs;
    if((!fresh&&cached)||rateLimited){
      try{
        const r=check(name);desired=desiredFor(r,rec);
        const rangeJob=schematics.view(name).job;
        const entry=observedCache.get(key);
        const nativeProgress=desired?progress.forVersion(desired.blueprint,desired.version):null;
        if(nativeProgress?.state==='completed'&&entry&&same(binding,entry.binding)){
          return finish({enabled:true,state:'aligned',completed:true,cached:true,observedAgeMs:Math.max(0,Date.now()-entry.at),binding,desired,observed:entry.observed,nativeProgress,message:'Kanonen-Auftrag abgeschlossen. Der Bauplan ist aus der Auswahl entfernt.'});
        }
        if(!entry||!same(binding,entry.binding)){
          return finish({enabled:true,state:'pending',cached:true,observedAgeMs:null,binding,desired,observed:null,nativeProgress,message:rec.last_error||'Wartet auf nächste Stationsmeldung oder manuelle Prüfung.'});
        }
        const observedForCheck=Number.isFinite(entry.observed?.at)?{...entry.observed,at:Date.now()/1000}:entry.observed;
        const mismatch=desired?verifyAlignment(desired,observedForCheck,JSON.parse(rec.applied_json||'null')):'Kein Bauplan gewählt.';
        const enabled=schematics.settingsFor(name).enabled;
        const message=rangeJob?.state==='outofrange'&&enabled ? rangeJob.message
          : !mismatch ? null
          : enabled&&rangeJob&&rangeJob.state!=='ready' ? rangeJob.message||mismatch
          : !rec.applied_json&&rec.last_error ? rec.last_error : mismatch;
        return finish({enabled:true,state:message?'pending':'aligned',cached:true,observedAgeMs:Math.max(0,Date.now()-entry.at),binding,desired,observed:entry.observed,nativeProgress,message:nativeProgress?.state==='finishing'?'Die letzten Blöcke sind noch unterwegs.':message||'Zwischengespeichert: exakte Revision, Owner und Ausrichtung stimmen.'});
      }catch(e){
        const nativeProgress=desired?progress.forVersion(desired.blueprint,desired.version):null;
        return finish({enabled:true,state:e.statusCode===409?'mismatch':'offline',cached:true,observedAgeMs:null,binding,desired,observed:null,nativeProgress,message:e.message});
      }
    }
    try{
      const proof=discovery?.proof(name);
      const r=check(name);desired=desiredFor(r,rec);
      const inspectedJob=schematics.view(name).job?.id;
      const result=await readCannon(r.name,[r.assignment,inspectedJob,rec.binding_json,rec.applied_json,desired]);
      if(fresh)freshReadAt.set(key,Date.now());
      discovery?.assertCurrent(name,proof);
      if(!same(binding,result.binding))throw new HttpError(409,'Host-Registry weicht von bestätigter Campus-Bindung ab.');
      if(row(name)?.assignment!==r.assignment || record(name)?.binding_json!==rec.binding_json)throw new HttpError(409,'Auftrag während Live-Probe geändert.');
      if(schematics.view(name).job?.id!==inspectedJob||record(name)?.applied_json!==rec.applied_json||!same(desiredFor(check(name),record(name)),desired))throw new HttpError(409,'Bauplan während Live-Probe geändert.');
      cacheObserved(r.name,result.binding,result.observed);
      const rangeJob=schematics.view(name).job;
      const mismatch=desired?verifyAlignment(desired,result.observed,JSON.parse(rec.applied_json||'null')):'Kein Bauplan gewählt.';
      const nativeProgress=progress.observe({name:r.name,job:rangeJob,desired,receipt:JSON.parse(rec.applied_json||'null'),binding,observed:result.observed,aligned:!mismatch});
      if(nativeProgress?.state==='completed')return finish({enabled:true,state:'aligned',completed:true,binding,desired,observed:result.observed,nativeProgress,message:'Kanonen-Auftrag abgeschlossen. Der Bauplan ist aus der Auswahl entfernt.'});
      const enabled=schematics.settingsFor(name).enabled;
      if(enabled&&rangeJob?.state==='ready'&&rec.applied_json&&emptyStopped(result.observed)&&!applying.has(name.toLowerCase())) {
        // The next world snapshot decides whether a new rest plan is needed.
        schematics.consumed(name,rangeJob.id,result.observed);
        db.prepare('UPDATE cannon_alignment SET applied_json=NULL,last_error=NULL,updated_at=? WHERE name=? AND applied_json=?').run(now(),name,rec.applied_json);
        logActivity(db,null,'schematic.consumed',name,{job:rangeJob.id,version:rangeJob.version,status:result.observed.status});
        return finish({enabled:true,state:'pending',consumed:true,binding,desired,observed:result.observed,nativeProgress,message:schematics.view(name).job?.message});
      }
      // Report the cause found by this live read. A stored refusal from an
      // earlier attempt (e.g. one bridge timeout) must not mask it later.
      const message=rangeJob?.state==='outofrange'&&enabled ? rangeJob.message
        : !mismatch ? null
        : enabled&&rangeJob&&rangeJob.state!=='ready' ? rangeJob.message||mismatch
        : !rec.applied_json&&rec.last_error ? rec.last_error : mismatch;
      return finish({enabled:true,state:message?'pending':'aligned',binding,desired,observed:result.observed,nativeProgress,message:nativeProgress?.state==='finishing'?'Die letzten Blöcke sind noch unterwegs.':message||'Live geprüft: exakte Revision, Owner und Ausrichtung stimmen.'});
    }catch(e){
      const nativeProgress=progress.observe({name,job:schematics.view(name).job,desired,receipt:JSON.parse(rec.applied_json||'null'),binding,observed:null,aligned:false});
      return finish({enabled:true,state:e.statusCode===409?'mismatch':'offline',binding,desired,observed:null,nativeProgress,message:e.message});
    }
  };
  const applying=new Set();
  campus.assertBlueprintWritable=id=>{
    for(const r of db.prepare('SELECT name FROM cannons WHERE blueprint_id=?').all(id)){
      if(applying.has(r.name.toLowerCase()))throw new HttpError(409,'Kanone wird gerade vorbereitet oder gestartet. Bauplan danach erneut ändern.');
    }
  };
  const bindingFor=name=>{const rec=record(name);return rec?JSON.parse(rec.binding_json):null;};
  // Callers hold the station lock.
  const prepareLocked=async(name,actor,{force=false}={})=>{
    name=check(name).name.toLowerCase();
    let job;
    try {
      const proof=await discovery?.ensure(name,{locked:true,actor});
      const rec=record(name),r=check(name);
      if(!rec)throw new HttpError(409,'Zuerst den Kanonen-Block bestätigen.');
      const sc=schematics.sync(r,campus.latestSnapshot('live'),bindingFor(name),force);job=sc.job;
      if(!sc.settings.enabled || !job || ['empty','ready','outofrange','consumed'].includes(job.state))return view(name,{notify:true});
      const desired=desiredFor(r,rec),{assignment,options,...target}=desired;
      db.prepare('UPDATE cannon_alignment SET applied_json=NULL,last_error=NULL WHERE name=?').run(name);
      const result=await request('prepare',{station:r.name,desired:target,options,size:job.size,nbtBase64:schematics.bytes(job).toString('base64')});
      discovery?.assertCurrent(name,proof);
      if(!same(JSON.parse(rec.binding_json),result.binding) || row(name)?.assignment!==assignment || record(name)?.binding_json!==rec.binding_json)throw new HttpError(409,'Auftrag/Bindung während Vorbereitung geändert.');
      const error=verifyAlignment(desired,result.observed,desired);if(error)throw new HttpError(409,error);
      schematics.ready(name,job.id);
      const receipt=desiredFor(check(name),record(name));
      db.prepare('UPDATE cannon_alignment SET applied_json=?,last_error=NULL,updated_at=? WHERE name=?').run(JSON.stringify(receipt),now(),name);
      progress.observe({name,job:schematics.view(name).job,desired:receipt,receipt,binding:result.binding,observed:result.observed,aligned:true});
      logActivity(db,actor,'schematic.ready',name,{job:job.id,version:job.version,origin:job.origin});
      return view(name,{notify:true});
    }catch(e){const previous=record(name)?.last_error;if(job)schematics.waiting(name,job.id,e.message);db.prepare('UPDATE cannon_alignment SET last_error=? WHERE name=?').run(e.message,name);if(previous!==e.message)app.updates?.publish('cannons',name);throw e;}
  };
  const prepare=async(name,actor,options)=>{
    const key=check(name).name.toLowerCase();
    if(applying.has(key))throw new HttpError(409,'Schematic-Vorbereitung läuft bereits.');
    applying.add(key);
    try{return await prepareLocked(key,actor,options);}
    finally{applying.delete(key);}
  };
  const apply=async(name,actor)=>{
    if(schematics.settingsFor(name).enabled)return prepare(name,actor);
    name=check(name).name.toLowerCase();
    if(applying.has(name))throw new HttpError(409,'Ausrichtungsauftrag läuft bereits.');
    applying.add(name);
    try{
      const proof=await discovery?.ensure(name,{locked:true,actor});
      const rec=record(name),r=check(name);if(!rec)throw new HttpError(409,'Admin muss zuerst den Block binden.');
      const desired=desiredFor(r,rec);if(!desired)throw new HttpError(409,'Zuerst Bauplan auswählen.');
      const range=cannonRange(JSON.parse(rec.binding_json),desired.anchor);
      if(range.state!=='inrange')throw new HttpError(409,range.message);
      // Revoke prior receipt before issuing any write. Failures remain fail-closed.
      db.prepare('UPDATE cannon_alignment SET applied_json=NULL,last_error=NULL WHERE name=?').run(name);
      const {assignment,...target}=desired;
      const result=await request('apply',{station:r.name,desired:target});
      discovery?.assertCurrent(name,proof);
      if(!same(JSON.parse(rec.binding_json),result.binding) || row(name)?.assignment!==assignment || record(name)?.binding_json!==rec.binding_json)throw new HttpError(409,'Auftrag/Bindung während Apply geändert; keine Materialfreigabe.');
      const error=verifyAlignment(desired,result.observed,desired);if(error)throw new HttpError(409,error);
      db.prepare('UPDATE cannon_alignment SET applied_json=?,last_error=NULL,updated_at=? WHERE name=?').run(JSON.stringify(desired),now(),name);
      logActivity(db,actor,'cannon.alignment.apply',name,{desired});
      return view(name,{notify:true});
    }catch(e){const previous=record(name)?.last_error;db.prepare('UPDATE cannon_alignment SET last_error=? WHERE name=?').run(e.message,name);logActivity(db,actor,'cannon.alignment.blocked',name,{message:e.message});if(previous!==e.message)app.updates?.publish('cannons',name);throw e;}
    finally{applying.delete(name);}
  };
  const gate=async(name,plan)=>{
    const alignment=await view(name,{notify:true});
    if(plan.state==='outofrange'){alignment.state='outofrange';alignment.message=plan.message;}
    if(alignment.enabled && (row(name)?.assignment!==plan.assignment || applying.has(name.toLowerCase()))) {alignment.state='pending';alignment.message='Auftrag geändert oder Apply läuft; Plan erneut abrufen.';}
    if(alignment.enabled){alignment.leaseSeconds=10;plan={...plan,intervals:{...plan.intervals,plan:5}};}
    if(alignment.state==='aligned'&&alignment.completed)return {...plan,alignment,nativeProgress:alignment.nativeProgress,state:'done',message:alignment.message,done:true,items:[],totals:{...plan.totals,needed:0,kinds:0},options:{...plan.options,gunpowder:0,autoCraft:false}};
    // World says built and the cannon provably holds nothing: the feeder may
    // finish (leftovers back to ME). Without items this releases no material.
    if(plan.done&&['empty','consumed'].includes(plan.schematic?.job?.state)&&emptyStopped(alignment.observed)&&row(name)?.assignment===plan.assignment&&!applying.has(name.toLowerCase()))
      return {...plan,alignment:{...alignment,state:'aligned'},schematic:{...plan.schematic,job:null},state:'done',message:'Laut Weltabgleich ist für diesen Auftrag nichts mehr zu bauen.',items:[],totals:{...plan.totals,needed:0,kinds:0},options:{...plan.options,gunpowder:0,autoCraft:false}};
    if(plan.state!=='outofrange' && (!alignment.enabled || alignment.state==='aligned'))return {...plan,alignment};
    return {...plan,state:plan.state==='outofrange'?'outofrange':'alignment',message:alignment.message,items:[],done:false,alignment,options:{...plan.options,paused:true,gunpowder:0,autoCraft:false}};
  };
  app.get('/api/cannons/:name/alignment',async req=>{requireActor(req,'read');check(req.params.name);return view(req.params.name,{cached:req.query.cached==='1',fresh:req.query.cached!=='1'});});
  app.post('/api/cannons/:name/alignment/probe',async req=>{
    const a=admin(req);check(req.params.name);
    const result=await request('probe',{binding:req.body?.binding});
    logActivity(db,a,'cannon.alignment.probe',req.params.name,{binding:result.binding});return result;
  });
  app.post('/api/cannons/:name/alignment/bind',async req=>{
    const a=admin(req);const r=check(req.params.name);
    if(req.body?.confirm!==true)throw new HttpError(400,'Block und Aktivierung ausdrücklich bestätigen.');
    const status=JSON.parse(r.status_json||'null');
    if(!supportsAlignment(status?.script) || !Number.isFinite(Date.parse(status.at)) || Date.now()-Date.parse(status.at)>180000)throw new HttpError(409,'Vor Aktivierung Feeder aktualisieren und frische Statusmeldung abwarten. Legacy-Feeder können alte Materialpläne weiterverwenden.');
    return withStationsLocked([r.name],async()=>{
      const result=await request('bind',{station:r.name,binding:req.body.binding,nonce:req.body.nonce});
      db.prepare('INSERT INTO cannon_alignment(name,binding_json,updated_at) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET binding_json=excluded.binding_json,applied_json=NULL,last_error=NULL,updated_at=excluded.updated_at').run(r.name,JSON.stringify(result.binding),now());
      discovery.manual(r.name);
      logActivity(db,a,'cannon.alignment.bind',r.name,{binding:result.binding});return view(r.name,{notify:true});
    });
  });
  app.post('/api/cannons/:name/alignment/apply',async req=>{const a=admin(req);check(req.params.name);return apply(req.params.name,a);});
  app.post('/api/cannons/:name/schematic/prepare',async req=>{
    const actor=admin(req),r=check(req.params.name);
    if(applying.has(r.name.toLowerCase()))throw new HttpError(409,'Vorbereitung läuft bereits.');
    if(!schematics.settingsFor(r.name).enabled || !r.blueprint_id)throw new HttpError(400,'Automatische Vorbereitung aktivieren und einen Bauplan wählen.');
    if(!campus.latestSnapshot('live'))throw new HttpError(503,'Noch kein Live-Snapshot.');
    try{await prepare(r.name,actor,{force:true});}catch{/* Exact refusal is stored in the job and alignment view. */}
    return schematics.view(r.name);
  });
  const assertStartable=r=>{
    if(!r.last_seen_at||!Number.isFinite(Date.parse(r.last_seen_at))||Date.now()-Date.parse(r.last_seen_at)>=180000)throw new HttpError(409,'Kanonen-Computer ist offline. Start abgelehnt.');
    if(JSON.parse(r.options_json||'{}').paused)throw new HttpError(409,'Materialzufuhr ist pausiert. Vor dem Start wieder aktivieren.');
  };
  // Callers hold the station lock and pass the exact job they mean to start.
  const startLocked=async(name,input,actor)=>{
    try{
      const proof=await discovery?.ensure(name,{locked:true,actor});
      const r=check(name),rec=record(name);
      if(!rec)throw new HttpError(409,'Zuerst den Kanonen-Block bestätigen.');
      if(r.assignment!==input.assignment||r.version!==input.version)throw new HttpError(409,'Auftrag oder Version geändert. Bitte neu laden.');
      assertStartable(r);
      const sc=schematics.sync(r,campus.latestSnapshot('live'),JSON.parse(rec.binding_json));
      if(!sc.settings.enabled||sc.job?.state!=='ready'||sc.job.version!==input.version)throw new HttpError(409,'Zuerst das Schematic automatisch vorbereiten lassen.');
      const completed=progress.forVersion(sc.job.blueprint,sc.job.version);
      if(completed?.job===sc.job.id&&completed.state==='completed')throw new HttpError(409,'Dieser Auftrag ist abgeschlossen. Für einen erneuten Bau zuerst einen neuen Rest-Plan vorbereiten.');
      const desired=desiredFor(r,rec),range=cannonRange(JSON.parse(rec.binding_json),desired.anchor);
      if(range.state!=='inrange')throw new HttpError(409,range.message);
      if(!same(desired,JSON.parse(rec.applied_json||'null')))throw new HttpError(409,'Vorbereitete Revision ist noch nicht bestätigt.');
      const inspected=await request('inspect',{station:name});
      discovery?.assertCurrent(name,proof);
      if(!same(JSON.parse(rec.binding_json),inspected.binding))throw new HttpError(409,'Host-Registry weicht von bestätigter Bindung ab.');
      const error=verifyAlignment(desired,inspected.observed,desired);if(error)throw new HttpError(409,error);
      progress.observe({name,job:sc.job,desired,receipt:desired,binding:inspected.binding,observed:inspected.observed,aligned:true});
      const unchanged=()=>row(name)?.assignment===r.assignment&&record(name)?.binding_json===rec.binding_json&&schematics.view(name).job?.id===sc.job.id&&same(desiredFor(check(name),record(name)),desired);
      if(!unchanged())throw new HttpError(409,'Auftrag während Startprüfung geändert.');
      const {assignment,options,...target}=desired;
      const result=await request('start',{station:name,desired:target,options});
      discovery?.assertCurrent(name,proof);
      if(!unchanged()||!same(result.binding,JSON.parse(rec.binding_json)))throw new HttpError(409,'Auftrag während Start geändert. Nativen Zustand prüfen.');
      const mismatch=verifyAlignment(desired,result.observed,desired);
      if(mismatch||!result.started||!['RUNNING','PAUSED'].includes(result.observed?.state))throw new HttpError(409,mismatch||'Start nicht bestätigt. Nativen Zustand prüfen.');
      logActivity(db,actor,'cannon.start',name,{version:input.version,assignment:input.assignment,alreadyRunning:!!result.alreadyRunning,state:result.observed.state});
      cacheObserved(name,result.binding,result.observed);
      app.updates?.publish('cannons',name);
      return notifyView(name,{enabled:true,state:'aligned',binding:result.binding,desired,observed:result.observed,started:true,alreadyRunning:!!result.alreadyRunning,
        message:result.alreadyRunning?'Kanone läuft bereits mit diesem Bauplan.':result.observed.state==='PAUSED'?'Start übernommen. Kanone ist aktuell pausiert.':'Bau gestartet.'});
    }catch(e){
      logActivity(db,actor,'cannon.start.blocked',name,{message:e.message});app.updates?.publish('cannons',name);throw e;
    }
  };
  app.post('/api/cannons/:name/start',async req=>{
    const actor=admin(req),name=check(req.params.name).name,input=req.body||{};
    if(!Number.isSafeInteger(input.assignment)||!Number.isSafeInteger(input.version)||input.version<1||Object.keys(input).some(k=>!['assignment','version'].includes(k)))throw new HttpError(400,'Auftragsnummer und Bauplanversion erforderlich.');
    return withStationsLocked([name],()=>startLocked(name,input,actor));
  });
  let timer,preparing=null,closing=false;
  const prepareQueued=async()=>{
    if(closing||preparing)return preparing;
    preparing=(async()=>{
    for(const r of db.prepare('SELECT * FROM cannons WHERE blueprint_id IS NOT NULL').all()) {
      if(closing)break;
      if(!record(r.name) || !schematics.settingsFor(r.name).enabled || applying.has(r.name.toLowerCase()))continue;
      try{
        const sc=schematics.sync(r,campus.latestSnapshot('live'),bindingFor(r.name));
        // Ready jobs are observed by feeder requests and visible UI refreshes.
        // Preparation retries must not rediscover/probe them continuously.
        // Consumed jobs wait until sync() sees a newer world snapshot.
        if(!sc.job||['ready','empty','outofrange','consumed'].includes(sc.job.state))continue;
        await prepare(r.name,null);
      }catch{/* Fail closed; the next poll retries at a safe stop. */}
    }
    })();
    try{await preparing;}finally{preparing=null;}
  };
  app.addHook('onReady',async()=>{timer=setInterval(()=>void prepareQueued(),10000);timer.unref();});
  app.addHook('preClose',async()=>{closing=true;clearInterval(timer);});
  app.addHook('onClose',async()=>{if(preparing)await preparing;});
  const withStationsLocked=async(names,fn)=>{
    const keys=[...new Set(names.map(n=>check(n).name.toLowerCase()))];
    if(keys.some(n=>applying.has(n)))throw new HttpError(409,'Eine Kanone wird gerade vorbereitet. Bitte kurz warten.');
    keys.forEach(n=>applying.add(n));
    try{return await fn();}finally{keys.forEach(n=>applying.delete(n));}
  };
  const inspect=async name=>{
    const proof=await discovery?.ensure(name,{locked:true});
    const binding=bindingFor(name);
    if(!binding)throw new HttpError(409,'Zuerst den Kanonen-Block bestätigen.');
    const result=await request('inspect',{station:check(name).name});
    discovery?.assertCurrent(name,proof);
    if(!same(binding,result.binding) || !same(binding,bindingFor(name)))throw new HttpError(409,'Blockbindung wurde geändert. Bitte erneut prüfen.');
    if(!Number.isFinite(result.observed?.at) || Math.abs(Date.now()/1000-result.observed.at)>15)throw new HttpError(409,'Live-Prüfung fehlt oder ist veraltet.');
    return result.observed;
  };
  const revoke=name=>{observedCache.delete(name.toLowerCase());db.prepare('UPDATE cannon_alignment SET applied_json=NULL,last_error=NULL,updated_at=? WHERE name=?').run(now(),name);};
  discovery=createCannonDiscovery({app,campus,schematics,request,row,record,withStationsLocked,busy:name=>applying.has(name.toLowerCase()),
    afterBound:async(name,actor)=>{if(row(name)?.blueprint_id&&schematics.settingsFor(name).enabled)try{await prepare(name,actor);}catch{/* Stored pending state is visible; never start automatically. */}}});
  app.post('/api/cannons/:name/discover',async req=>{
    const actor=admin(req),name=check(req.params.name).name;
    if(applying.has(name.toLowerCase()))throw new HttpError(409,'Kanone wird gerade vorbereitet, gestartet oder geprüft.');
    try{await discovery.discover(name,actor,true);}catch{/* The persisted diagnosis is returned below. */}
    return view(name,{notify:true,fresh:true});
  });
  return {view,gate,apply,prepare,prepareLocked,startLocked,assertStartable,admin,inspect,revoke,withStationsLocked,progress,defaultCachedViews:cannonViewCacheMs>0,kickDiscovery:discovery.kick,binding:bindingFor,busy:name=>applying.has(name.toLowerCase()),enabled:name=>!!record(name),managed:discovery.managed,locationReady:name=>!!record(name)&&(!discovery.managed(name)||discovery.view(name)?.state==='bound')};
}
