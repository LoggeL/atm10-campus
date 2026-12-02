-- One survival craft on computer 95. The journal is independent of cannon assignments.
local function goldArsWorker()
  local path = "/.campus-goldturm-ars-v1"
  local alloy = "allthemodium:unobtainium_allthemodium_alloy_block"
  local kinds = {"air", "earth", "fire", "water"}
  local recipes = {
    air={"minecraft:feather","ars_nouveau:wilden_wing","minecraft:arrow"},
    earth={"minecraft:iron_ingot","minecraft:wheat_seeds","minecraft:dirt"},
    fire={"minecraft:flint_and_steel","minecraft:torch","minecraft:gunpowder"},
    water={"minecraft:water_bucket","minecraft:snow_block","minecraft:kelp"}
  }
  local gem, lapis = "ars_nouveau:source_gem", "minecraft:lapis_lazuli"
  local reagents = {"ars_nouveau:source_gem_block","allthemodium:piglich_heart_block",
    "allthemodium:allthemodium_block","allthemodium:unobtainium_block"}
  local blockOrders = {}
  local makingGem=path..".lapis"
  local remoteCatalyst, lastProbe, fixturesReady
  local function current(name)
    local contents = assert(peripheral.call(name,"list"), "Inventar nicht lesbar: "..name)
    local slot = contents[1]
    return slot and slot.name
  end
  local function transfer(fn,target,item)
    local result,err=fn(target,{name=item,count=1})
    return moved(result)==1,err
  end
  local function isCatalyst(pos,item)
    for _,recipe in pairs(recipes) do if recipe[pos]==item then return true end end
    return false
  end
  local function imbue(report,amounts)
    if not lastProbe or now()-lastProbe>90 then
      local probe=request("GET","/api/goldturm/ars")
      fixturesReady=probe and probe.fixtures and #probe.fixtures==4
      for i=1,4 do fixturesReady=fixturesReady and probe.fixtures[i]==true end
      lastProbe=now()
    end
    if not fixturesReady then return "Warte auf die Kammer und drei Podeste am Goldturm-Computer" end
    local chamber="top"
    if not peripheral.hasType(chamber,"inventory") then return "Kammer oben am Computer liefert kein Inventar" end
    -- The three different faces belong exclusively to the small Ars module.
    -- Two are local CC peripherals. The third sits directly above the ME Bridge.
    local pads={}
    for _,side in ipairs({"left","right","front","back"}) do
      if peripheral.getType(side)=="ars_nouveau:arcane_pedestal" then pads[#pads+1]=side end
    end
    if #pads~=2 then return "Warte auf zwei direkt erkannte Arcane Pedestals" end
    local inside=current(chamber)
    if inside then
      for _,kind in ipairs(kinds) do
        if inside=="ars_nouveau:"..kind.."_essence" then
          local ok=transfer(bridge.importItem,chamber,inside)
          return ok and ("Ins ME geliefert: "..kind) or ("Entnahme aus der Kammer blockiert: "..kind)
        end
      end
      if inside==gem and fs.exists(makingGem) then
        if transfer(bridge.importItem,chamber,gem) then fs.delete(makingGem); return "Source Gem ins ME geliefert" end
      end
      return "Kammer verarbeitet "..inside
    end
    if fs.exists(makingGem) then fs.delete(makingGem) end
    local held={current(pads[1]),current(pads[2]),remoteCatalyst}
    local blocked={}
    for _,kind in ipairs(kinds) do
      local v,recipe=report.essences[kind],recipes[kind]
      if v.stock==0 and v.raw<9 and not v.rawPattern then
        local available=true
        for i,item in ipairs(recipe) do
          if held[i]~=item and (amounts[item] or 0)<1 then
            available=false;blocked[#blocked+1]=item
          end
        end
        if available then
          if (amounts[gem] or 0)<1 then
            local marker=assert(fs.open(makingGem,"w"));marker.write("lapis");marker.close()
            if transfer(bridge.exportItem,chamber,lapis) then return "Source Gem aus Lapislazuli angesetzt" end
            fs.delete(makingGem)
            return "Source Gem und Lapislazuli fehlen"
          end
          for i,side in ipairs(pads) do
            if held[i]~=recipe[i] then
              if held[i] and (not isCatalyst(i,held[i]) or not transfer(bridge.importItem,side,held[i])) then
                return "Fremdes oder gesperrtes Item auf Podest "..side
              end
              if not transfer(bridge.exportItem,side,recipe[i]) then return "Podest "..side.." wartet auf "..recipe[i] end
            end
          end
          if remoteCatalyst~=recipe[3] then
            for _,r in pairs(recipes) do transfer(bridge.importItem,"@up",r[3]) end
            if not transfer(bridge.exportItem,"@up",recipe[3]) then return "Bruecken-Podest wartet auf "..recipe[3] end
            remoteCatalyst=recipe[3]
          end
          if transfer(bridge.exportItem,chamber,gem) then return "Stelle "..kind.." Essence her ("..v.raw.."/9 im ME)" end
          return "Source Gem konnte nicht in die Kammer gelegt werden"
        end
      end
    end
    return "Katalysatoren fehlen: "..table.concat(blocked,", ")
  end
  local receipt
  local function journal()
    if not fs.exists(path) then return nil end
    local f = assert(fs.open(path,"r"))
    local marker = textutils.unserialize(f.readAll())
    f.close()
    assert(type(marker) == "table" and marker.before == 2 and marker.source == 90000,
      "Auftragsjournal unlesbar; keine zweite Bestellung.")
    return marker
  end
  local function reserve()
    local f = assert(fs.open(path..".tmp","w"))
    f.write(textutils.serialize({before=2,source=90000}))
    f.close()
    fs.move(path..".tmp",path)
  end
  local function inspect()
    local report = {essences={}}
    local function waitFor(stage, detail)
      report.stage, report.detail = stage, detail
      view.goldturmArs = report
    end
    local marker = journal()
    if marker then report.before, report.sourceAtOrder = marker.before, marker.source end
    if not bridge then return waitFor("bridge","ME Bridge nicht erreichbar") end
    local amounts, craftables = {}, {}
    local items = assert(bridge.getItems(), "ME-Bestand nicht lesbar")
    for _,item in pairs(items) do
      local n = assert(tonumber(item.count or item.amount),"Bestandszahl fehlt")
      amounts[item.name] = (amounts[item.name] or 0) + n
    end
    for _,item in pairs(assert(bridge.getCraftableItems(),"ME-Muster nicht lesbar")) do craftables[item.name]=true end
    local missing = {}
    for _,kind in ipairs(kinds) do
      local block = "kubejs:"..kind.."_essence_block"
      local raw = "ars_nouveau:"..kind.."_essence"
      report.essences[kind] = {pattern=craftables[block]==true,stock=amounts[block] or 0,
        raw=amounts[raw] or 0,rawPattern=craftables[raw]==true}
      if not craftables[block] then missing[#missing+1]=kind end
    end
    report.stock = amounts[alloy] or 0
    report.materials={}
    for _,item in ipairs(reagents) do report.materials[item]=amounts[item] or 0 end
    for _,item in ipairs({gem,lapis,"ars_nouveau:arcane_pedestal","ars_nouveau:imbuement_chamber"}) do
      report.materials[item]=amounts[item] or 0
    end
    for _,recipe in pairs(recipes) do
      for _,item in ipairs(recipe) do report.materials[item]=amounts[item] or 0 end
    end
    if marker then
      if report.stock >= 3 then return waitFor("received","ME-Bestand von 2 auf mindestens 3 gestiegen") end
      if receipt and receipt.isCraftingStarted() then report.accepted=true end
      if receipt and (receipt.hasErrorOccurred() or receipt.isCalculationNotSuccessful() or receipt.isCanceled())
          and not receipt.isCraftingStarted() then
        local why = receipt.getDebugMessage()
        -- The bridge positively rejected the calculation before it could start.
        fs.delete(path)
        receipt=nil
        return waitFor("rejected",tostring(why or "AE2 hat die Berechnung abgelehnt"))
      end
      return waitFor("awaiting","Auftrag vorgemerkt; Wareneingang ausstehend")
    end
    if report.stock~=2 then return waitFor("baseline","Test erwartet genau zwei vorhandene Legierungsbloecke") end
    if #missing>0 then return waitFor("patterns","Fehlende Blockmuster: "..table.concat(missing,", ")) end
    if not craftables[alloy] then return waitFor("patterns","Legierungsmuster fehlt") end
    if not plan or not plan.goldturmArs or plan.options.paused or now()-planReceivedAt>=120 then
      return waitFor("paused","Warte auf aktuellen Auftrag vom Campus")
    end
    -- Make each physical essence block as soon as its nine essences arrive.
    -- Its ingredients can only supply one block; an in-flight calculation must
    -- finish before submitting another request for that kind.
    for _,kind in ipairs(kinds) do
      local v=report.essences[kind]
      local job=blockOrders[kind]
      if v.stock>0 then
        blockOrders[kind]=nil
      elseif job then
        if job.hasErrorOccurred() or job.isCalculationNotSuccessful() or job.isCanceled() then
          blockOrders[kind]=nil
          return waitFor("blockcraft",kind..": "..tostring(job.getDebugMessage() or "Auftrag abgewiesen"))
        end
        if job.isDone() then blockOrders[kind]=nil end
      elseif v.raw>=9 then
        local id="kubejs:"..kind.."_essence_block"
        local handle,why=bridge.craftItem({name=id,count=1})
        if not handle then return waitFor("blockcraft",kind..": "..tostring(why)) end
        blockOrders[kind]=handle
        return waitFor("blockcraft",kind.." Essence Block aus neun Essenzen angefordert")
      end
    end
    for _,kind in ipairs(kinds) do
      local v=report.essences[kind]
      if v.stock==0 and not v.rawPattern then
        if not blockOrders[kind] and v.raw<9 then return waitFor("ingredients",imbue(report,amounts)) end
        return waitFor("blockcraft","Warte auf Wareneingang: "..kind.." Essence Block")
      end
    end
    local jars, err = request("GET","/api/goldturm/ars")
    if not jars or not jars.recent or jars.total~=90000 then
      return waitFor("source",err or "Warte auf neun volle, frisch gespeicherte Jars")
    end
    for _,cpu in pairs(assert(bridge.getCraftingCPUs(),"Crafting-CPUs nicht lesbar")) do
      if cpu.isBusy then
        local resource=cpu.craftingJob and cpu.craftingJob.resource
        if not resource or not resource.name or resource.name==alloy then
          return waitFor("cpu","Laufenden oder unbekannten ME-Auftrag erst abschliessen")
        end
      end
    end
    reserve()
    report.before,report.sourceAtOrder=2,90000
    local why
    receipt,why = bridge.craftItem({name=alloy,count=1})
    if not receipt then
      fs.delete(path)
      return waitFor("rejected",tostring(why or "Kein Craftingauftrag angenommen"))
    end
    waitFor("submitted","Ein Block bei 90.000 Source angefordert")
  end
  while true do
    local ok,err = pcall(inspect)
    if not ok then view.goldturmArs={stage="error",detail=tostring(err)} end
    sleep(view.goldturmArs.stage=="ingredients" and 15 or 45)
  end
end
