"""Exercise the shipped CC worker, including a reboot between sending and receiving."""
from pathlib import Path
import unittest
from lupa import LuaRuntime


class GoldturmTest(unittest.TestCase):
    def test_one_craft_after_all_checks(self):
        worker = (Path(__file__).resolve().parents[1] / "public/cc/goldturm-ars.lua").read_text()
        lua = LuaRuntime()
        tick = lua.execute("""
          view={}; files={}; orders=0; blocks={}; blockOrders=0; count=2; patterns=false; total=89999
          plan={goldturmArs=true,options={}}; planReceivedAt=10; now=function() return 10 end
          local alloy="allthemodium:unobtainium_allthemodium_alloy_block"
          local function items()
            local a={{name=alloy,count=count}}
            for _,k in ipairs({"air","earth","fire","water"}) do
              a[#a+1]={name="ars_nouveau:"..k.."_essence",count=blocks[k] and 0 or 9}
              if patterns then a[#a+1]={name="kubejs:"..k.."_essence_block",count=blocks[k] and 1 or 0} end
            end
            return a
          end
          bridge={getItems=items,getCraftableItems=items,getCraftingCPUs=function() return {} end,
            craftItem=function(it)
              assert(it.count==1)
              local k=it.name:match("^kubejs:(%a+)_essence_block$")
              if k then assert(not blocks[k]); blocks[k]=true; blockOrders=blockOrders+1
              else assert(it.name==alloy); orders=orders+1 end
              return {}
            end}
          textutils={serialize=function() return "sent" end,unserialize=function() return {before=2,source=90000} end}
          fs={exists=function(s) return files[s]~=nil end,move=function(a,b) files[b]=files[a]; files[a]=nil end,
            open=function(p) return {write=function(s) files[p]=s end,readAll=function() return files[p] end,close=function() end} end}
          request=function() return {total=total,recent=true} end
          sleep=coroutine.yield
        """ + worker + """
          return function() local co=coroutine.create(goldArsWorker)
            assert(coroutine.resume(co)); return view.goldturmArs.stage end
        """)
        self.assertEqual(tick(), "patterns")
        lua.globals().patterns = True
        for _ in range(4):
            self.assertEqual(tick(), "blockcraft")
        self.assertEqual(lua.globals().blockOrders, 4)
        self.assertEqual(tick(), "source")
        lua.globals().total = 90000
        self.assertEqual(tick(), "submitted")
        self.assertEqual(tick(), "awaiting")
        lua.globals().count = 3
        self.assertEqual(tick(), "received")
        self.assertEqual(lua.globals().orders, 1)


if __name__ == "__main__":
    unittest.main()
