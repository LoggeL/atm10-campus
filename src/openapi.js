// Hand-written OpenAPI description for agents. Keep in sync with server.js routes.
export function openapi(baseUrl) {
  const json = schema => ({ content: { 'application/json': { schema } } });
  const id = { name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: 'Bauplan-ID = Dateiname ohne .nbt, z. B. 01_Technikhof_P01' };
  const cannonName = { name: 'name', in: 'path', required: true, schema: { type: 'string' } };
  const ok = { 200: { description: 'OK' } };
  return {
    openapi: '3.1.0',
    info: {
      title: 'ATM10 Campus API', version: '1',
      description: [
        'Baupläne (Create/Vanilla-Structure-NBT) mit Versionen, Live-Bestand aus der ATM10-Welt und Konfliktanalyse.',
        'Auth: `Authorization: Bearer atc_…` (Token unter /app → Agent-Zugang). Lese-Tokens dürfen nur GET. Station-Tokens (für CC-Computer an den Schematicannons) dürfen lesen und ME-Bestand/Kanonen-Status melden.',
        'Workflow für Agents: 1) GET /api/status lesen, 2) Bauplan ansehen (GET …/layers als Text, …/blocks als JSON, /api/world/blocks für den echten Bestand), 3) Änderungen als Operationen an POST …/edits schicken – erst mit dryRun:true prüfen, dann mit baseVersion speichern. Alternativ ganze NBT mit baseVersion hochladen. Antwort 409 = jemand anderes war schneller → neu laden, zusammenführen, erneut senden.',
        'Koordinaten sind Weltkoordinaten; `origin` ist die Ecke mit den kleinsten x/y/z des Bauplans. `minecraft:air` im NBT = abreißen, `minecraft:structure_void` = Bestand nicht anfassen.',
      ].join('\n\n'),
    },
    servers: [{ url: baseUrl }],
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
      schemas: {
        EditOp: {
          type: 'object', required: ['op'],
          description: [
            'set {pos, block, properties?} · setMany {blocks:[{pos, block, properties?}]}',
            'fill {from, to, block, properties?, mode: all|hollow|outline|keep|replace, match? (Glob, z. B. "minecraft:*_planks")}',
            'replace {match, block, from?, to?, keepProperties?} · clear {from, to} → Luft = abreißen · void {from, to} → Bestand nicht anfassen',
            'copy {from, to, dest, includeVoid?}. Blöcke als "namespace:name", properties z. B. {"facing":"north"}.',
          ].join('\n'),
          properties: {
            op: { type: 'string', enum: ['set', 'setMany', 'fill', 'replace', 'clear', 'void', 'copy'] },
            pos: { type: 'array', items: { type: 'integer' } }, from: { type: 'array', items: { type: 'integer' } }, to: { type: 'array', items: { type: 'integer' } }, dest: { type: 'array', items: { type: 'integer' } },
            block: { type: 'string', example: 'minecraft:stone_bricks' }, properties: { type: 'object', additionalProperties: { type: 'string' } },
            mode: { type: 'string' }, match: { type: 'string' }, keepProperties: { type: 'boolean' }, includeVoid: { type: 'boolean' },
            blocks: { type: 'array', items: { type: 'object' } },
          },
        },
      },
    },
    security: [{ bearer: [] }],
    paths: {
      '/api/projects/erebor/mobschutz': {
        get:{summary:'Veröffentlichte Mega-Torch-Schematics, Platzierungen und Abdeckung.',responses:ok},
        put:{summary:'Spawnschutz gegen gespeicherte Welt und Architektur prüfen und als separates Paket veröffentlichen. Bei HTTP 202 denselben dryRun wiederholen.',
          requestBody:json({type:'object',required:['projectVersion','baseVersion','dryRun'],properties:{projectVersion:{type:'integer'},baseVersion:{type:'integer'},dryRun:{type:'boolean'},preview:{type:'string'}}}),responses:{...ok,202:{description:'Weltprüfung läuft'},409:{description:'Versionsstand oder Vorprüfung abweichend'}}}
      },
      '/api/projects/erebor/landschaft': {
        get:{summary:'Landschaftsentwurf der aktuellen Erebor-Version mit bestehendem und vorgeschlagenem Gipfelprofil',responses:ok},
        put:{summary:'Entwurf unabhängig von der laufenden Baufolge prüfen oder speichern. Erwartet projectVersion, baseVersion des Entwurfs, dryRun und draft.',responses:ok}
      },
      '/api/projects/erebor/planfolge/setzlingswechsel.pyz': {
        get:{summary:'Homebox-Sammelwechsel für laufende Laubpläne mit veröffentlichter Setzlingsfassung herunterladen. Lesezugriff. Der Download ändert die Welt erst bei Ausführung durch den Serverbetreiber.',responses:{200:{description:'Python-ZIP-Anwendung mit den bestätigten Kanonen. X-Erebor-Plans nennt ihre Anzahl.'},409:{description:'Keine passenden Altpläne oder keine aktuelle Baufolge.'}}}
      },
      '/api/projects/erebor/planfolge/setzlingswechsel/pruefung/{slot}': {
        get:{summary:'Liest die Zuordnung und prüft die veröffentlichte Setzlingsfassung gegen die gespeicherte Erebor-Welt, während der Altplan eingelegt ist.',parameters:[{name:'slot',in:'path',required:true,schema:{type:'string',example:'K01C'}}],responses:{...ok,409:{description:'Aktuelle Zuordnung fehlt oder hat gewechselt.'},429:{description:'Andere Weltprüfung läuft.'}}}
      },
      '/api/projects/erebor/connecting-auftrag': {
        get:{summary:'Bestellstatus und AE2-Bestätigungen für die vier Erebor-Connecting-Blöcke.',responses:ok},
        post:{summary:'Einmalauftrag über die ME Bridge an K02 starten. Admin-Sitzung mit CSRF-Header erforderlich.',
          requestBody:{required:true,content:{'application/json':{schema:{type:'object',required:['attempt'],properties:{attempt:{type:'integer',minimum:0}}}}}},responses:ok},
      },
      '/api/projects/erebor/cannon-sites/materialpuffer': {
        get:{summary:'Stein- und Schießpulverpuffer für K01 bis K37 lesen. Erfordert erebor_supply oder eine Admin-Sitzung.',responses:ok},
        post:{summary:'Erebor-Materialpuffer speichern und prüfen. Erfordert erebor_supply oder eine Admin-Sitzung.',
          description:'Ohne sites gilt die Auswahl für alle 37 Standorte. Bei einem JSON-Objekt bleiben ausgelassene Pufferwerte erhalten. Ohne Request-Body gilt die Voreinstellung 16 Stacks und 64 Schießpulver.',
          requestBody:json({type:'object',additionalProperties:false,anyOf:[{required:['bufferStacks']},{required:['gunpowder']}],
            properties:{sites:{type:'array',minItems:1,maxItems:37,uniqueItems:true,items:{type:'string',pattern:'^K(0[1-9]|[12][0-9]|3[0-7])$'}},
              bufferStacks:{type:'integer',minimum:1,maximum:64},gunpowder:{type:'integer',minimum:0,maximum:64}}}),responses:ok}
      },
      '/api/projects': { get: { summary: 'Bauprojekte auflisten: Masterpläne und bestehende Anlagen mit verknüpften Bauplänen', responses: ok } },
      '/api/projects/{id}/architecture': {get:{summary:'Veröffentlichte Erebor-Architekturpakete mit einzelnen BAU-/AUSHUB-Dateien, Koordinaten, Kanonenstandort, Materialien und Bestandsaussparungen. Kein Nachweis eines Weltbaus.',parameters:[id],responses:ok}},
      '/api/projects/{id}/architecture/manifest': {get:{summary:'Vollständige Paketliste der blockgenauen Architekturrevision. Welt-Schutz-Aussparungen werden beim Vorbereiten berechnet.',parameters:[id],responses:ok}},
      '/api/projects/{id}/architecture/prepare': {post:{summary:'Architekturpaket auf dem Server erzeugen: zuerst dryRun:true mit baseVersion und package (z.B. E02_001), dann dryRun:false mit derselben baseVersion/package und zurückgegebenem preview. Prüft gespeicherte Welt, erhält Maschinen/Kabel und lässt unbekannten Aushub aus. Speichert unveränderliches ZIP; kein Weltbau.',parameters:[id],requestBody:{required:true,content:{'application/json':{schema:{type:'object',required:['baseVersion','dryRun','package'],properties:{baseVersion:{type:'integer'},dryRun:{type:'boolean'},package:{type:'string'},preview:{type:'string'}}}}}},responses:{...ok,409:{description:'Version, Weltstand oder Vorschau inzwischen geändert'},429:{description:'Architekturexport läuft'}}}},
      '/api/projects/{id}/architecture/preview': {get:{summary:'Oberflächennetz der tatsächlichen Entwurfsblöcke eines Bauteils, vor Welt-Schutz-Aussparungen. Treppen/Slabs als Rasterzellen; optional Dach/Vorderwand ausgeblendet.',parameters:[id,{name:'zone',in:'query',required:true,schema:{type:'string'}},{name:'cut',in:'query',schema:{type:'string',enum:['0','1']}}],responses:ok}},
      '/api/projects/{id}/architecture/{package}.zip': {get:{summary:'Unveränderliches Architekturpaket mit NBTs, Anleitung, Materialien und Koordinaten.',parameters:[id,{name:'package',in:'path',required:true,schema:{type:'string'}},{name:'version',in:'query',required:true,schema:{type:'integer'}},{name:'revision',in:'query',required:true,schema:{type:'integer'}}],responses:ok}},
      '/api/projects/{id}/architecture/{package}/{file}.nbt': {get:{summary:'Einzelne authentifizierte Architektur-Schematic aus einem veröffentlichten Paket; SHA256 und Weltanker im Header.',parameters:[id,{name:'package',in:'path',required:true,schema:{type:'string'}},{name:'file',in:'path',required:true,schema:{type:'string'}},{name:'version',in:'query',required:true,schema:{type:'integer'}},{name:'revision',in:'query',required:true,schema:{type:'integer'}}],responses:ok}},
      '/api/projects/{id}/cannon-sites/status': {get:{summary:'Gespeicherte Aufstell- und Betriebsstatus aller Kanonenplätze',parameters:[{...id,description:'Projekt-ID'}],responses:ok}},
      '/api/projects/erebor/cannon-sites/installer.zip': {get:{summary:'Serverinstallation für die 37 Erebor-Computer samt Funkzuordnung',responses:ok}},
      '/api/projects/erebor/cannon-sites/wireless': {get:{summary:'Gespeicherte Funkkopplungen der sechs geplanten Hubs und 37 Connectoren',responses:ok}},
      '/api/projects/{id}/cannon-sites/{site}/status': {put:{summary:'Status eines Kanonenplatzes speichern',parameters:[{...id,description:'Projekt-ID'},{name:'site',in:'path',required:true,schema:{type:'string'}}],
        requestBody:json({type:'object',required:['projectVersion','baseVersion','placed','ready'],properties:{projectVersion:{type:'integer'},baseVersion:{type:'integer',minimum:0},placed:{type:'boolean'},ready:{type:'boolean',description:'Setzt placed=true voraus'},dryRun:{type:'boolean'}}}),
        responses:{...ok,400:{description:'Ungültiger Status'},404:{description:'Unbekannter Platz'},409:{description:'Plan oder Status zwischenzeitlich geändert'}}}},
      '/api/projects/{id}': {
        get: { summary: 'Vollständigen Masterplan mit Version lesen', parameters: [{ ...id, description: 'Projekt-ID, z. B. erebor' }], responses: { ...ok, 404: { description: 'Unbekanntes Projekt' } } },
        put: { summary: 'Masterplan speichern: erst dryRun, danach mit baseVersion. Keine Welt- oder Kanonenaktion.', parameters: [{ ...id, description: 'Projekt-ID, Kleinbuchstaben/Ziffern/_/-' }],
          requestBody: json({ type: 'object', required: ['baseVersion', 'plan'], properties: {
            baseVersion: { type: 'integer', minimum: 0, description: '0 bei Neuanlage; sonst aktuelle Version' }, dryRun: { type: 'boolean' },
            plan: { type: 'object', required: ['title', 'summary', 'status', 'worldOrigin'], properties: { title: { type: 'string', minLength: 1, maxLength: 160 }, summary: { type: 'string', maxLength: 4000 }, status: { enum: ['planning','existing'] }, kind: { type: 'string', description: 'Für bestehende Anlagen: blueprint_collection. Dann worldOrigin=null und aktive blueprintIds erforderlich; keine Bergfüllung.' }, blueprintIds: { type: 'array', minItems: 1, maxItems: 2000, uniqueItems: true, items: { type: 'string', minLength: 1, maxLength: 200 } }, worldOrigin: { type: ['array','null'], items:{type:'integer'},minItems:3,maxItems:3 }, rotationDegrees:{enum:[0,90,180,270]},site:{type:'object',properties:{status:{const:'planned'}}} }, additionalProperties: true }
          } }), responses: { ...ok, 400: { description: 'Ungültiger Plan' }, 409: { description: 'baseVersion ist veraltet' }, 413: { description: 'Max. 512 KiB' } }
        }
      },
      '/api/projects/{id}/stone/manifest': { get: { summary: 'Versionierter Bergplan: alle Steinabschnitte mit Weltanker, Größe und Geometrie-Obergrenze; noch keine Materialbestellung.', parameters: [id,{name:'version',in:'query',required:true,schema:{type:'integer'}}], responses:ok } },
      '/api/projects/{id}/stone/batch.zip': { get: { summary: 'ZIP-Paket mit bis zu 16 Stein-Schematics für einen Kanonenplatz. Dateinamen nennen Kxx; CSV und MANIFEST enthalten Anker, Materialmengen, Weltstand und ausgelassene Abschnitte. Leere und unbekannte Abschnitte werden berichtet, nicht als Luft exportiert. Keine Weltänderung.', parameters:[id,{name:'version',in:'query',required:true,schema:{type:'integer'}},{name:'cannon',in:'query',required:true,schema:{type:'string',pattern:'^K[0-9]{2}$'}},{name:'part',in:'query',schema:{type:'integer',minimum:1,default:1}}], responses:{...ok,400:{description:'Unbekannte Kanone oder ungültiges Paket'},409:{description:'Projekt oder gespeicherte Welt hat sich geändert'}} } },
      '/api/projects/erebor/stone/massif': {
        get:{summary:'Gespeicherte Vollstein-Pläne, bekannte Ausnahmen und aktuelle Kanonenaufträge.',responses:ok},
        post:{summary:'Cleanstone-Nacharbeiten aus der gespeicherten Welt veröffentlichen. Erst dryRun mit baseVersion, danach dieselbe baseVersion und die erhaltene preview. Bestehende Kanonenautomatik übernimmt erreichbare, freigegebene Pläne.',requestBody:{required:true,content:{'application/json':{schema:{type:'object',required:['baseVersion','dryRun'],properties:{baseVersion:{type:'integer'},dryRun:{type:'boolean'},preview:{type:'string'}}}}}},responses:{...ok,409:{description:'Veraltete Version oder Vorschau'}}}},
      '/api/projects/erebor/stone/massif/urnenpakete':{get:{summary:'Veröffentlichte Urnen-Sammelpläne (format=json für Liste und Downloads).',responses:ok},post:{summary:'Offene, unvergebene Urnen bündeln. dryRun, baseVersion und anschließend preview erforderlich.',responses:ok}},
      '/api/projects/erebor/stone/massif/plans':{get:{summary:'Filterbare Campus-Liste der Vollstein-Schematics mit Download, Kanone und Weltanker.',responses:ok}},
      '/api/projects/{id}/stone/prepared': {
        get: {summary:'Fertig auf dem Campus gespeicherte Steinpakete mit Dateiliste, Mengen und Erstellungs-/Weltstand lesen. Keine aktuelle Neuberechnung.',parameters:[id,{name:'version',in:'query',required:true,schema:{type:'integer'}}],responses:ok},
        post: {summary:'Steinpaket auf dem Server vorbereiten und unveränderlich speichern. Erst dryRun:true mit baseVersion,cannon,part; dann dryRun:false mit zurückgegebenem preview (5 Minuten gültig). Kein Dateitransfer zum Client, keine Minecraft-Aktion. Bereits gespeicherte Pakete bleiben erhalten.',parameters:[id,{name:'version',in:'query',required:true,schema:{type:'integer'}}],requestBody:json({type:'object',required:['baseVersion','dryRun','cannon','part'],properties:{baseVersion:{type:'integer'},dryRun:{type:'boolean'},cannon:{type:'string',pattern:'^K[0-9]{2}$'},part:{type:'integer',minimum:1},preview:{type:'string'}}}),responses:{...ok,409:{description:'Projekt-/Weltstand geändert oder Vorschau abgelaufen; dryRun wiederholen'}}}
      },
      '/api/projects/{id}/stone/prepared/{cannon}/{part}/{tile}.nbt': {get:{summary:'Einzelne fertige Schematic aus einem gespeicherten Projektpaket. Identische NBT-Bytes und Anker wie im ZIP; kein Neu-Export und keine Weltänderung.',parameters:[id,{name:'version',in:'query',required:true,schema:{type:'integer'}},{name:'cannon',in:'path',required:true,schema:{type:'string'}},{name:'part',in:'path',required:true,schema:{type:'integer'}},{name:'tile',in:'path',required:true,schema:{type:'string'}}],responses:{...ok,404:{description:'Schematic nicht im gespeicherten Paket'}}}},
      '/api/projects/{id}/stone/prepared/{cannon}/{part}.zip': {get:{summary:'Unveränderliches vorbereitetes Steinpaket herunterladen. Version, Kanone und Paketnummer entsprechen der Liste unter /stone/prepared.',parameters:[id,{name:'version',in:'query',required:true,schema:{type:'integer'}},{name:'cannon',in:'path',required:true,schema:{type:'string'}},{name:'part',in:'path',required:true,schema:{type:'integer'}}],responses:{...ok,404:{description:'Paket noch nicht vorbereitet'}}}},
      '/api/projects/{id}/stone/count': { get: { summary: 'Exakter Stein-Restbedarf je gespeicherter MCA-Region (maximal 512×512): Luft/Wasser, Bestand, Schutz und unbekannte Zellen getrennt. Keine Weltänderung. Nur stable=true auswerten; mehrere Regionen bilden keine atomare Gesamtaufnahme.', parameters:[id,{name:'version',in:'query',required:true,schema:{type:'integer'}},{name:'region',in:'query',required:true,schema:{type:'string',pattern:'^-?\\d+,-?\\d+$'},description:'MCA-Region rx,rz innerhalb der Berggrenzen; Weltblock x=rx*512,z=rz*512.'}], responses:ok } },
      '/api/projects/{id}/stone/{tile}.nbt': { get: { summary: 'Create-NBT für einen Bergabschnitt. Nur gespeicherte Luft/Wasser, keine festen Bestandsblöcke; Schutzräume bleiben frei. Keine Kanonenaktion. Header nennen Weltanker, Stein-/Wasseranzahl und SHA256.', parameters: [id,{name:'tile',in:'path',required:true,schema:{type:'string'}},{name:'version',in:'query',required:true,schema:{type:'integer'}}], responses:{...ok,409:{description:'Veraltete Version, unbekannte Chunks, währenddessen gespeicherte Welt oder Abschnitt bereits vollständig'}} } },
      '/api/me': { get: { summary: 'Wer bin ich (User, Token-Scope)', responses: ok } },
      '/api/atm-star': {
        get: {
          summary: 'ATM-Star-Fortschritt (18-Star-Ziel / Starry Bee) aus dem zuletzt gemeldeten ME-Bestand',
          description: 'Erfordert eine aktive Browser-Sitzung (Cookie; keine Bearer-Tokens, Cache-Control: private, no-store). Liefert Meilensteine (1 / 9 / 18 Stars), overallReadinessPct, Netherstern-Kompressions-Rollup (netherStarSummary), alle 13 Altar-Bauteile (parts/groups) inkl. craftableNow, Alternativen und Sonder-NBT-Anforderungen, craftableParts, closestPart, bottlenecks, shoppingList, sharedPools, Verlaufsdeltas/ETA (history) sowie starryBeeRoadmap. Ohne ME-Meldung ist stock null.',
          responses: {
            200: { description: 'ATM-Star-Plan als JSON' },
            401: { description: 'Browser-Sitzung erforderlich' },
          },
        },
      },
      '/api/status': { get: { summary: 'Gesamtstatus: Live-Snapshot, Edition, Fortschritt und Konflikte je Bauplan, Überlappungen', responses: ok } },
      '/api/events': { get: { summary: 'Authentifizierter SSE-Statuskanal', description: 'sync bei jeder Verbindung: vollständigen aktuellen Stand per REST laden. change: topics (blueprints, snapshots, cannons, stock, activity), optional cannons mit betroffenen Stationsnamen; ohne Namen alle Kanonen aktualisieren. heartbeat alle 15 Sekunden. auth beendet eine abgelaufene oder widerrufene Sitzung. Keine Ereigniswiederholung: Reconnect lädt den aktuellen Stand.', responses: { 200: { description: 'Offener Event-Stream', content: { 'text/event-stream': { schema: { type: 'string' } } } }, 401: { description: 'Anmeldung erforderlich' }, 429: { description: 'Zu viele offene Verbindungen' } } } },
      '/api/blueprints': {
        get: { summary: 'Alle aktuellen Baupläne', parameters: [{ name: 'archived', in: 'query', schema: { type: 'string', enum: ['1'] } }], responses: ok },
        post: {
          summary: 'Bauplan anlegen oder neue Version (JSON mit Base64-NBT)',
          requestBody: json({ type: 'object', required: ['fileName', 'nbtBase64'], properties: {
            fileName: { type: 'string', example: '40_Neues_Gebaeude.nbt' }, nbtBase64: { type: 'string' },
            origin: { type: 'array', items: { type: 'integer' }, minItems: 3, maxItems: 3, description: 'Pflicht bei neuem Bauplan' },
            name: { type: 'string' }, category: { type: 'string' }, description: { type: 'string' }, note: { type: 'string', description: 'Änderungsnotiz' },
            baseVersion: { type: 'integer', description: 'Version, auf der die Änderung basiert (Optimistic Locking)' } } }),
          responses: { 200: { description: 'Gespeichert (unchanged=true wenn identisch)' }, 409: { description: 'Bearbeitungskonflikt' }, 422: { description: 'NBT ungültig' } },
        },
      },
      '/api/blueprints.zip': { get: { summary: 'Alle aktuellen NBTs + manifest.json als ZIP', responses: ok } },
      '/api/blueprints/{id}': {
        get: { summary: 'Bauplan mit Versionen und Analyse gegen Live', parameters: [id], responses: ok },
        patch: { summary: 'Metadaten ändern; mit origin entsteht eine neue Version', parameters: [id],
          requestBody: json({ type: 'object', properties: { name: { type: 'string' }, category: { type: 'string' }, description: { type: 'string' }, origin: { type: 'array', items: { type: 'integer' } }, baseVersion: { type: 'integer' }, note: { type: 'string' } } }), responses: ok },
        delete: { summary: 'Bauplan archivieren (Versionen bleiben erhalten)', parameters: [id], responses: ok },
      },
      '/api/blueprints/{id}/nbt': {
        put: { summary: 'Neue Version als rohe NBT-Datei hochladen', parameters: [id,
          { name: 'baseVersion', in: 'query', schema: { type: 'integer' } }, { name: 'origin', in: 'query', schema: { type: 'string', example: '24,63,14' } },
          { name: 'note', in: 'query', schema: { type: 'string' } }, { name: 'fileName', in: 'query', schema: { type: 'string' } }, { name: 'name', in: 'query', schema: { type: 'string' } }],
        requestBody: { content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } } },
        responses: { 200: { description: 'Gespeichert' }, 409: { description: 'Bearbeitungskonflikt' } } },
      },
      '/api/blueprints/{id}/preview.png': { get: { summary: 'Isometrische PNG-Vorschau aus den Blöcken des Bauplans (640 × 400)', parameters: [id, { name: 'version', in: 'query', schema: { type: 'integer', minimum: 1 }, description: 'Ohne Angabe aktuelle Version; mit Angabe genau diese Revision' }], responses: { 200: { description: 'PNG; private Cache mit ETag', content: { 'image/png': { schema: { type: 'string', format: 'binary' } } } }, 304: { description: 'Vorschau unverändert' }, 503: { description: 'Vorschau konnte gerade nicht erzeugt werden' } } } },
      '/api/blueprints/{id}/download': { get: { summary: 'NBT herunterladen', parameters: [id, { name: 'version', in: 'query', schema: { type: 'integer' } }], responses: ok } },
      '/api/blueprints/{id}/versions/{version}/analysis': { get: { summary: 'Detailanalyse mit Beispielkoordinaten', parameters: [id, { name: 'version', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'snapshot', in: 'query', schema: { type: 'integer' } }], responses: ok } },
      '/api/blueprints/{id}/revert': { post: { summary: 'Alte Version als neue Version wiederherstellen', parameters: [id], requestBody: json({ type: 'object', required: ['version'], properties: { version: { type: 'integer' } } }), responses: ok } },
      '/api/blueprints/{id}/edits': {
        post: {
          summary: 'Bauplan blockgenau ändern (Operationen statt NBT-Upload). dryRun=true zeigt nur die Vorschau mit Analyse.',
          parameters: [id],
          requestBody: json({ type: 'object', required: ['edits'], properties: {
            edits: { type: 'array', items: { $ref: '#/components/schemas/EditOp' }, description: 'Werden der Reihe nach angewendet, max. 10.000 Operationen / 4 Mio. Zellen' },
            coords: { type: 'string', enum: ['local', 'world'], default: 'local', description: 'local = relativ zur Bauplan-Ecke (0,0,0), world = Weltkoordinaten' },
            grow: { type: 'boolean', description: 'Bauplan automatisch vergrößern, wenn Zellen außerhalb liegen (origin verschiebt sich ggf.)' },
            baseVersion: { type: 'integer', description: 'Pflicht ohne dryRun. Bei Abweichung 409.' },
            dryRun: { type: 'boolean' }, note: { type: 'string' }, name: { type: 'string' }, category: { type: 'string' }, description: { type: 'string' } } }),
          responses: { 200: { description: 'changes, warnings (z. B. unbekannte Blocknamen), origin, size, analysis gegen Live; ohne dryRun zusätzlich version' }, 400: { description: 'Ungültige Operation (Meldung nennt den Index)' }, 409: { description: 'Bearbeitungskonflikt (currentVersion im Body)' } },
        },
      },
      '/api/blueprints/new': {
        post: {
          summary: 'Neuen Bauplan aus Operationen anlegen',
          requestBody: json({ type: 'object', required: ['fileName', 'origin', 'size', 'edits'], properties: {
            fileName: { type: 'string', example: '40_Pavillon.nbt' }, origin: { type: 'array', items: { type: 'integer' } }, size: { type: 'array', items: { type: 'integer' } },
            edits: { type: 'array', items: { $ref: '#/components/schemas/EditOp' } }, coords: { type: 'string', enum: ['local', 'world'] }, grow: { type: 'boolean' },
            dryRun: { type: 'boolean' }, name: { type: 'string' }, category: { type: 'string' }, description: { type: 'string' }, note: { type: 'string' } } }),
          responses: { 200: { description: 'Wie /edits' }, 409: { description: 'Bauplan existiert schon' } },
        },
      },
      '/api/blueprints/{id}/blocks': { get: { summary: 'Alle Zellen als JSON: palette + blocks [x,y,z,paletteIndex,hasNbt?]. Nicht gelistete Zellen = structure_void (nicht anfassen).', parameters: [id,
        { name: 'version', in: 'query', schema: { type: 'integer' } }, { name: 'coords', in: 'query', schema: { type: 'string', enum: ['local', 'world'] } }], responses: ok } },
      '/api/blueprints/{id}/layers': { get: { summary: 'Bauplan als ASCII-Schichten (eine Y-Ebene pro Block, Legende) – gut lesbar für LLMs', parameters: [id,
        { name: 'y', in: 'query', schema: { type: 'string' }, description: 'Y oder Bereich "a..b"' }, { name: 'coords', in: 'query', schema: { type: 'string', enum: ['world', 'local'], default: 'world' } }, { name: 'version', in: 'query', schema: { type: 'integer' } }],
        responses: { 200: { description: 'text/plain' } } } },
      '/api/world/terrain': { get: { summary: 'Nur lesende Standortprüfung außerhalb der Campus-Aufnahme: Höhenstichproben und Block-Entities aus gespeicherten Overworld-Regionen. Fehlende Chunks sind unbekannt, nicht leer. Max. 1536 × 1536 Blöcke/40.000 Proben.', parameters: [
        { name: 'from', in: 'query', required: true, schema: { type: 'string' }, example: '-1564,-484' }, { name: 'to', in: 'query', required: true, schema: { type: 'string' }, example: '-365,715' },
        { name: 'step', in: 'query', description: 'Abstand der Proben. Minimum 4 ohne toY, sonst 1.', schema: { type: 'integer', minimum: 1, maximum: 64, default: 16 } }, { name: 'y', in: 'query', description: 'Zusätzliche Blockprobe auf dieser Höhe', schema: { type: 'integer', minimum: -64, maximum: 319, default: 87 } }, {name:'toY',in:'query',description:'Liest die Blockspalten von y bis einschließlich toY. Maximal 150.000 Blöcke.',schema:{type:'integer',minimum:-64,maximum:319}}], responses: { ...ok, 429: { description: 'Geländeabfrage läuft bereits' }, 503: { description: 'Welt nicht verfügbar oder Zeitlimit' } } } },
      '/api/world/blocks': { get: { summary: 'Echte Welt (Snapshot) in einem Quader: JSON oder ASCII-Schichten, inkl. Block-Entities. Max. 2 Mio. Zellen.', parameters: [
        { name: 'from', in: 'query', required: true, schema: { type: 'string' }, example: '100,64,-40' }, { name: 'to', in: 'query', required: true, schema: { type: 'string' }, example: '120,70,-20' },
        { name: 'format', in: 'query', schema: { type: 'string', enum: ['json', 'layers'] } }, { name: 'snapshot', in: 'query', schema: { type: 'integer' } }], responses: ok } },
      '/api/blueprints/{id}/materials': { get: { summary: 'Materialliste: was fehlt noch (als Items, mit Stacks/Shulker), was ist gebaut, was fällt beim Abriss an', parameters: [id, { name: 'snapshot', in: 'query', schema: { type: 'integer' }, description: 'Standard: aktueller Live-Snapshot' }, { name: 'format', in: 'query', schema: { type: 'string', enum: ['json', 'text', 'csv', 'html'] } },
        { name: 'all', in: 'query', schema: { type: 'boolean' }, description: 'auch komplett gebaute Items listen' }, { name: 'version', in: 'query', schema: { type: 'integer' } }], responses: ok } },
      '/api/materials': { get: { summary: 'Materialliste über mehrere Baupläne (items[].by = fehlende Anzahl je Bauplan)', parameters: [{ name: 'ids', in: 'query', schema: { type: 'string' }, description: 'Kommagetrennte Bauplan-IDs; ohne = alle' }, { name: 'category', in: 'query', schema: { type: 'string' } }, { name: 'snapshot', in: 'query', schema: { type: 'integer' }, description: 'Standard: aktueller Live-Snapshot' }, { name: 'format', in: 'query', schema: { type: 'string', enum: ['json', 'text', 'csv', 'html'] } }, { name: 'all', in: 'query', schema: { type: 'boolean' } }], responses: ok } },
      '/api/blueprints/{id}/remaining.nbt': { get: { summary: 'Rest-NBT: nur Zellen, die noch nicht stimmen. Gleiche Größe und origin wie der volle Bauplan, Rest bleibt unangetastet. Statistik im Header X-Campus-Remaining.', parameters: [id, { name: 'snapshot', in: 'query', schema: { type: 'integer' }, description: 'Standard: aktueller Live-Snapshot' }, { name: 'clear', in: 'query', schema: { type: 'boolean', default: false }, description: 'Luft-Zellen (Abriss) mitnehmen – nur für Vanilla-Strukturblöcke; die Schematicannon räumt in „Replace Solid with Empty“ sonst auch alle nicht enthaltenen Zellen' }, { name: 'skipBlocked', in: 'query', schema: { type: 'boolean', default: true }, description: 'Zellen mit Maschine/Block-Entity im Weg auslassen' }, { name: 'skipChanged', in: 'query', schema: { type: 'boolean', default: false }, description: 'Seit Planung geänderte Zellen auslassen' }], responses: ok } },
      '/api/remaining.zip': { get: { summary: 'Rest-NBTs mehrerer Baupläne als ZIP mit manifest.json (fertige Baupläne fehlen im ZIP)', parameters: [{ name: 'ids', in: 'query', schema: { type: 'string' }, description: 'Kommagetrennte Bauplan-IDs; ohne = alle' }, { name: 'category', in: 'query', schema: { type: 'string' } }, { name: 'snapshot', in: 'query', schema: { type: 'integer' }, description: 'Standard: aktueller Live-Snapshot' }, { name: 'clear', in: 'query', schema: { type: 'boolean', default: false }, description: 'Luft-Zellen (Abriss) mitnehmen – nur für Vanilla-Strukturblöcke; die Schematicannon räumt in „Replace Solid with Empty“ sonst auch alle nicht enthaltenen Zellen' }, { name: 'skipBlocked', in: 'query', schema: { type: 'boolean', default: true }, description: 'Zellen mit Maschine/Block-Entity im Weg auslassen' }, { name: 'skipChanged', in: 'query', schema: { type: 'boolean', default: false }, description: 'Seit Planung geänderte Zellen auslassen' }], responses: ok } },
      '/api/cannons': { get: { summary: 'Schematicannons am ME-System: Auftrag, Fortschritt, Optionen, Computerstatus und range (3D-Entfernung, Limit, geprüfte Bauplanversion, passende gebundene Kanonen mit Verfügbarkeit)', responses: ok } },
      '/api/cannons/{name}': {
        get: { summary: 'Eine Kanone mit blueprintChoices: nur freie, erreichbare aktuelle Baupläne mit baubarem Rest, Fortschritt und Weltabgleich-Zeitstempel', parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,40}$' }, description: 'Name der Kanone (wie am CC-Computer eingerichtet)' }], responses: ok },
        put: { summary: 'Bauplan zuweisen und/oder Optionen ändern (Schreib-Token). Neuer Bauplan oder neue Version = neuer Auftrag: der Computer gibt Reste zurück und zählt neu.', parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,40}$' }, description: 'Name der Kanone (wie am CC-Computer eingerichtet)' }],
          requestBody: json({ type: 'object', properties: { selection: { type: 'object', description: 'Web-Auswahl erneut auf Baubarkeit prüfen; version muss auch im Hauptobjekt stehen.', required: ['assignment','version'], properties: { assignment: {type:'integer'}, version: {type:'integer'} } }, blueprint: { type: ['string', 'null'] }, version: { type: ['integer', 'null'], description: 'Standard: aktuelle Version' },
            options: { type: 'object', properties: { paused: { type: 'boolean' }, bufferStacks: { type: 'integer', minimum: 1, maximum: 64 }, gunpowder: { type: 'integer', minimum: 0, maximum: 64 }, autoCraft: { type: 'boolean' }, craftBatch: { type: 'integer', minimum: 1, maximum: 4096 }, returnLeftovers: { type: 'boolean' }, skipBlocked: { type: 'boolean' } } },
            schematic: { type: 'object', description: 'Direkte Übergabe an Create 1.21.1-6.0.10 über die bestätigte Blockbindung und signierte Host-Brücke. Ziel ist der Bauplan-Ursprung; nur Oberwelt und Originalausrichtung.', properties: {
              enabled: { type: 'boolean', default: false },
              autoUpdate: { type: 'boolean', default: true }, replaceMode: { type: 'integer', enum: [0, 1, 2], default: 2 }, skipMissing: { type: 'boolean', default: false }, protectBlockEntities: { type: 'boolean', default: true }
            } } } }), responses: ok },
        delete: { summary: 'Kanone entfernen (Schreib-Token)', parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,40}$' }, description: 'Name der Kanone (wie am CC-Computer eingerichtet)' }], responses: ok },
      },
      '/api/cannons/{name}/transfer': { post: { parameters: [cannonName], summary: 'Auftrag auf eine freie gebundene Kanone in Reichweite verschieben (Browser-Admin). Beide Kanonen müssen live STOPPED, zurückgesetzt und ohne fliegende Blöcke sein. Ziel muss online sein. Bauplanversion, Ziel und Einstellungen bleiben erhalten; der Bau wird nicht gestartet.', requestBody: json({ type: 'object', required: ['target', 'sourceAssignment', 'targetAssignment', 'baseVersion'], properties: { target: { type: 'string' }, sourceAssignment: { type: 'integer' }, targetAssignment: { type: 'integer' }, baseVersion: { type: 'integer' } } }), responses: ok } },
      '/api/cannons/{name}/plan': { get: { summary: 'Für den CC-Computer (Station-Token): was in die Kiste soll, unterste Schicht zuerst (items[].minY), plus Optionen und Auftragsnummer. Unbekannte Namen werden angelegt.', parameters: [{ name: 'X-Campus-Feeder', in: 'header', schema: {type:'string'}, description:'Installierte Versorgerversion. Token-Abfragen ohne Reserveschutz erhalten einen pausierten Updateplan.' }, { name: 'name', in: 'path', required: true, schema: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,40}$' }, description: 'Name der Kanone (wie am CC-Computer eingerichtet)' }], responses: ok } },
      '/api/cannons/{name}/status': { post: { summary: 'Status des CC-Computers melden (Station-Token): state, computerId, chestSide, chest, delivered, shortages[]', parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,40}$' }, description: 'Name der Kanone (wie am CC-Computer eingerichtet)' }], requestBody: json({ type: 'object' }), responses: ok } },
      '/api/cannons/{name}/discover': { post: { parameters: [cannonName], summary: 'Kanonenposition über Computer-ID und angeschlossene Kiste automatisch erkennen und live prüfen (Browser-Admin). Startet keinen Bau.', requestBody: json({ type: 'object' }), responses: ok } },
      '/api/cannons/{name}/schematic/prepare': { post: { parameters: [cannonName], summary: 'Neuen festen Rest-Plan aus dem aktuellen Live-Snapshot vormerken (Browser-Admin). Die Brücke setzt ihn nur bei vollständig gestoppter Kanone ein.', requestBody: json({ type: 'object' }), responses: ok } },
      '/api/cannons/{name}/build': { post: { parameters: [cannonName], summary: 'Baubaren Bauplan wählen, vorbereiten und die Kanone starten (Browser-Admin)', description: 'Ein Aufruf ist genau eine bewusste Auswahl. Vor jeder Änderung müssen Auftragsnummer und Version stimmen und die Kanone muss live gestoppt und zurückgesetzt sein. Schlägt Vorbereiten oder Start fehl, nennt `stage` den Schritt; es gibt keinen automatischen Wiederholungsstart.', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['blueprint', 'version', 'assignment'], additionalProperties: false, properties: { blueprint: { type: 'string' }, version: { type: 'integer', minimum: 1 }, assignment: { type: 'integer' } } } } } } } },
      '/api/cannons/{name}/start': { post: { parameters: [cannonName], summary: 'Vorbereitete Kanone starten oder denselben pausierten Bau fortsetzen (Browser-Admin)', description: 'Prüft gebundene Position, Auftrag, Version, Reichweite, automatisch vorbereitetes Schematic, Dateihash, Ziel und Optionen live. Bewahrt Inventar und Baufortschritt. Abweichende oder unbekannte Zustände werden abgelehnt. Kein automatischer Reset.', requestBody: json({ type: 'object', required: ['assignment','version'], properties: { assignment: { type: 'integer', minimum: 1 }, version: { type: 'integer', minimum: 1 } } }), responses: { ...ok, 403: { description: 'Browser-Admin erforderlich' }, 409: { description: 'Auftrag geändert oder native Startprüfung abgelehnt' } } } },
      '/api/me/stock': {
        get: { summary: 'Zuletzt gemeldeter ME-Bestand (?items=1 mit Liste {item: [Menge, craftbar]})', parameters: [{ name: 'items', in: 'query', schema: { type: 'boolean' } }], responses: ok },
        post: { summary: 'ME-Bestand melden (Station-Token). items: [{name, count, craftable}] oder {name: count}', requestBody: json({ type: 'object', required: ['items'], properties: { source: { type: 'string' }, items: {} } }), responses: ok },
      },
      '/api/me/wanted': { get: { summary: 'Item-IDs, die der Campus noch braucht (plus Schießpulver) – nur diese meldet der Computer', responses: ok } },
      '/cc/install.lua': { get: { summary: 'Installer für den CC-Computer: wget run <url>/cc/install.lua (ohne Login, enthält keine Geheimnisse)', security: [], responses: ok } },
      '/api/viewer/scene': { get: { summary: 'Szene für den 3D-Viewer: Baupläne mit Status, Block-Stile, Orte', parameters: [{ name: 'snapshot', in: 'query', schema: { type: 'string' } }], responses: ok } },
      '/api/snapshots': {
        get: { summary: 'Snapshots der Welt (Live und Baselines)', responses: ok },
        post: { summary: 'Snapshot jetzt erzeugen (Schreib-Token)', requestBody: json({ type: 'object', properties: { source: { type: 'string', default: 'live' }, label: { type: 'string' }, force: { type: 'boolean' } } }), responses: ok },
      },
      '/api/snapshots/{id}/context.json': { get: { summary: 'Metadaten des Bestands (Palette, Format)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: ok } },
      '/api/snapshots/{id}/surfaces.bin.gz': { get: { summary: 'Sichtbare Bestandsflächen, uint16 LE: x,y,z,palette,faceMask', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: ok } },
      '/api/activity': { get: { summary: 'Änderungsprotokoll', parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' } }], responses: ok } },
    },
  };
}
