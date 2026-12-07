-- One survival craft on computer 95. The journal is independent of cannon assignments.
local function goldArsWorker()
  local path = "/.campus-goldturm-ars-v1"
  local alloy = "allthemodium:unobtainium_allthemodium_alloy_block"
  local kinds = {"air", "earth", "fire", "water"}
  local recipes = {
    air={"minecraft:feather","ars_nouveau:wilden_wing","minecraft:arrow"},
    earth={"minecraft:iron_ingot","minecraft:wheat_seeds","minecraft:dirt"},
    fire={"minecraft:flint_and_steel","minecraft:torch","minecraft:gunpowder"},
    water={"minecraft:water_bucket","minecraft:snow_block","minecraft:kelp"},
    abjuration={"minecraft:milk_bucket","minecraft:sugar","minecraft:fermented_spider_eye"}
  }
  local gem, lapis = "ars_nouveau:source_gem", "minecraft:lapis_lazuli"
  local reagents = {"ars_nouveau:source_gem_block","allthemodium:piglich_heart_block",
    "allthemodium:allthemodium_block","allthemodium:unobtainium_block"}
  local blockOrders = {}
  local makingGem=path..".lapis"
  local remoteCatalyst, remoteKnownEmpty, lastProbe, fixturesReady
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
  -- A real processing pattern places one lapis and its specific pedestal
  -- catalyst in the barrel beneath this computer. The first local pedestal
  -- holds that physical ticket until the finished essence has gone into AE2.
  local ticket=path..".request"
  local preparing=path..".prepare"
  local loaded=ticket..".loaded"
  local finishing=ticket..".return"
  local abjurationReceipt=path..".abjuration-delivered"
  local abjurationDirect=path..".abjuration-direct"
  local batchFile=path..".stars17"
  local function contentsOf(file)
    if not fs.exists(file) then return nil end
    local f=assert(fs.open(file,"r"));local value=f.readAll();f.close();return value
  end
  local function batchDelivered()
    local n=0
    while n<17 and fs.exists(batchFile.."."..(n+1)) do n=n+1 end
    return n
  end
  local ingredientJobs={}
  local function mark(file,body)
    local f=assert(fs.open(file..".tmp","w")); f.write(body or "1"); f.close()
    fs.move(file..".tmp",file)
  end
  local function readTicket(file)
    local f=assert(fs.open(file or ticket,"r")); local k=f.readAll(); f.close()
    assert(recipes[k] or (k=="source_gem" and (not file or file==ticket)),"Unbekannter Kammerauftrag"); return k
  end
  local function localPads()
    local p={}
    for _,side in ipairs({"left","right","front","back"}) do
      if peripheral.getType(side)=="ars_nouveau:arcane_pedestal" then p[#p+1]=side end
    end
    return p
  end
  local function clearPad(side)
    local id=current(side)
    if not id then return true end
    local looseCable=plan and plan.goldAbjuration and id=="ae2:fluix_glass_cable"
    if not (looseCable or isCatalyst(1,id) or isCatalyst(2,id) or isCatalyst(3,id)) then return false end
    return transfer(bridge.importItem,side,id)
  end
  local function remotePad(item)
    if item and remoteCatalyst==item then return true end
    if not item and remoteKnownEmpty and not remoteCatalyst then return true end
    local reclaimed={}
    for _,r in pairs(recipes) do
      for i=2,3 do
        if not reclaimed[r[i]] then transfer(bridge.importItem,"@up",r[i]); reclaimed[r[i]]=true end
      end
    end
    remoteCatalyst=nil; remoteKnownEmpty=not item
    if not item then return true end
    if not transfer(bridge.exportItem,"@up",item) then return false end
    remoteCatalyst=item; return true
  end
  local function serveOrder(amounts,craftables)
    local active=fs.exists(ticket)
    if peripheral.getType("bottom")~="minecraft:barrel" then
      if active then return "Auftragsfass am Goldturm fehlt" end
      return
    end
    local pads=localPads()
    if #pads~=2 or not peripheral.hasType("top","inventory") then return "Kammer oder Podeste fehlen" end
    local slots, counts={}, {}
    local contents=peripheral.call("bottom","list")
    if type(contents)~="table" then return "Warte auf das geladene Auftragsfass" end
    for slot,it in pairs(contents) do
      slots[it.name]=slot
      counts[it.name]=(counts[it.name] or 0)+(it.count or 1)
    end
    local inside=current("top")
    local kind
    local direct=contentsOf(abjurationDirect)
    local batchSize=tonumber(contentsOf(batchFile))
    if plan.goldStarBatch and amounts and not batchSize then
      local stars=(amounts["allthetweaks:atm_star"] or 0)+9*(amounts["allthetweaks:atm_star_block"] or 0)
      batchSize=math.max(0,math.min(17,18-stars)-(amounts["allthetweaks:withers_compass"] or 0)-
        (amounts["ars_nouveau:glyph_wither"] or 0)-(amounts["ars_nouveau:abjuration_essence"] or 0))
      mark(batchFile,tostring(batchSize))
    end
    local nextBatch=plan.goldStarBatch and batchSize and batchDelivered()+1
    local pendingBatch=nextBatch and nextBatch<=batchSize
    local single=plan.goldAbjuration and not fs.exists(abjurationReceipt)
    -- A previously emptied chamber may still have a barrel ticket for a lapis
    -- that was already sent. Preserve that ticket and never send a second lapis.
    local emptyOldTicket=active and not inside and fs.exists(loaded) and not fs.exists(finishing)
    if (slots[gem] or single or pendingBatch) and amounts and (not active or emptyOldTicket) and not direct and
        not fs.exists(preparing) and not fs.exists(makingGem) and not inside and not slots[recipes.abjuration[3]] then
      local shortage
      for _,id in ipairs(recipes.abjuration) do
        if (amounts[id] or 0)<1 then
          local job=ingredientJobs[id]
          if job and (job.hasErrorOccurred() or job.isCalculationNotSuccessful() or job.isCanceled()) then
            shortage="Abjuration: "..id.." - "..tostring(job.getDebugMessage() or "ME-Berechnung abgelehnt")
          elseif craftables[id] and not job then
            ingredientJobs[id]=bridge.craftItem({name=id,count=1})
          end
          shortage=shortage or ("Abjuration: "..(ingredientJobs[id] and "ME-Zutat angefordert: " or "Zutat fehlt: ")..id)
          break
        end
      end
      if shortage then
        if emptyOldTicket or not next(contents) then return shortage end
      elseif slots[gem] or (amounts[gem] or 0)>0 or (pendingBatch and (amounts[lapis] or 0)>0) then
        if not clearPad(pads[1]) or not clearPad(pads[2]) or not remotePad(nil) then return "Abjuration: Podest belegt" end
        direct=slots[gem] and "provider" or (single and "1" or ("star:"..nextBatch))
        fs.delete(abjurationDirect..".loaded"); fs.delete(abjurationDirect..".return")
        mark(abjurationDirect,direct)
      elseif not active and not next(contents) then
        mark(preparing,"abjuration")
      end
    end
    local jobLoaded=direct and (abjurationDirect..".loaded") or loaded
    local jobFinishing=direct and (abjurationDirect..".return") or finishing
    if fs.exists(preparing) then
      local k=readTicket(preparing)
      local marker=recipes[k][3]
      if not slots[marker] and not transfer(bridge.exportItem,"bottom",marker) then return "Auftragszutat fehlt: "..marker end
      if not slots[lapis] and not transfer(bridge.exportItem,"bottom",lapis) then return "Lapislazuli fuer den Essenzauftrag fehlt" end
      fs.delete(preparing)
      return "Auftrag im Fass bereit: "..k
    end
    if direct then kind="abjuration"
    elseif active then kind=readTicket()
    elseif not inside and not fs.exists(makingGem) and slots[lapis] then
      for _,k in ipairs(kinds) do if slots[recipes[k][3]] then kind=k; break end end
      if not kind and slots[recipes.abjuration[3]] then kind="abjuration" end
      -- During the tower build the pedestals need standalone gems. Keep one
      -- lapis per queued essence marker, even when inputs occupy several stacks.
      if kind and plan.blueprint and plan.blueprint.id=="46B_AE2_Turm_Y168_Parallele_Essenzen" then
        local reserved=0
        for _,k in ipairs(kinds) do reserved=reserved+(counts[recipes[k][3]] or 0) end
        if counts[lapis]>reserved then kind="source_gem" end
      end
      kind=kind or "source_gem"
      if not clearPad(pads[1]) then return "Belegtes Auftragspodest pruefen" end
      if fs.exists(loaded) then fs.delete(loaded) end
      if fs.exists(finishing) then fs.delete(finishing) end
      mark(ticket,kind)
    else return end
    local recipe=recipes[kind]
    local marker=recipe and recipe[3]
    local raw=recipe and ("ars_nouveau:"..kind.."_essence") or gem
    local function fillRecipe()
      local first=current(pads[1])
      if first~=marker then
        local placed=false
        if not first then
          if direct then placed=transfer(bridge.exportItem,pads[1],marker)
          elseif slots[marker] then placed=peripheral.call("bottom","pushItems",pads[1],slots[marker],1)==1 end
        end
        if not placed then return "Auftragsmarker fehlt: "..marker end
      end
      if current(pads[2])~=recipe[1] then
        if not clearPad(pads[2]) or not transfer(bridge.exportItem,pads[2],recipe[1]) then return "Katalysator fehlt: "..recipe[1] end
      end
      if not remotePad(recipe[2]) then return "Katalysator fehlt: "..recipe[2] end
    end
    if fs.exists(jobFinishing) then
      if inside==raw then
        if not transfer(bridge.importItem,"top",raw) then return "Rueckgabe an AE2 wartet: "..kind end
      elseif inside then return "Unerwartetes Item bei der Auftragsrueckgabe" end
      if current(pads[1]) and (current(pads[1])~=marker or not clearPad(pads[1])) then return "Auftragsmarker belegt" end
      if not clearPad(pads[2]) or not remotePad(nil) then return "Katalysatorrueckgabe wartet" end
      if kind=="abjuration" then
        local n=direct and direct:match("^star:(%d+)$")
        if n then
          local receiptFile=batchFile.."."..n
          if not fs.exists(receiptFile) then mark(receiptFile) end
        elseif direct~="provider" and plan.goldAbjuration and not fs.exists(abjurationReceipt) then mark(abjurationReceipt) end
      end
      if direct then
        fs.delete(abjurationDirect)
        fs.delete(jobLoaded); fs.delete(jobFinishing)
      else
        fs.delete(ticket); fs.delete(loaded); fs.delete(finishing)
      end
      return "Einzelauftrag ins ME geliefert: "..kind
    end
    -- Ars compares the complete pedestal list. Lapis needs zero items and
    -- the Source Gem needs exactly three, so stage these recipes separately.
    if direct and not inside then
      if fs.exists(jobLoaded) then return "Abjuration: Kammer nach Einwurf leer" end
      if direct~="provider" and (amounts[gem] or 0)==0 then
        if not transfer(bridge.exportItem,"top",lapis) then return "Lapislazuli fuer die Kammer fehlt" end
        mark(jobLoaded)
        return "Abjuration: Source Gem aus Lapislazuli"
      end
      -- ImbuementTile.canPlaceItem accepts a Source Gem only when the
      -- three placed catalysts already match a recipe.
      local missing=fillRecipe()
      if missing then return missing end
      if direct=="provider" then
        if not slots[gem] or peripheral.call("bottom","pushItems","top",slots[gem],1)~=1 then return "Abjuration: Source Gem im Auftragsfass wartet" end
      elseif not transfer(bridge.exportItem,"top",gem) then return "Abjuration: Source Gem wartet auf die Kammer" end
      mark(jobLoaded)
      return "Abjuration: Source Gem in die Kammer gelegt"
    end
    if direct and inside==lapis then return "Abjuration: Kammer wandelt Lapislazuli um" end
    if not inside or inside==lapis then
      local first=current(pads[1])
      if first and first==marker then
        if peripheral.call("bottom","pullItems",pads[1],1,1)~=1 then return "Auftragsmarker wartet auf freien Fassplatz" end
      elseif first and not clearPad(pads[1]) then return "Auftragspodest belegt" end
      if not clearPad(pads[2]) or not remotePad(nil) then return "Podeste fuer Source Gem raeumen" end
      if not inside then
        if fs.exists(loaded) then return "Auftragskammer nach Lapis-Einwurf leer; Inhalt pruefen" end
        if not slots[lapis] then return "Lapis im Auftragsfass fehlt" end
        if peripheral.call("bottom","pushItems","top",slots[lapis],1)~=1 then return "Kammer nimmt Lapis noch nicht an" end
      end
      if not fs.exists(loaded) then mark(loaded) end
      return "Source Gem aus bestelltem Lapislazuli: "..kind
    end
    if inside==raw then mark(jobFinishing); return "Kammerauftrag fertig: "..kind end
    if inside==gem and recipe then
      local missing=fillRecipe()
      if missing then return missing end
      return "Stelle bestellte "..kind.." Essence aus Source Gem her"
    end
    return "Bestellte Essenz: Kammerinhalt pruefen"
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
    local pads=localPads()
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
    -- Commission the installed processing line with the same two physical
    -- inputs that its provider supplies. A customer delivery takes priority.
    if peripheral.getType("bottom")=="minecraft:barrel" then
      local contents=peripheral.call("bottom","list")
      if type(contents)~="table" then return "Warte auf das geladene Auftragsfass" end
      if next(contents) then return "Warte auf vollstaendige Zutaten im Auftragsfass" end
      for _,kind in ipairs(kinds) do
        local v=report.essences[kind]
        if v.stock==0 and v.raw<9 then
          if not clearPad(pads[1]) or not clearPad(pads[2]) or not remotePad(nil) then
            return "Katalysatoren am Ende des vorherigen Kammerdurchlaufs belegt"
          end
          mark(preparing,kind)
          return serveOrder()
        end
      end
    end
    local blocked={}
    for _,kind in ipairs(kinds) do
      local v,recipe=report.essences[kind],recipes[kind]
      if v.stock==0 and v.raw<9 then
        local available=true
        for i,item in ipairs(recipe) do
          if held[i]~=item and (amounts[item] or 0)<1 then
            available=false;blocked[#blocked+1]=item
          end
        end
        if available then
          if (amounts[gem] or 0)<1 then
            if not clearPad(pads[1]) or not clearPad(pads[2]) or not remotePad(nil) then return "Podeste fuer Source Gem raeumen" end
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
    report.abjuration={stock=amounts["ars_nouveau:abjuration_essence"] or 0,delivered=fs.exists(abjurationReceipt),
      batch=tonumber(contentsOf(batchFile)),completed=batchDelivered(),pattern=craftables["ars_nouveau:abjuration_essence"]==true,
      glyphs=amounts["ars_nouveau:glyph_wither"] or 0,skulls=amounts["minecraft:wither_skeleton_skull"] or 0,
      glyphPattern=craftables["ars_nouveau:glyph_wither"]==true,
      eyeCraftable=craftables["minecraft:fermented_spider_eye"]==true,spiderEyes=amounts["minecraft:spider_eye"] or 0,
      mushrooms=amounts["minecraft:brown_mushroom"] or 0}
    report.materials={}
    for _,item in ipairs(reagents) do report.materials[item]=amounts[item] or 0 end
    for _,item in ipairs({gem,lapis,"ars_nouveau:arcane_pedestal","ars_nouveau:imbuement_chamber",
        "ae2:blank_pattern","ars_nouveau:archwood_slab","minecraft:glass","ars_nouveau:source_jar"}) do
      report.materials[item]=amounts[item] or 0
    end
    for _,recipe in pairs(recipes) do
      for _,item in ipairs(recipe) do report.materials[item]=amounts[item] or 0 end
    end
    if plan and plan.goldturmArs and not plan.options.paused and now()-planReceivedAt<120 then
      local status=serveOrder(amounts,craftables)
      if status then return waitFor("essence_order",status) end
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
      if v.stock==0 then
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
    local stage=view.goldturmArs.stage
    sleep(stage=="essence_order" and 3 or stage=="ingredients" and 15 or 45)
  end
end
