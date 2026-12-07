"""Exercise the shipped CC worker, including a reboot between sending and receiving."""
from pathlib import Path
import unittest
from lupa import LuaRuntime


class GoldturmTest(unittest.TestCase):
    def test_single_job_material_release(self):
        source = (Path(__file__).resolve().parents[1] / "public/cc/campus.lua").read_text()
        lua = LuaRuntime()
        lua.execute("""
            goldComputer=true; chestName="left"; chest={size=function()return 132 end}; planReceivedAt=1
            state={}; view={shortages={}}; plan={goldBuildRelease=true,assignment=1796466484,
              blueprint={id="46C_AE2_Turm_Sourcevorrat",version=1},alignment={enabled=true},options={autoCraft=true}}
            now=function() return 1 end; alignmentReady=function() return true end
            saveState=function() end; errText=function(e) return e end
            peripheral={hasType=function(side,kind) return side=="left" and kind=="sophisticatedstorage:chest" end}
            call=function(f,...) return f(...) end; meAmount=function() return 0 end
            isCrafting=function() return false end; orders=0; deliveries=0
            jar="ars_nouveau:source_jar"; link="ars_nouveau:volcanic_sourcelink"
            bridge={getItems=function() return {{name=link,count=10},{name=jar,count=12}} end,
              exportItem=function(side,item) assert(side=="left"); deliveries=deliveries+item.count; return item.count end,
              getCraftableItems=function() return {{name=jar}} end,
              craftItem=function(item) assert(item.name==jar and item.count==7); orders=orders+1; return {} end}
        """ + source[source.index('local sourceJar ='):source.index('local function shortage(')] + """
            assert(goldReleaseLimit(link)==1 and goldReleaseLimit(jar)==7)
            assert(goldSupply(link,100,1)==1 and goldSupply(link,1,1)==0)
            goldShortage({item=jar},9,nil,7); goldShortage({item=jar},9,nil,7); assert(orders==1)
            goldJarJob={isCraftingStarted=function() return false end,
              isCalculationNotSuccessful=function() return true end, getDebugMessage=function() return "Glass fehlt" end}
            goldShortage({item=jar},7,nil,7); assert(orders==1 and view.shortages[#view.shortages].error=="Glass fehlt")
            now=function() return 70 end
            goldShortage({item=jar},7,nil,7); assert(orders==2)
            assert(goldSupply(jar,100,7)==7 and goldSupply(jar,7,7)==0 and deliveries==8)
            plan.assignment=1; assert(goldReleaseLimit(jar)==nil)
            plan.assignment=1796466484; goldComputer=false; assert(goldReleaseLimit(link)==nil)
        """)

    def test_barrel_orders_use_one_lapis_and_return_all_three_catalysts(self):
        worker = (Path(__file__).resolve().parents[1] / "public/cc/goldturm-ars.lua").read_text()
        test = LuaRuntime().execute("""
          view={}; fsdata={}; pads={}; barrel={}; storage={}; outputs=0; used=0
          plan={goldturmArs=true,options={}}; planReceivedAt=1; now=function() return 1 end
          local lapis="minecraft:lapis_lazuli"
          local gem="ars_nouveau:source_gem"
          local marker={air="arrow",earth="dirt",fire="gunpowder",water="kelp"}
          local other={air={"minecraft:feather","ars_nouveau:wilden_wing"},
            earth={"minecraft:iron_ingot","minecraft:wheat_seeds"},
            fire={"minecraft:flint_and_steel","minecraft:torch"},
            water={"minecraft:water_bucket","minecraft:snow_block"}}
          fs={exists=function(k) return fsdata[k]~=nil end,delete=function(k) fsdata[k]=nil end,
            move=function(a,b) assert(not fsdata[b]); fsdata[b]=assert(fsdata[a]); fsdata[a]=nil end,
            open=function(k) return {readAll=function() return fsdata[k] end,
              write=function(s) fsdata[k]=s end,close=function()end} end}
          peripheral={getType=function(s)
              if s=="bottom" then return "minecraft:barrel" end
              if s=="left" or s=="right" then return "ars_nouveau:arcane_pedestal" end end,
            hasType=function(s,t) return s=="top" and t=="inventory" end,
            call=function(s,op,dest,slot,n)
              if op=="list" then
                if s=="bottom" and unloaded then return end
                if s=="bottom" then return barrel end
                return pads[s] and {{name=pads[s]}} or {} end
              if s=="bottom" and op=="pullItems" then
                if not pads[dest] then return 0 end
                barrel[#barrel+1]={name=pads[dest]}; pads[dest]=nil; return 1 end
              assert(s=="bottom" and op=="pushItems" and n==1)
              local it=barrel[slot]; if pads[dest] or not it then return 0 end
              if dest=="top" and it.name==lapis and (pads.left or pads.right or pads["@up"]) then return 0 end
              if dest=="top" and it.name==gem and not (pads.left and pads.right and pads["@up"]) then return 0 end
              pads[dest]=it.name
              if (it.count or 1)>1 then it.count=it.count-1 else barrel[slot]=nil end
              if it.name==lapis then used=used+1 end
              return 1 end}
          moved=function(n) return n end
          bridge={getItems=function()return {}end,getCraftableItems=function()return {}end,
            exportItem=function(s,it)
              if s=="top" and it.name==gem and not (pads.left and pads.right and pads["@up"]) then return 0 end
              if s=="bottom" then
                if (storage[it.name] or 0)<1 then return 0 end
                storage[it.name]=storage[it.name]-1
                barrel[#barrel+1]={name=it.name}
                return 1 end
              if pads[s] or (storage[it.name] or 0)<1 then return 0 end
              storage[it.name]=storage[it.name]-1; pads[s]=it.name; return 1 end,
            importItem=function(s,it)
              if pads[s]~=it.name then return 0 end
              storage[it.name]=(storage[it.name] or 0)+1; pads[s]=nil
              if s=="top" then outputs=outputs+1 end; return 1 end}
          sleep=coroutine.yield
        """ + worker + """
          local function tick()
            local co=coroutine.create(goldArsWorker)
            assert(coroutine.resume(co)); assert(view.goldturmArs.stage~="error", view.goldturmArs.detail)
            return view.goldturmArs.stage end
          return function()
            unloaded=true
            assert(tick()=="essence_order" and not next(fsdata))
            unloaded=false
            for i,k in ipairs({"air","air","earth","fire","water"}) do
              local m="minecraft:"..marker[k]; local r=other[k]
              local old=storage[m] or 0
              storage[r[1]]=1; storage[r[2]]=1
              barrel[1]={name=lapis}; barrel[2]={name=m}
              assert(tick()=="essence_order")
              assert(not pads.left and not pads.right and not pads["@up"] and pads.top==lapis)
              pads.top=gem; assert(tick()=="essence_order")
              assert(pads.left==m and pads.right==r[1] and pads["@up"]==r[2])
              pads.top="ars_nouveau:"..k.."_essence"; assert(tick()=="essence_order")
              assert(tick()=="essence_order")
              assert(not next(pads) and not next(barrel) and not next(fsdata))
              assert(storage[m]==old+1 and storage[r[1]]==1 and storage[r[2]]==1)
              assert(used==i and outputs==i)
            end
            assert(tick()=="baseline")
            local abj="ars_nouveau:abjuration_essence"
            local eye,milk,sugar="minecraft:fermented_spider_eye","minecraft:milk_bucket","minecraft:sugar"
            plan.goldAbjuration=true
            bridge.getItems=function() local list={} for id,n in pairs(storage) do
              list[#list+1]={name=id,count=n} end return list end
            storage[lapis]=1;storage[eye]=1;storage[milk]=1;storage[sugar]=1
            tick();tick();assert(pads.top==lapis)
            pads.top=gem;tick();assert(pads.left==eye and pads.right==milk and pads["@up"]==sugar)
            pads.top=abj;tick();tick()
            assert(storage[abj]==1 and not next(pads))
            tick();assert(view.goldturmArs.abjuration.delivered and not next(barrel))
            fsdata["/.campus-goldturm-ars-v1.abjuration-delivered"]=nil
            storage[gem]=1; pads.left="ae2:fluix_glass_cable"
            barrel[1]={name="minecraft:dirt",count=42}
            local old="/.campus-goldturm-ars-v1.request"
            fsdata[old]="earth";fsdata[old..".loaded"]="1"
            tick();assert(pads.top==gem and storage["ae2:fluix_glass_cable"]==1)
            tick();assert(pads.left==eye and pads.right==milk and pads["@up"]==sugar)
            pads.top=abj;tick();tick();tick()
            assert(storage[abj]==2 and view.goldturmArs.abjuration.delivered and not next(pads))
            -- The provider supplies its own gem, even with a stale lapis ticket.
            barrel[2]={name=gem};tick();assert(pads.top==gem and not barrel[2])
            pads.top=abj;tick();tick();assert(storage[abj]==3)
            -- Already finished compasses, glyphs and essences reduce this single order.
            plan.goldStarBatch=true;storage["ars_nouveau:glyph_wither"]=12
            storage["allthetweaks:withers_compass"]=1;storage[gem]=1
            tick();assert(pads.top==gem and fsdata["/.campus-goldturm-ars-v1.stars17"]=="1")
            pads.top=abj;tick();tick();storage[abj]=0;tick()
            assert(view.goldturmArs.abjuration.completed==1 and not pads.top)
            plan.goldStarBatch=nil;outputs=outputs-2
            fsdata["/.campus-goldturm-ars-v1.stars17"]=nil;fsdata["/.campus-goldturm-ars-v1.stars17.1"]=nil
            assert(fsdata[old]=="earth" and fsdata[old..".loaded"]=="1")
            fsdata[old]=nil;fsdata[old..".loaded"]=nil
            assert(barrel[1].count==42);barrel[1]=nil;outputs=outputs-1
            plan.goldAbjuration=nil;fsdata["/.campus-goldturm-ars-v1.abjuration-delivered"]=nil
            used=used-1;outputs=outputs-1
            -- One gem and one essence share the barrel. Serve the pair first,
            -- finish the remaining lapis as a gem even if a new marker arrives.
            barrel[1]={name=lapis}; barrel[2]={name=lapis}
            barrel[3]={name="minecraft:gunpowder"}
            assert(tick()=="essence_order" and pads.top==lapis)
            pads.top=gem; assert(tick()=="essence_order" and pads.left=="minecraft:gunpowder")
            pads.top="ars_nouveau:fire_essence"; tick(); tick()
            assert(tick()=="essence_order" and pads.top==lapis and not next(barrel))
            assert(not pads.left and not pads.right and not pads["@up"])
            barrel[1]={name="minecraft:kelp"}
            pads.top=gem; assert(tick()=="essence_order")
            assert(tick()=="essence_order" and storage[gem]==1 and used==7 and outputs==7)
            assert(not next(fsdata) and barrel[1].name=="minecraft:kelp")
            barrel[1]=nil
            -- Two lapis are reserved for marker pairs. The surplus one must
            -- go to the standalone gem job even when markers remain queued.
            plan.blueprint={id="46B_AE2_Turm_Y168_Parallele_Essenzen"}
            barrel={{name=lapis,count=2},{name=lapis},{name="minecraft:gunpowder",count=2}}
            tick(); pads.top=gem; tick(); tick()
            assert(storage[gem]==2 and not pads.left and not pads.right and not pads["@up"])
            tick(); pads.top=gem; tick()
            assert(pads.left=="minecraft:gunpowder")
            pads.top="ars_nouveau:fire_essence"; tick(); tick()
            barrel={}; plan.blueprint=nil
            -- Reboot after supplying the marker but before supplying the lapis.
            fsdata["/.campus-goldturm-ars-v1.prepare"]="fire"
            barrel[1]={name="minecraft:gunpowder"}
            storage[lapis]=1
            assert(tick()=="essence_order")
            assert(#barrel==2 and storage[lapis]==0 and storage["minecraft:gunpowder"]==3)
            -- The older release could already have moved its marker to a pad.
            pads.left=barrel[1].name; barrel[1]=nil
            fsdata["/.campus-goldturm-ars-v1.request"]="fire"
            assert(tick()=="essence_order" and pads.top==lapis and not pads.left)
            assert(next(barrel))
            return outputs end
        """)
        self.assertEqual(test(), 9)

    def test_one_craft_after_all_checks(self):
        worker = (Path(__file__).resolve().parents[1] / "public/cc/goldturm-ars.lua").read_text()
        lua = LuaRuntime()
        tick = lua.execute("""
          view={}; files={}; orders=0; blocks={}; blockOrders=0; count=2; patterns=false; total=89999
          plan={goldturmArs=true,options={}}; planReceivedAt=10; now=function() return 10 end
          peripheral={getType=function() return nil end}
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
