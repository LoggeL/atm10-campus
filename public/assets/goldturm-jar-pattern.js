// One operator request, one real blank pattern, one free slot in the tower matrix.
;(function () {
  var requestFile = 'kubejs/config/goldturm-jar-request.json'
  var resultFile = 'kubejs/config/goldturm-jar-result.json'
  var ticks = 0, done = false

  function install(level) {
    var Pos = Java.loadClass('net.minecraft.core.BlockPos')
    var Registry = Java.loadClass('net.minecraft.core.registries.BuiltInRegistries')
    var Id = Java.loadClass('net.minecraft.resources.ResourceLocation')
    var Stack = Java.loadClass('net.minecraft.world.item.ItemStack')
    var List = Java.loadClass('java.util.ArrayList')
    var Input = Java.loadClass('net.minecraft.world.item.crafting.CraftingInput')
    var Type = Java.loadClass('net.minecraft.world.item.crafting.RecipeType')
    var Keys = Java.loadClass('appeng.api.stacks.AEItemKey')
    var Action = Java.loadClass('appeng.api.config.Actionable')
    var Patterns = Java.loadClass('appeng.api.crafting.PatternDetailsHelper')
    var Matrix = Java.loadClass('com.glodblock.github.extendedae.common.tileentities.matrix.TileAssemblerMatrixPattern')

    function item(id) {
      var name = Id.parse(id)
      if (!Registry.ITEM.containsKey(name)) throw Error('Unbekanntes Item ' + id)
      return Registry.ITEM.get(name)
    }
    function key(i) { return Keys['of(net.minecraft.world.level.ItemLike)'](i) }
    var bridgePos = new Pos(48, 64, 87)
    if (!level.hasChunkAt(bridgePos) ||
        String(Registry.BLOCK.getKey(level.getBlockState(bridgePos).getBlock())) !== 'advancedperipherals:me_bridge')
      throw Error('ME Bridge am Goldturm fehlt oder Chunk ist entladen')
    var bridge = level.getBlockEntity(bridgePos)
    var node = bridge.getGridNode()
    if (!node || !node.isActive()) throw Error('ME Bridge am Goldturm offline')
    var grid = node.getGrid(), crafting = grid.getCraftingService()
    var jar = item('ars_nouveau:source_jar')
    if (crafting.isCraftable(key(jar))) return 'Source Jar bereits im selben ME craftbar'
    var slab = item('ars_nouveau:archwood_slab'), glass = item('minecraft:glass')
    var ingredients = [slab, slab, slab, glass, null, glass, slab, slab, slab]
    var stacks = [], list = new List()
    for (var n = 0; n < ingredients.length; n++) {
      var stack = ingredients[n] ? new Stack(ingredients[n]) : Stack.EMPTY
      stacks.push(stack); list.add(stack)
    }
    var input = Input.of(3, 3, list)
    var recipe = level.getRecipeManager().getRecipeFor(Type.CRAFTING, input, level)
    if (!recipe.isPresent()) throw Error('Dieses Source-Jar-Rezept fehlt im Server-Modpack')
    var holder = recipe.get(), output = holder.value().assemble(input, level.registryAccess())
    if (!output.is(jar) || output.getCount() !== 1) throw Error('Rezept ergibt kein einzelnes Source Jar')
    var encoded = Patterns.encodeCraftingPattern(holder, stacks, output, false, false)
    var details = Patterns['decodePattern(net.minecraft.world.item.ItemStack,net.minecraft.world.level.Level)'](encoded, level)
    if (!details || !details.getPrimaryOutput().what().equals(key(jar))) throw Error('AE2 kann das Muster nicht lesen')

    var dest = null, slot = -1, where = ''
    for (var y = 104; y <= 108; y++) for (var z = 37; z <= 41; z++) for (var x = 71; x <= 75; x++) {
      var pos = new Pos(x, y, z)
      if (!level.hasChunkAt(pos)) continue
      var tile = level.getBlockEntity(pos)
      if (!(tile instanceof Matrix) || !tile.isFormed() || !tile.getMainNode().isActive() ||
          !grid.equals(tile.getGrid())) continue
      var inv = tile.getPatternInventory()
      for (var i = 0; i < inv.size(); i++) {
        var current = inv.getStackInSlot(i)
        if (!current.isEmpty() && Stack.isSameItemSameComponents(current, encoded))
          return 'Muster bereits in der Matrix bei ' + x + '/' + y + '/' + z + ', Slot ' + (i+1)
        if (!dest && current.isEmpty() && inv.insertItem(i, encoded, true).isEmpty()) {
          dest = inv; slot = i; where = x + '/' + y + '/' + z
        }
      }
    }
    if (!dest) throw Error('Kein freier Musterslot in der aktiven Turm-Matrix im selben ME')
    var blank = key(item('ae2:blank_pattern')), storage = grid.getStorageService().getInventory()
    if (Number(storage.extract(blank, 1, Action.SIMULATE, bridge)) !== 1 ||
        Number(storage.extract(blank, 1, Action.MODULATE, bridge)) !== 1)
      throw Error('Ein Blank Pattern wird im ME benoetigt')
    // Everything between extraction and readback runs in the same server tick.
    var problem = ''
    try { dest.insertItem(slot, encoded, false) } catch (e) { problem = String(e) }
    var actual = dest.getStackInSlot(slot)
    if (!Stack.isSameItemSameComponents(actual, encoded)) {
      if (Number(storage.insert(blank, 1, Action.MODULATE, bridge)) !== 1)
        throw Error('Matrix hat das Muster abgelehnt und das ME den Rohling nicht zurueckgenommen: ' + where)
      throw Error('Matrix hat das Muster abgelehnt; Rohling zurueck im ME. ' + problem)
    }
    return 'Source-Jar-Muster eingesetzt und gelesen: Matrix ' + where + ', Slot ' + (slot+1)
  }

  ServerEvents.tick(function (event) {
    if (done || ++ticks % 20 !== 0) return
    var req = JsonIO.read(requestFile)
    if (!req || !/^[a-f0-9]{32}$/.test(String(req.run)) ||
        !(Number(req.until) >= Date.now() && Number(req.until) <= Date.now()+180000)) { done = true; return }
    var old = JsonIO.read(resultFile)
    done = true
    if (old && String(old.run) === String(req.run)) return
    try {
      var message = install(event.server.overworld())
      JsonIO.write(resultFile, {run:String(req.run), ok:true, message:message})
    } catch (e) {
      JsonIO.write(resultFile, {run:String(req.run), ok:false, message:String(e)})
    }
  })
})()
