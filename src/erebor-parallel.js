import {groupSites,slotsFor} from './erebor-groups.js';
import {setImmediate as yieldToRequests} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual as same} from 'node:util';
import {cannonReset,emptyStopped} from './alignment.js';
import {isStationStone,needsSolidReplacement,observedEreborOptions,completedStoneOptions,verifyEreborAlignment as verifyAlignment} from './erebor-feeder.js';
import {publishedPlan,unstarted} from './erebor-selection.js';
import {ereborUploadName} from './erebor-file.js';
import {tx} from './db.js';
import {witnessedUrn} from './erebor-manual-urn.js';
import {readySurface,oldTreeInput,rejectedSplit,expectedSurfaceUpload} from './erebor-landscape-work.js';
import {isRavenhillRepair} from './erebor-ravenhill.js';
import {templeMainOnly} from './erebor-temple.js';

export const parallelLayout=JSON.parse(readFileSync(new URL('./erebor-fleet/parallel.json',import.meta.url)));
const ambiguousInspect='Minecraft hat keine eindeutige Antwort für diese Kanonenposition geliefert. Bitte erneut prüfen.';
for(const station of parallelLayout.sites){
  for(const group of groupSites.get(station.site)??[])Object.assign(station,group.slots);
}
export function parallelFleet(db,production,choices,request,recordedFinish,resumePaused,verifyStone,massif,interior){
  db.exec(`CREATE TABLE IF NOT EXISTS erebor_helpers(
    version INTEGER NOT NULL, site TEXT NOT NULL, slot TEXT NOT NULL, name TEXT,
    job TEXT, completed INTEGER NOT NULL DEFAULT 0, message TEXT, PRIMARY KEY(version,site,slot),
    UNIQUE(version,site,name))`);
  const lookup=db.prepare('SELECT * FROM erebor_helpers WHERE version=? AND site=? AND slot=?');
  db.exec('CREATE TABLE IF NOT EXISTS erebor_helper_mode(version INTEGER PRIMARY KEY,enabled INTEGER NOT NULL)');
  const isEnabled=version=>db.prepare('SELECT enabled FROM erebor_helper_mode WHERE version=?').get(version)?.enabled!==0;
  function switchAll(version,enabled){
    db.prepare('INSERT INTO erebor_helper_mode VALUES(?,?) ON CONFLICT(version) DO UPDATE SET enabled=excluded.enabled').run(version,Number(enabled));
  }
  const save=db.prepare('UPDATE erebor_helpers SET job=?,message=? WHERE version=? AND site=? AND slot=?');
  const reserved=(version,site)=>new Set(db.prepare('SELECT name FROM erebor_helpers WHERE version=? AND site=? AND name IS NOT NULL').all(version,site).map(r=>r.name));
  function list(version){
    return db.prepare('SELECT site,slot,name,completed,message FROM erebor_helpers WHERE version=? ORDER BY site,slot').all(version);
  }
  function jobs(version) {
    return db.prepare('SELECT site,slot,name,completed,message,job FROM erebor_helpers WHERE version=? ORDER BY site,slot').all(version)
      .map(row=>({...row,job:row.job?JSON.parse(row.job):null}));
  }
  function complete(v,site,slot,job,urns) {
    production.finish(v,site,job.desired.blueprint,new Date().toISOString());
    if(job.massif)massif.finish(v,job.massif,site,slot,urns);
    if(job.surface)interior.landscape.finish(v,site,slot,job);
    db.prepare("UPDATE erebor_helpers SET name=NULL,job=NULL,completed=completed+1,message='Abschnitt fertig' WHERE version=? AND site=? AND slot=?").run(v,site,slot);
  }
  async function service(p,pair,slot,signal,at,enabled,main,current,allowInterior=false,projectWork=false,recovery=null){
    const site=pair.site,key=site+slot,v=p.current_version;
    const row=lookup.get(v,site,slot);
    let job=row?.job&&JSON.parse(row.job);
    if(!signal?.state||(!job&&(!signal.ready||!enabled()||signal.upload||signal.state!=='STOPPED')))return;
    if(rejectedSplit(job)&&signal.ready&&signal.empty&&!signal.upload&&signal.state==='STOPPED'&&
       enabled()&&current()&&Date.now()-at<15000){
      const {observed}=await request('erebor-inspect',{site:key,version:v});
      if(current()&&enabled()&&emptyStopped(observed)&&Date.now()-at<15000&&lookup.get(v,site,slot)?.job===row.job){
        tx(db,()=>{
          interior.landscape.releasePrevious(v,site,slot,job);
          db.prepare('UPDATE erebor_helpers SET name=NULL,job=NULL,message=? WHERE version=? AND site=? AND slot=?')
            .run('Teilplan wird für den Außenhautdrucker neu geprüft',v,site,slot);
        });
      }
      return;
    }
    // The installed bridge rejected these specific new revisions before
    // insertion. Release only an untouched reservation on a proven empty slot.
    const temple=templeMainOnly(v,site,job?.source?.part,row?.name)&&job?.phase==='clear'&&
      job.desired?.blueprint===row.name&&signal.ready===true;
    if(v===12&&(isRavenhillRepair(job?.source?.part)||temple)&&job.interior&&
       row.message==='Zusatzkanonen bauen nur Cleanstone des eigenen Standortes.'&&
       !job.loaded&&!job.started&&!job.startPending&&!job.placed&&!job.seen&&!job.tainted&&
       signal.empty===true&&!signal.upload&&signal.state==='STOPPED'&&Date.now()-at<15000){
      const {observed}=await request('erebor-inspect',{site:key,version:v});
      if(current()&&enabled()&&emptyStopped(observed)&&Date.now()-at<15000){
        db.prepare("UPDATE erebor_helpers SET name=NULL,job=NULL,message=? WHERE version=? AND site=? AND slot=? AND job=? AND message=? AND name=?")
          .run(temple?'Tempelreste an K37A zurückgegeben':'Rabenberg an Hauptkanone zurückgegeben',v,site,slot,row.job,row.message,row.name);
      }
      return;
    }
    const successor=job?.surface&&interior?.landscape?.successor?.(v,site,slot,job);
    if(successor&&enabled()&&current()&&signal.ready&&signal.empty===true&&!signal.upload&&signal.state==='STOPPED'&&
       !signal.finish&&Date.now()-at<15000){
      const {observed}=await request('erebor-inspect',{site:key,version:v});
      if(!emptyStopped(observed)||!enabled()||!current())return;
      const replacement=interior.landscape.restore(v,successor).job;
      if(!same(replacement.desired.anchor,job.desired.anchor)||!same(replacement.size,job.size)||
         replacement.desired.options.replace_mode!==0||replacement.desired.blueprint!==job.desired.blueprint)return;
      tx(db,()=>{
        if(jobAt(v,site,slot)?.desired.file!==job.desired.file)throw Error('Auftrag hat gewechselt.');
        interior.landscape.releasePrevious(v,site,slot,job);
        save.run(JSON.stringify(replacement),'Setzlingsplan zum Einlegen bereit',v,site,slot);
      });
      job=replacement;
    }
    // Native resource waits clear themselves. A full RCON inspection of each
    // waiting helper competes with the very chest probes that let it resume.
    if(job?.loaded&&signal.state==='PAUSED'&&['missingItem','missingBlock','noGunpowder','targetNotLoaded'].includes(signal.status)&&
       signal.ready&&signal.aligned&&signal.upload===job.desired.file&&signal.owner===job.desired.owner&&
       same(signal.anchor,job.desired.anchor)&&same(signal.size,job.size)&&
       ((!needsSolidReplacement(job.desired)&&same(signal.options,[0,false,false]))||same(signal.options,[2,false,false]))){
      const message=successor?'Setzlingsplan vorgemerkt · alten Plan im Eingabefach entnehmen':signal.status;
      if(row.message!==message)save.run(JSON.stringify(job),message,v,site,slot);
      return;
    }
    const urn=job?.massif?.includes('_URN_');
    const missingReceipt=job?.loaded&&signal.empty&&signal.state==='STOPPED'&&signal.status==='finished'&&
      (urn||!signal.finish||signal.finish.file!==job.desired.file||job.tainted);
    if(missingReceipt && (!verifyStone||!job.source||!isStationStone(job,site)||!enabled()||!signal.ready||
       at-Math.max(job.seen*1000,job.lastWorldCheck||0)<(urn?10000:90000))){
      if(!job?.lastWorldCheck)save.run(JSON.stringify(job),'Wartet auf bestätigten Abschluss',v,site,slot);
      return;
    }
    if(job?.loaded && !job.tainted && signal.upload===job.desired.file && signal.state==='RUNNING'&&
       (!needsSolidReplacement(job.desired)||same(signal.options,[2,false,false]))){
      if(at<job.seen*1000)return;
      if(signal.status==='skipping' || signal.placed<(job.placed||0))job.tainted=true;
      job.started=true;job.seen=at/1000;job.placed=signal.placed;
      delete job.startPending;delete job.readyWitness;
      save.run(JSON.stringify(job),'Baut',v,site,slot);return;
    }
    if(!job && slot>'C'){
      const group=groupSites.get(site).find(g=>Object.hasOwn(g.slots,slot));
      const status=db.prepare('SELECT status_json FROM cannons WHERE name=?').get('erebor-'+group.name);
      const s=JSON.parse(status?.status_json||'null');
      if(!s?.chestSide||!Number.isInteger(s.computerId)||s.computerId!==signal.feederId||
         !(Math.abs(Date.now()-Date.parse(s.at))<90000)||s.state==='error')return;
    }
    if(!job){
      // Reserve before the first network await. SQLite persists the exact job across restarts.
      const taken=reserved(v,site);
      if(main.job)taken.add(main.job.desired.blueprint);
      if(main.job && main.job.phase!=='stone'&&!main.job.massif&&!main.job.interior&&!main.job.surface)return;
      for(const entry of choices.waiting(v))if(entry.site===site){
        if(!entry.name.startsWith('EREBOR_STEIN_'))return;
        taken.add(entry.name);
      }
      const {open,done}=production.ordered(p,site);
      // Published packages can be carried over from an identical previous mountain.
      // The generator names the same geometry with the current version suffix.
      const geometry=name=>name.replace(/_V\d+$/,'');
      const occupied=new Set([...taken,...done.keys()].map(geometry));
      const busyAnchors=massif?.occupied(v);
      const blocked=interior?.blockStone(p)??(()=>false);
      const entry=open.find(f=>!blocked(f)&&f.stage==='stone'&&!occupied.has(geometry(f.name))&&Array.isArray(f.origin)&&!busyAnchors?.has(f.origin.join(','))&&
        Math.hypot(...f.origin.map((n,i)=>n-pair[slot][i]))<256);
      const mass=massif?.reserve(v,site,slot,same(signal.options,[2,false,false]));
      const inside=!entry&&!mass&&allowInterior?await interior?.candidate(p,site,pair[slot],taken,projectWork,slot):null;
      if(!entry&&!mass&&!inside)return;
      if(inside&&(!enabled()||!current()))return;
      const result=mass??inside??publishedPlan(db,p,{...entry,version:v,site,file:entry.name+'.nbt'});
      job={...result.job,source:mass?{massif:result.job.massif}:(inside?.entry??entry)};
      tx(db,()=>{inside?.release();db.prepare(`INSERT INTO erebor_helpers(version,site,slot,name,job,message) VALUES(?,?,?,?,?,'Reserviert')
        ON CONFLICT(version,site,slot) DO UPDATE SET name=excluded.name,job=excluded.job,message=excluded.message`).run(v,site,slot,job.desired.blueprint,JSON.stringify(job));});
    }
    let expected=row?.job;
    const retained=()=>{
      const held=lookup.get(v,site,slot);
      return current()&&enabled()&&Date.now()-at<15000&&held?.name===job.desired.blueprint&&held.job===expected;
    };
    const set=message=>{expected=JSON.stringify(job);save.run(expected,message,v,site,slot);};
    const args={site:key,version:v};
    const {options,...desired}=job.desired;
    const operation={...args,desired,kind:job.surface?'surface':job.interior?job.phase:'stone',size:job.size};
    const matches=o=>!verifyAlignment(job.desired,o,job.desired)&&same(o.components?.['create:schematic_bounds'],job.size);
    try{
      if(recovery){
        if(row.job!==recovery||!retained())return;
        const valid=await interior?.validateReady?.(p,site,slot,job);
        if(!retained())return;
        if(valid!==true){
          if(job.startPending){delete job.readyWitness;set('Erster Start wartet auf Baufolge und Weltprüfung');}
          return;
        }
      }
      let filled=false,original;
      const published={...job.source,version:v,site,file:desired.blueprint+'.nbt'};
      const originalPlan=()=>job.massif?massif.restore(v,site,slot,job.massif):job.surface?interior.landscape.restore(v,job.source):publishedPlan(db,p,published);
      if(missingReceipt){
        job.lastWorldCheck=at;
        set('Prüft die Steinziele in der gespeicherten Welt');
        original=originalPlan();
        const expected={...original.job.desired,options:observedEreborOptions(original.job.desired,job.desired.options)};
        if(!same(expected,job.desired)||!same(original.job.size,job.size))throw Error('Auftrag stimmt nicht mit dem veröffentlichten Steinplan überein.');
        filled=await verifyStone(p,{bytes:original.bytes,anchor:desired.anchor,size:job.size,blocks:original.job.blocks,collectUrns:!!job.massif&&!urn});
      }
      let inspected;
      try{inspected=await request('erebor-inspect',args);}
      catch(e){
        // Only the read may be repeated. A prepare/start reply is never replayed.
        if(!recovery||e.message!==ambiguousInspect||!retained())throw e;
        inspected=await request('erebor-inspect',args);
      }
      let {observed}=inspected;
      if(!current())return;
      // A retained first-ready input is inspection/adoption only. Never load a
      // replacement or resume a printer that moved while this report was fresh.
      if(recovery&&(!retained()||!matches(observed)||observed.state!=='PAUSED'||observed.status!=='ready'||
         !unstarted(job,observed)||!Number.isSafeInteger(observed.outputCount)||observed.outputCount<0||
         observed.outputCount>0&&observed.outputItem!=='create:empty_schematic'||
         job.loaded&&job.baseline!==observed.outputCount)){
        if(job.startPending&&retained()){delete job.readyWitness;set('Erster Start wartet auf passenden Druckerursprung und Ausgang');}
        return;
      }
      // A lost first-start reply may outlive the server process. Never replay it
      // on a timeout. Require two independent, later native inspections of the
      // untouched origin, plus publication/world revalidation on each pass.
      let confirmedIdle=false;
      if(job.startPending&&observed.state==='PAUSED'&&observed.status==='ready'){
        if(!recovery||!job.loaded||job.started||job.tainted||job.placed!==0||
           !Number.isFinite(observed.at)||Math.abs(Date.now()-observed.at*1000)>15000)return;
        const witness=job.readyWitness,now=Date.now();
        if(!witness||now-witness.at>600000||witness.total!==observed.amountToPlace||
           witness.output!==observed.outputCount){
          job.readyWitness={at:now,report:at,native:observed.at,total:observed.amountToPlace,output:observed.outputCount};
          set('Startbestätigung offen · ungestarteten Drucker erneut prüfen');return;
        }
        if(now-witness.at<60000||at-witness.report<60000||observed.at-witness.native<60||
           now-(job.lastReadyRetry||0)<300000)return;
        confirmedIdle=true;
      }
      if(missingReceipt&&(!enabled()||!emptyStopped(observed)||observed.status!=='finished'||!same(observed.options,completedStoneOptions(job.desired,observed.options))))return;
      if(job.loaded && (filled||(!urn&&recordedFinish(observed,job,signal.finish,Date.now(),{signal,at})))){
        tx(db,()=>complete(v,site,slot,job,filled?.urns));
        return true;
      }
      if(missingReceipt){
        if(!enabled())return;
        if(urn){
          if(witnessedUrn(job,signal,at)&&at-signal.finish.at<360000){set('Urne gebaut · wartet auf gespeicherten Zielblock');return;}
          tx(db,()=>{massif.deferUrn(v,site,job.massif,slot);
            db.prepare('UPDATE erebor_helpers SET name=NULL,job=NULL,message=? WHERE version=? AND site=? AND slot=?').run('Stein im Weltstand noch offen · nächster Auftrag folgt',v,site,slot);});
          return;
        }
        // Keep the reservation and replay the original fill-only plan. A crash
        // after prepare is reconciled by the usual matching-input inspection.
        job={...original.job,source:job.source,lastWorldCheck:at};
        set('Offene Steinziele erneut eingeplant');
      }
      if(job.loaded && await resumePaused(site,slot,v,job,observed))return;
      if(job.tainted){set('Baufortschritt prüfen');return;}
      if(!matches(observed)){
        if(job.loaded || !observed.inputEmpty || !cannonReset(observed)){set('Wartet auf passenden Bauplan oder bestätigten Abschluss');return;}
        if(!enabled()||!signal.ready)return;
        const {bytes}=original??originalPlan();
        const result=await request('erebor-prepare',{...operation,nbtBase64:bytes.toString('base64')});
        if(!current())return;
        if(job.massif?.includes('_URN_')&&result.applied===false){
          if(result.urnWarming){set('Urnenziel reserviert · Zielchunk lädt');return;}
          if(result.urnDeferred){
            tx(db,()=>{massif.deferUrn(v,site,job.massif,slot);
              db.prepare('UPDATE erebor_helpers SET name=NULL,job=NULL,message=? WHERE version=? AND site=? AND slot=?').run('Urnenziel zurückgestellt · '+result.reason,v,site,slot);});
            return;
          }
        }
        observed=result.observed;
        if(!result.applied||!matches(observed))throw Error('Einlegen noch nicht bestätigt');
      }
      job.loaded=true;
      job.baseline=observed.outputCount===0||observed.outputItem==='create:empty_schematic'?observed.outputCount:null;
      job.tainted=observed.status==='skipping'||observed.amountPlaced<(job.placed||0);
      job.seen=observed.at;job.placed=observed.amountPlaced;
      if(observed.state==='RUNNING')job.started=true;
      set(observed.status||'Eingelegt');
      if(!enabled()||!signal.ready||job.started||(job.startPending&&!confirmedIdle)||job.tainted||!Number.isInteger(job.baseline)||observed.flyingBlocks!==0 ||
         !['PAUSED','STOPPED'].includes(observed.state)||['missingItem','missingBlock','noGunpowder','targetNotLoaded'].includes(observed.status))return;
      // Persist before the mutation: an ambiguous reply authorizes reads, not
      // another start, even after an app restart or a normal serial revisit.
      if(confirmedIdle){job.lastReadyRetry=Date.now();delete job.readyWitness;}
      job.startPending=true;set('Erster Start angefragt');
      let result;
      try{result=await request('erebor-start',operation);}
      catch(e){
        // This installed-controller refusal precedes start(), so no state write
        // occurred. Unknown/ambiguous failures keep the durable pending intent.
        if(e.message==='Die Kanone wartet noch auf Treibstoff, Material oder den Zielchunk.')delete job.startPending;
        throw e;
      }
      if((recovery?retained():current())&&result.started&&matches(result.observed)){
        // The bridge also acknowledges initialization into PAUSED/noGunpowder.
        // This is still the first start until Create reports actual running.
        job.started=result.observed.state==='RUNNING';
        delete job.startPending;
        set(job.started?'Gestartet':result.observed.status||'Wartet auf den ersten Start');
      }
    }catch(e){if(recovery?retained():current()){if(job.startPending)job.startError=e.message;set(e.message);}}
  }
  const jobAt=(version,site,slot)=>JSON.parse(lookup.get(version,site,slot)?.job||'null');
  const lastFirstStart=new Map();
  async function startFueledExtras(p,report,enabled,read,current){
    if(report?.version!==p.current_version||report.sharedChest!==4||!report.stations||Date.now()-report.at>=15000||report.at>Date.now())return;
    const ready=[],retry=[];
    for(const station of parallelLayout.sites){
      if(!enabled(station.site))continue;
      for(const slot of slotsFor(station.site).slice(1)){
        const key=station.site+slot, signal=report.stations[key];
        // A cold prepare can also lose its response before the input was inserted.
        // Give one such idle slot a retry between batches using the normal guards.
        if(report.urnPreparation===2&&signal?.ready&&signal.empty===true&&!signal.upload&&signal.state==='STOPPED'){
          const row=lookup.get(p.current_version,station.site,slot);
          if(row?.name?.includes('_URN_')&&/keine Antwort innerhalb|keine eindeutige (?:RCON-Antwort|Antwort für diese Kanonenposition)|Urnenziel reserviert · Zielchunk lädt/.test(row.message)){
            const previous=lastFirstStart.get(key);
            const last=previous?.file===row.name?previous.at:0;
            if(Date.now()-last>=60000)retry.push({key,station,slot,signal,last,file:row.name});
          }
        }
        if(signal?.state!=='PAUSED'||signal.status!=='ready'||!signal.ready||!signal.aligned||signal.placed!==0)continue;
        const job=jobAt(p.current_version,station.site,slot);
        const surface=readySurface(job,report,key);
        const specialSurface=surface&&(job.replayedAfterRelease||oldTreeInput(key,job));
        const d=job?.desired,row=lookup.get(p.current_version,station.site,slot);
        const recovery=report.ereborProjectWork===1&&report.interiorHelpers===1&&report.surfaceModeTracker===1&&
          (job?.interior===true&&!job.surface||job?.surface===true&&!job.interior)&&!job.massif&&!job.selection&&typeof job.loaded==='boolean'&&
          (row?.message===ambiguousInspect||row?.message==='ready'&&job.loaded===true||
           job?.startPending===true&&job.loaded===true||surface&&!specialSurface)&&row?.name===d?.blueprint&&d?.version===p.current_version&&d.owner==='Erebor'&&
          d.rotation==='none'&&d.mirror==='none'&&/^[a-f0-9]{64}$/.test(d.sha256)&&
          typeof d.file==='string'&&d.file===(job.surface?expectedSurfaceUpload(job):ereborUploadName(d.blueprint+'.nbt',d.sha256))&&
          (job.placed==null||job.placed===0)&&signal.ready===true&&signal.aligned===true&&
          signal.empty===false&&Number.isFinite(signal.fuel)&&signal.fuel>0&&
          ['clear','build'].includes(job.phase)&&(!job.surface||job.phase==='build')&&d.options?.replace_mode===(job.surface?0:{clear:3,build:2}[job.phase])&&
          d.options.skip_missing===false&&d.options.replace_block_entities===false&&same(signal.options,[d.options.replace_mode,false,false]);
        if(surface&&!specialSurface&&!recovery)continue;
        if((!surface&&!recovery&&!isStationStone(job,station.site))||job.started||job.startPending&&!recovery||job.tainted||job.placed>0||
           signal.upload!==job.desired.file||signal.owner!==job.desired.owner||
           !same(signal.anchor,job.desired.anchor)||!same(signal.size,job.size))continue;
        // A prepare response may time out after a one-block plan was inserted.
        // Service re-inspects the file/hash, printer, fuel and output before start.
        const urn=report.urnPreparation===2&&job.massif?.includes('_URN_')&&
          (same(job.size,[1,1,1])||report.urnPacks===3&&job.massif.includes('_URN_PACK_'))&&same(signal.options,[0,false,false]);
        if(!surface&&!recovery&&!urn&&(slot<'D'||!job.loaded||!Number.isInteger(job.baseline)))continue;
        const previous=lastFirstStart.get(key);
        const last=previous?.file===signal.upload?previous.at:0;
        // A new file on a quick printer must not overtake a slower printer each round.
        if(Date.now()-last>=30000)ready.push({key,station,slot,signal,last:previous?.at??0,recovery:recovery?row.job:null});
      }
    }
    // Interleave newly fueled machines with initial assignments on large fleets.
    // The same serialized service performs the native inspection, file and flight checks.
    ready.sort((a,b)=>a.last-b.last);
    retry.sort((a,b)=>a.last-b.last);
    for(const r of [...ready.slice(0,3),...retry.slice(0,1)]){
      if(!current()||Date.now()-report.at>=15000)break;
      const active=()=>enabled(r.station.site);
      if(!active())continue;
      lastFirstStart.set(r.key,{file:r.file??r.signal.upload,at:Date.now()});
      await service(p,r.station,r.slot,r.signal,report.at,active,read(r.station.site),current,false,false,r.recovery);
    }
  }
  return {reserved,list,jobs,complete,isEnabled,switchAll,jobAt,startFueledExtras,
    replaySurface(v,site,slot,job){save.run(JSON.stringify(job),'Aktueller Außenhautplan zum Einlegen bereit',v,site,slot);},
    async refill(p,site,slot,report,enabled,main,current){
    const pair=parallelLayout.sites.find(r=>r.site===site);
    if(pair&&enabled()&&current()&&Date.now()-report.at<15000)
      await service(p,pair,slot,report.stations[site+slot],report.at,enabled,main,current,report.interiorHelpers===1,report.ereborProjectWork===1);
  },async tick(p,report,enabled,read,current,refresh){
    if(report?.version!==parallelLayout.version||report.sharedChest!==4||!report.stations)return;
    await startFueledExtras(p,report,enabled,read,current);
    for(const pair of parallelLayout.sites){
      for(const slot of slotsFor(pair.site).slice(1)){
        // A chain of already-resolved promises can monopolize the HTTP loop.
        // Yield before rechecking the lease, age and live state of this slot.
        await yieldToRequests();
        if(!current())return;
        if(Date.now()-report.at>=12000&&refresh){
          report=await refresh();
          if(report?.version!==parallelLayout.version||report.sharedChest!==4||!report.stations||!current())return;
          await startFueledExtras(p,report,enabled,read,current);
        }
        const signal=report.stations[pair.site+slot];
        if(signal?.state && Date.now()-report.at<45000){
          try{
            const active=()=>enabled(pair.site);
            const finished=await service(p,pair,slot,signal,report.at,active,read(pair.site),current,report.interiorHelpers===1,report.ereborProjectWork===1);
            if(finished&&current()&&active()){
              // Re-check the empty cannon before loading its next reserved section this round.
              await service(p,pair,slot,signal,report.at,active,read(pair.site),current,report.interiorHelpers===1,report.ereborProjectWork===1);
            }
          }
          catch(e){
            // A missing or corrupt package at one site cannot hold up the other 36.
            if(current())db.prepare(`INSERT INTO erebor_helpers(version,site,slot,message) VALUES(?,?,?,?)
              ON CONFLICT(version,site,slot) DO UPDATE SET message=excluded.message`).run(p.current_version,pair.site,slot,e.message);
          }
        }
      }
    }
  }};
}
