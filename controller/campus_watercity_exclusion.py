"""Monotone ORIGINAL-file retirement. No drain claims or execution grants."""
import hashlib
import json
from pathlib import Path
CONFIG_SHA256='86d115892219d4d97ab6678f631dc47161f97214cb3a29ce51efe00ac647441f'
def _facts():
    path=Path(__file__).with_name('watercity-r010-exclusion.json')
    loader=globals().get('__loader__')
    reader=getattr(loader,'get_data',None)
    raw=reader(str(path)) if callable(reader) else path.read_bytes()
    if not isinstance(raw,bytes):raise ValueError('Watercity R0-10 invalid exclusion bytes')
    if hashlib.sha256(raw).hexdigest()!=CONFIG_SHA256:
        raise ValueError('Watercity R0-10 exclusion binding missing/changed; no native authority')
    return json.loads(raw)
def upload(name,sha):
    b=bytearray(hashlib.sha256((name+'\n'+sha).encode()).digest()[:16])
    b[6]=(b[6]&15)|128;b[8]=(b[8]&63)|128
    h=b.hex()
    return 'campus_'+'-'.join([h[:8],h[8:12],h[12:16],h[16:20],h[20:]])+'.nbt'
def assert_allowed(obj):
    facts=_facts()
    if not isinstance(obj,dict):return
    d=obj.get('desired',obj)
    if not isinstance(d,dict):return
    for e in facts['exclusions']:
        names=(e['id'],e['fileName'],upload(e['fileName'],e['sha256']))
        if any(d.get(k) in names for k in ('id','name','blueprint','file','fileName')) or any(d.get(k)==e['sha256'] for k in ('sha','sha256')):
            raise ValueError('Watercity R0-10 original legacy file excluded; no cached authority')
