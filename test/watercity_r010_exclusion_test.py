"""Real host entrypoints, no RCON/network/world. Negative native boundary only."""
import sys, json, unittest, hashlib,subprocess
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'controller'))
from campus_cannon import CannonBridge
from campus_schematic import prepare_schematic
from campus_start import start
FACTS=json.loads((Path(__file__).resolve().parents[1]/'src/watercity-r010-exclusion.json').read_text())
BINDING=dict(x=1151,y=191,z=-9279,dimension='minecraft:overworld',owner='Erebor')
class NativeReached(Exception): pass
class Bridge(CannonBridge):
 def __init__(self): super().__init__(Path('.'),lambda _: (_ for _ in ()).throw(NativeReached('RCON reached')))
 def registry(self): return {'test':BINDING}
 def inspect(self,_): raise NativeReached('native inspect reached')
 def file_hash(self,_o,_f): return None
class Exclusion(unittest.TestCase):
 def test_fifth_headroom_original_is_denied_by_host(self):
  import campus_watercity_exclusion as m
  with self.assertRaisesRegex(ValueError,'R0-10.*excluded'):
   m.assert_allowed({'blueprint':'renamed','sha256':'4c1ad4332cc8a0595e55baeee59c0389629d23461cda28d2f23fe1d038ef09d1'})
 def test_all_legacy_entrypoints_reject_before_native_or_payload_work(self):
  for e in FACTS['exclusions']:
   d=dict(file='campus_00000000-0000-0000-0000-000000000000.nbt',sha256=e['sha256'],blueprint=e['id'],version=12,owner='Erebor',anchor=e['origin'],rotation='none',mirror='none')
   opt=dict(replace_mode=3 if e['kind']=='clear' else 2,skip_missing=False,replace_block_entities=False)
   b=Bridge()
   calls=[lambda:prepare_schematic(b,BINDING,d,'',opt,e['size']),lambda:start(b,BINDING,d,opt,{}),lambda:b.apply(BINDING,d,{}),lambda:b.handle('start',{'station':'test','desired':d,'options':opt}),lambda:b.handle('prepare',{'station':'test','desired':d,'options':opt,'nbtBase64':'','size':e['size']})]
   for call in calls:
    with self.subTest(id=e['id']),self.assertRaisesRegex(ValueError,'R0-10.*excluded'): call()
 def test_hash_alias_cannot_reopen_a_retired_file(self):
  import campus_watercity_exclusion as m
  for e in FACTS['exclusions']:
   with self.assertRaisesRegex(ValueError,'excluded'):m.assert_allowed({'blueprint':'renamed','sha256':e['sha256']})
 def test_unrelated_jobs_are_not_blanket_watercity_denied(self):
  import campus_watercity_exclusion as m
  m.assert_allowed({'blueprint':'EREBOR_E25_AUSHUB_AP1040_M9200_X960_Y64_Z-9248_R5','sha256':'9fd42a2a6f460b5bb874b9ed421f1e9f814af952876697e63e9a23a3f3d63b9a'})
 def test_both_real_zipapps_load_the_same_bound_guard_before_native(self):
  repo=Path(__file__).resolve().parents[1]
  code="""import sys,json
sys.path.insert(0,sys.argv[1])
import campus_watercity_exclusion as m
assert type(m.__loader__).__name__=='zipimporter'
assert m._facts()['id']=='watercity-r010-legacy-exclusion-v12-r5-v2'
assert len(m._facts()['exclusions'])==5
try:m.assert_allowed({'sha256':'4c1ad4332cc8a0595e55baeee59c0389629d23461cda28d2f23fe1d038ef09d1'})
except ValueError as e:assert 'excluded' in str(e)
else:raise AssertionError('packaged fifth-file bypass')
m.assert_allowed({'blueprint':'unrelated'})
try:m.assert_allowed({'sha256':'14de5902d192e1678a15b2a787c886956c99d272c2c5209b1fa618fc3778f8a1'})
except ValueError as e:assert 'excluded' in str(e)
else:raise AssertionError('packaged guard bypass')
"""
  for name in ['wasserstadt-dauerbetrieb.pyz','wasserstadt-p02-v1.pyz']:
   probe=code
   if name=='wasserstadt-dauerbetrieb.pyz':
    # The clear-plan path imports this module lazily, after the initial reservation.
    probe += '\nfrom campus_erebor import validate_clear\n'
   r=subprocess.run([sys.executable,'-I','-c',probe,str(repo/'public/assets'/name)],capture_output=True,text=True)
   self.assertEqual(r.returncode,0,r.stderr)
if __name__=='__main__':unittest.main()
