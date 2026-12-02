-- One survival craft on computer 95. The journal is independent of cannon assignments.
local function goldArsWorker()
  local path = "/.campus-goldturm-ars-v1"
  local alloy = "allthemodium:unobtainium_allthemodium_alloy_block"
  local kinds = {"air", "earth", "fire", "water"}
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
    view.goldturmArs = report
    local function waitFor(stage, detail)
      report.stage, report.detail = stage, detail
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
    for _,kind in ipairs(kinds) do
      local v=report.essences[kind]
      if v.stock==0 and v.raw<9 and not v.rawPattern then
        return waitFor("ingredients","Es fehlen Essenzen oder das Imbuement-Muster: "..kind)
      end
    end
    if not plan or not plan.goldturmArs or plan.options.paused or now()-planReceivedAt>=120 then
      return waitFor("paused","Warte auf aktuellen Auftrag vom Campus")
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
    sleep(45)
  end
end
