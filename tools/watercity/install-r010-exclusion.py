#!/usr/bin/env python3
"""Install ONLY fixed legacy guards into hash-pinned existing controller files.
Default is read-only planning. No RCON, service restart, CC/lease edits or grants.
"""
import argparse,hashlib,json,os,stat,secrets
from pathlib import Path
REPO=Path(__file__).resolve().parents[2]
PINS={'campus_cannon.py':'10354c2baf8c878cbc351914230ea9fdd4eee9325d221a18d3698da58069021b',
      'campus_start.py':'8e03a361742ee12d6531eb520fc4ebcc6aa9a90f9b22f65b05ca3d3432382a61',
      'campus_schematic.py':'6d87ed57e08d7ace6e4a601e70417013b6db3fdaa44bbbff295802c0fe92ba6f'}
NEW={'campus_watercity_exclusion.py':REPO/'controller/campus_watercity_exclusion.py','watercity-r010-exclusion.json':REPO/'src/watercity-r010-exclusion.json'}
ENDINGS={'campus_cannon.py':b'\r\n','campus_start.py':b'\n','campus_schematic.py':b'\n'}
PREVIOUS={'campus_cannon.py':'f65edc2e55663765868ace94f6d75c3ff95624cfa52deb5463b42d0ef31547c2',
          'campus_start.py':'e57e950dc4edd4cdc27747a5b9c10624183d40ae27dae3092fed683699bf4dc5',
          'campus_schematic.py':'d656fbee4e2f0b068b2111d1bc2bc663656c23e175cd0e6cc8187bcd859cc787',
          'campus_watercity_exclusion.py':'1f6ef8673768f05cc5d8afde4bec3a2e13f95aef230ac6250399f9dcb9a8f22f',
          'watercity-r010-exclusion.json':'05d064f4851fc4d0873af8a4d87c782fa915036e6a940c8a0c73d059572a2372'}
SHA=lambda b:hashlib.sha256(b).hexdigest()
def regular(p):
    s=p.lstat()
    if not stat.S_ISREG(s.st_mode) or s.st_nlink!=1 or p.is_symlink():raise ValueError('Not an unlinked regular file: '+str(p))
    return s
def expected():
    # Observed cannon uses CRLF; start/schematic use LF. Preserve each exact
    # installed convention, not a global normalization of unrelated source.
    result={n:(REPO/'controller'/n).read_bytes().replace(b'\r\n',b'\n').replace(b'\n',ENDINGS[n]) for n in PINS}
    result.update({n:p.read_bytes() for n,p in NEW.items()});return result
def plan(directory):
    root=Path(directory).absolute()
    if root.resolve()!=root or root.is_symlink() or not root.is_dir():raise ValueError('Controller must be a real directory')
    upgrade=any((root/n).exists() or (root/n).is_symlink() for n in NEW)
    pins=PREVIOUS if upgrade else PINS
    before={}
    for n,pin in pins.items():
        regular(root/n);raw=(root/n).read_bytes()
        if SHA(raw)!=pin:raise ValueError('Pinned controller source drift or already installed: '+n)
        before[n]=raw
    after=expected()
    if upgrade:
        for n in PINS:
            if after[n]!=before[n]:raise ValueError('Unrelated guarded controller change refused: '+n)
        return root,before,after
    # Assert the reviewed upstream edit is only the intended added guards.
    additions={
      'campus_cannon.py':[b"            if action in ('apply','prepare','start','erebor-prepare','erebor-start'):\n                from campus_watercity_exclusion import assert_allowed\n                assert_allowed(obj)\n",b'        from campus_watercity_exclusion import assert_allowed\n        assert_allowed(d)\n'],
      'campus_start.py':[b'    from campus_watercity_exclusion import assert_allowed\n    assert_allowed(desired)\n'],
      'campus_schematic.py':[b'    from campus_watercity_exclusion import assert_allowed\n    assert_allowed(desired)\n']}
    for n in PINS:
        stripped=after[n].replace(b'\r\n',b'\n')
        for part in additions[n]:
            if stripped.count(part)!=1:raise ValueError('Reviewed guard shape changed: '+n)
            stripped=stripped.replace(part,b'',1)
        if stripped!=before[n].replace(b'\r\n',b'\n'):raise ValueError('Unrelated controller change refused: '+n)
        compile(after[n],str(root/n),'exec')
    return root,before,after

def write_atomic(p,raw,reference):
    temp=p.with_name('.'+p.name+'.r010-'+secrets.token_hex(8))
    fd=os.open(temp,os.O_WRONLY|os.O_CREAT|os.O_EXCL,stat.S_IMODE(reference.st_mode))
    try:
        with os.fdopen(fd,'wb') as f:f.write(raw);f.flush();os.fsync(f.fileno())
        os.chown(temp,reference.st_uid,reference.st_gid)
        os.replace(temp,p)
    finally:temp.unlink(missing_ok=True)

def verify(directory):
    root=Path(directory)
    after=expected()
    for n,raw in after.items():
        regular(root/n)
        if (root/n).read_bytes()!=raw:raise ValueError('Installed readback differs: '+n)
    return {'files':{n:SHA(b) for n,b in after.items()},'permission':False,'nativeReady':False,'restartRequired':True}

def install(directory,*,apply=False):
    root,before,after=plan(directory)
    report={'files':{n:SHA(b) for n,b in after.items()},'permission':False,'nativeReady':False,'restartRequired':True,'applied':False}
    if not apply:return report
    backup=root/('.r010-exclusion-before-'+secrets.token_hex(8));backup.mkdir(mode=0o700)
    for n,raw in before.items():
        with (backup/n).open('xb') as f:f.write(raw);f.flush();os.fsync(f.fileno())
    written=[];reference=regular(root/'campus_cannon.py')
    try:
        # Module and fixed config precede every imported guard. No activation.
        for n in [*NEW,*PINS]:
            if n in before and (root/n).read_bytes()!=before[n]:raise ValueError('Concurrent controller edit refused: '+n)
            if n not in before and ((root/n).exists() or (root/n).is_symlink()):raise ValueError('Concurrent module install refused: '+n)
            write_atomic(root/n,after[n],regular(root/n) if n in before else reference);written.append(n)
        report.update(verify(root),applied=True,backup=str(backup));return report
    except Exception:
        # Restore only our exact writes. Never clobber a concurrent operator edit.
        for n in reversed(written):
            if (root/n).read_bytes()!=after[n]:raise RuntimeError('Ambiguous concurrent write; retain backup: '+str(backup))
            if n in before:write_atomic(root/n,before[n],regular(root/n))
            else:(root/n).unlink()
        raise
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--controller-dir',required=True);p.add_argument('--apply',action='store_true');p.add_argument('--verify',action='store_true');a=p.parse_args()
    if a.apply and a.verify:p.error('--apply and --verify are exclusive')
    print(json.dumps(verify(a.controller_dir) if a.verify else install(a.controller_dir,apply=a.apply),indent=2))
