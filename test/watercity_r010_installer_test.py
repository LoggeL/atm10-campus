import importlib.util,sys,unittest,tempfile,shutil,hashlib,subprocess
from pathlib import Path
REPO=Path(__file__).resolve().parents[1]
SCRIPT=REPO/'tools/watercity/install-r010-exclusion.py'
class Install(unittest.TestCase):
 def test_four_file_host_guard_can_be_superseded_without_touching_any_running_service(self):
  spec=importlib.util.spec_from_file_location('install_r010',SCRIPT);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
  with tempfile.TemporaryDirectory(prefix='r010-host-upgrade-') as d:
   root=Path(d)
   for name in [*m.PINS,*m.NEW]:
    raw=subprocess.check_output(['git','show','58b87195593815270e3b7839bd8486e74969fcd3:controller/'+name],cwd=REPO)
    if name in m.ENDINGS:raw=raw.replace(b'\r\n',b'\n').replace(b'\n',m.ENDINGS[name])
    (root/name).write_bytes(raw)
   before={p.name:p.read_bytes() for p in root.iterdir()}
   report=m.install(root,apply=False);self.assertEqual(before,{p.name:p.read_bytes() for p in root.iterdir()})
   report=m.install(root,apply=True)
   self.assertFalse(report['permission']);self.assertFalse(report['nativeReady'])
   self.assertTrue(report['restartRequired'])
   for n,raw in before.items():self.assertEqual((Path(report['backup'])/n).read_bytes(),raw)
   for n in m.PINS:self.assertEqual((root/n).read_bytes(),before[n])
   code="import sys;sys.path.insert(0,sys.argv[1]);from campus_watercity_exclusion import assert_allowed;assert_allowed({'sha256':'4c1ad4332cc8a0595e55baeee59c0389629d23461cda28d2f23fe1d038ef09d1'})"
   r=subprocess.run([sys.executable,'-I','-c',code,str(root)],capture_output=True,text=True)
   self.assertEqual(r.returncode,1);self.assertIn('R0-10 original legacy file excluded',r.stderr)
   self.assertEqual(m.verify(root)['files'],report['files'])
 def test_pinned_installed_host_copy_gets_only_scoped_guards_with_exact_backups(self):
  self.assertTrue(SCRIPT.is_file(),'missing executable pinned host installer')
  spec=importlib.util.spec_from_file_location('install_r010',SCRIPT);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
  with tempfile.TemporaryDirectory(prefix='r010-host-install-') as d:
   root=Path(d)
   for name,pin in m.PINS.items():
    raw=subprocess.check_output(['git','show','64287c19d3d496c27516299936eb2918666a3eef:controller/'+name],cwd=REPO).replace(b'\r\n',b'\n').replace(b'\n',m.ENDINGS[name])
    self.assertEqual(hashlib.sha256(raw).hexdigest(),pin,'pinned repository source differs from observed installed bytes')
    (root/name).write_bytes(raw)
   (root/'unrelated-settings.json').write_bytes(b'keep exact\n')
   before={n:(root/n).read_bytes() for n in m.PINS}
   report=m.install(root,apply=False);self.assertEqual({n:(root/n).read_bytes() for n in m.PINS},before)
   report=m.install(root,apply=True)
   self.assertFalse(report['permission']);self.assertFalse(report['nativeReady']);self.assertTrue(report['restartRequired'])
   for n,raw in before.items():self.assertEqual((Path(report['backup'])/n).read_bytes(),raw)
   self.assertEqual((root/'unrelated-settings.json').read_bytes(),b'keep exact\n')
   r=subprocess.run([sys.executable,'-c',"import sys;sys.path.insert(0,sys.argv[1]);from campus_watercity_exclusion import assert_allowed;assert_allowed({'sha256':'14de5902d192e1678a15b2a787c886956c99d272c2c5209b1fa618fc3778f8a1'})",str(root)],capture_output=True,text=True)
   self.assertEqual(r.returncode,1);self.assertIn('R0-10 original legacy file excluded',r.stderr)
   self.assertEqual(m.verify(root)['files'],report['files'])
   with self.assertRaisesRegex(ValueError,'source drift|already'):m.install(root,apply=True)
if __name__=='__main__':unittest.main()
