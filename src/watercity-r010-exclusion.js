// Fixed, monotone retirement of five ORIGINAL files. Never a native grant.
import facts from './watercity-r010-exclusion.json' with {type:'json'};
import {ereborUploadName} from './erebor-file.js';
import {HttpError} from './auth.js';
export const R010=facts;
export function r010Excluded(file){
 const d=file?.desired??file??{};
 // Do not let altered labels, hashes or package/group names revive an original.
 return R010.exclusions.some(e=>[d.id,d.name,d.blueprint,d.fileName,d.file].some(n=>
  [e.id,e.fileName,ereborUploadName(e.fileName,e.sha256)].includes(n))||[d.sha256,d.sha].includes(e.sha256));
}
export function assertR010Allowed(file){
 if(r010Excluded(file))throw new HttpError(409,'Watercity R0-10: original legacy file permanently excluded; no cached authority.');
}
export function filterR010(files){return files.filter(f=>!r010Excluded(f));}
