import runpy
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import Mock, patch


ASSETS = Path(__file__).resolve().parents[1] / 'public/assets'
gate = SimpleNamespace(**runpy.run_path(str(ASSETS / 'erebor-tor-kanonen.py')))
groves = SimpleNamespace(**runpy.run_path(str(ASSETS / 'erebor-k10-hangmodus.py')))


class GateControllerTest(unittest.TestCase):
    def test_receives_only_owned_rest_revision(self):
        for name, sha in gate.REST.items():
            site = name.split('_')[4]
            desired = {'blueprint': name, 'sha256': sha}
            kind, anchor, mode = gate.rest_spec(site+'B', desired)
            self.assertEqual((kind, mode), ('clear', 3) if '_AUSHUB_' in name else ('build', 2))
            self.assertEqual(anchor, [int(s[1:]) for s in name.split('_')[5:8]])
            with self.assertRaises(ValueError):
                gate.rest_spec('K01B', desired)
            with self.assertRaises(ValueError):
                gate.rest_spec(site+'B', {**desired, 'sha256': '0'*64})
        self.assertIsNone(gate.rest_spec('K19B', {'blueprint': 'EREBOR_STEIN_K19_X1'}))

    def test_gate_padding_still_checks_anchor_and_all_effective_corners(self):
        d = {'blueprint': 'EREBOR_E02_BAU_K19_X352_Y192_Z-9920_R5',
             'sha256': '9600f9882de5d77bd2a9cc826165275b7df71ffc5654d43fb586cdae5424493f'}
        a = [352,192,-9920]
        self.assertTrue(gate.reaches('K19D', d, a, [199,96,-10018]))
        for key, name, sha, anchor, pos in [
                ('K19D', d['blueprint'], '0'*64, a, [199,96,-10018]),
                ('K19D', d['blueprint'].replace('E02','E03'), d['sha256'], a, [199,96,-10018]),
                ('K37D', d['blueprint'], d['sha256'], a, [199,96,-10018]),
                ('K19D', d['blueprint'], d['sha256'], a, [196,96,-10018]),
                ('K19D', d['blueprint'], d['sha256'], a, [0,0,0])]:
            self.assertFalse(gate.reaches(key, {'blueprint': name, 'sha256': sha}, anchor, pos))

    def test_installs_over_both_build_modules_and_rolls_back(self):
        original = (ASSETS/'erebor-baufolge.py').read_text('utf-8')
        grove_rules, _ = groves.update_modules(original, (ASSETS/'erebor-aussenhaut-modus.py').read_text('utf-8'))
        for index, source in enumerate((original, grove_rules)):
            with self.subTest(version=index), TemporaryDirectory() as tmp:
                root = Path(tmp)
                rules, module = root/'campus_baufolge.py', root/'campus_gate_jobs.py'
                rules.write_bytes(source.encode())
                fake = {'fcntl': SimpleNamespace(flock=Mock(), LOCK_EX=2, LOCK_NB=4),
                        'campus_interior': SimpleNamespace(atomic=lambda p,b,m: p.write_bytes(b))}
                with (patch.dict(sys.modules, fake), patch.object(sys, 'path', sys.path.copy()),
                      patch('os.open', return_value=42), patch('os.close'),
                      patch('subprocess.run') as svc):
                    svc.side_effect = [None, RuntimeError('restart'), None]
                    with self.assertRaisesRegex(RuntimeError, 'restart'):
                        gate.install(root)
                    self.assertEqual(rules.read_bytes(), source.encode())
                    self.assertFalse(module.exists())
                    svc.side_effect = None
                    gate.install(root)
                    self.assertEqual((root/'campus_baufolge.py.before-gate-jobs').read_bytes(), source.encode())
                    self.assertEqual(rules.read_text('utf-8'), gate.update_rules(source))
                    svc.reset_mock()
                    gate.install(root)
                    self.assertFalse(any('restart' in call.args[0] for call in svc.call_args_list))


if __name__ == '__main__':
    unittest.main()
