// Fixed, monotone retirement of five ORIGINAL files. Never a native grant.
import facts from './watercity-r010-exclusion.json' with {type:'json'};
import {ereborUploadName} from './erebor-file.js';
import {HttpError} from './auth.js';
export const R010=facts;
const retiredNames=new Set(facts.exclusions.flatMap(e=>[e.id,e.fileName,ereborUploadName(e.fileName,e.sha256)]));
const retiredHashes=new Set(facts.exclusions.map(e=>e.sha256));
export function r010Excluded(file){
 const d=file?.desired??file??{};
 // Do not let altered labels, hashes or package/group names revive an original.
 return [d.id,d.name,d.blueprint,d.fileName,d.file].some(n=>retiredNames.has(n))||
  retiredHashes.has(d.sha256)||retiredHashes.has(d.sha);
}
export function assertR010Allowed(file){
 if(r010Excluded(file))throw new HttpError(409,'Watercity R0-10: original legacy file permanently excluded; no cached authority.');
}
export function filterR010(files){return files.filter(f=>!r010Excluded(f));}
