"""Exercise the installed-compatible read-only Lua counter, not any craft/export path."""
import json
import os
from pathlib import Path
import subprocess
import unittest
from lupa import LuaRuntime

class DiamondCounterTests(unittest.TestCase):
    def test_dynamic_rules_include_zeros_and_all_variants_without_orders(self):
        root = Path(__file__).resolve().parents[1]
        code = Path(os.environ.get('CAMPUS_DIAMOND_FEEDER', root / 'public/cc/campus.lua')).read_text()
        matcher = code.split('-- atm-star-stock-start')[1].split('-- atm-star-stock-end')[0]
        request = json.loads(subprocess.check_output(['node', '--input-type=module', '-e',
            "import {atmStarStockRequest} from './src/atm-star.js'; console.log(JSON.stringify(atmStarStockRequest))"], cwd=root, text=True))
        lua = LuaRuntime()
        counter = lua.execute(matcher + '\nreturn readAtmStarCounts')
        items = [dict(name='minecraft:diamond',count=581,components={}),
                 dict(name='mysticalagriculture:diamond_essence',count=80,components={}),
                 dict(name='mysticalagriculture:diamond_essence',count=1,components={'custom': True}),
                 dict(name='allthecompressed:diamond_block_4x',count=8)]
        result = counter(lua.table_from(request,recursive=True),lua.table_from(items,recursive=True))
        values = {r['id']:result.counts[r['key']] for r in request['rules'] if r['key'].startswith('diamond-input-v1/')}
        self.assertEqual(len(values),12)
        self.assertEqual(values['minecraft:diamond'],581)
        self.assertEqual(values['mysticalagriculture:diamond_essence'],81)
        self.assertEqual(values['allthecompressed:diamond_block_4x'],8)
        self.assertEqual(values['allthecompressed:diamond_block_9x'],0)
        self.assertEqual(values['minecraft:diamond_block'],0)
        self.assertEqual(result.revision,request['revision'])

if __name__ == '__main__':
    unittest.main()
