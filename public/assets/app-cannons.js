// Modular cannon live-card controller & alignment panel for /app#cannons.
// Extracted from app.js so live-sync updates and unit tests import cleanly without VM slicing.
import { esc } from './format.js?v=20261207-atm10-v1';

export function alignmentCard(c, { isAdmin = false } = {}) {
  const a = c.alignment || { state: 'disabled', message: 'Ausrichtung deaktiviert: keine bestätigte Blockbindung.' };
  const b = a.binding;
  const d = a.desired;
  const o = a.observed;
  return `<details class="c-accordion alignment" data-section="binding"><summary>Erweitert: Position und Ausrichtung</summary>
    <div class="c-accordion-body">
    <p class="${a.state === 'aligned' ? 'muted' : 'warn'}">${esc(a.message)}</p>
    ${b ? `<p>Block: <span class="c-mono">${esc(b.dimension)} ${esc(b.x)} ${esc(b.y)} ${esc(b.z)}</span> · Owner ${esc(b.owner)}</p>` : ''}
    ${d ? `<p>Soll: <span class="c-mono">${esc(d.file)}</span> · v${esc(d.version)} · Anker <span class="c-mono">${esc(d.anchor.join(' '))}</span> · Rotation none / Spiegelung none<br><small class="c-mono">SHA256 ${esc(d.sha256)}</small></p>` : ''}
    ${o ? `<p>Ist (Live): ${esc(o.state)} · AmountPlaced ${esc(o.amountPlaced)} · Datei <span class="c-mono">${esc(o.components?.['create:schematic_file'])}</span> · Owner ${esc(o.components?.['create:schematic_owner'])}<br>Anker ${esc(o.components?.['create:schematic_anchor']?.join(' '))} · Rotation ${esc(o.components?.['create:schematic_rotation'])} · Spiegelung ${esc(o.components?.['create:schematic_mirror'])}<br>Printer-Anker ${esc(o.printer?.Anchor?.join(' ') || 'kein Cache-Anker')}<br><small class="c-mono">Live-Dateihash ${esc(o.fileHash || 'Datei fehlt / nicht prüfbar')}</small></p>` : ''}
    <p class="c-footnote">Die Prüfung sperrt nur die Campus-Materialfreigabe. Die native Create-GUI und vorhandener Kisteninhalt bleiben nutzbar. Während Apply die Kanone nicht im Spiel bedienen.</p>
    ${isAdmin ? `<p>Die Position wird normalerweise automatisch erkannt. Nur wenn das scheitert, hier den Kanonenblock angeben, prüfen und ausdrücklich binden. Beispiel (nicht vorausgefüllt): minecraft:overworld 94 64 21, Owner Campus. Die Prüfung schreibt nichts in die Welt.</p>
      <div class="c-row bind-grid"><label class="c-field"><span class="c-field-label">Dimension</span><select class="c-select" data-bind="dimension">${['minecraft:overworld', 'minecraft:the_nether', 'minecraft:the_end'].map(dim => `<option${b?.dimension === dim ? ' selected' : ''}>${dim}</option>`).join('')}</select></label>${['x', 'y', 'z'].map(k => `<label class="c-field"><span class="c-field-label">${k.toUpperCase()}</span><input class="c-input" data-bind="${k}" type="number" step="1" value="${esc(b?.[k] ?? '')}" required></label>`).join('')}<label class="c-field"><span class="c-field-label">Schematic-Owner</span><input class="c-input" data-bind="owner" value="${esc(b?.owner ?? '')}" autocomplete="off" maxlength="16" required></label></div>
      <div class="c-row" style="margin-top:10px"><button type="button" class="c-btn c-btn--sm" data-act="alignment-probe">Block prüfen / Bindung bestätigen</button><button type="button" class="c-btn c-btn--sm c-btn--ghost" data-act="binding-reset">Eingaben verwerfen</button>${b ? '<button type="button" class="c-btn c-btn--sm c-btn--tech" data-act="alignment-apply">Nach Stop/Reset: Ausrichtung anwenden</button>' : ''}</div>
      <p class="c-footnote">Bindung braucht einen aktuellen Feeder mit frischer Statusmeldung. Anwenden nur bei gestoppter, zurückgesetzter Kanone (AmountPlaced 0, AmountToPlace 0, kein Printer-Cache); es gibt keinen automatischen Reset. Ohne Automatik die gewählte NBT-Version am Schematic Table hochladen und einlegen. Ein Bauplanwechsel wartet bei laufender Kanone auf einen sicheren Stopp.</p>` : ''}
    </div>
  </details>`;
}

export function createCannonController({
  api,
  listEl,
  isAdmin,
  isErebor = () => false,
  documentImpl = globalThis.document,
  cannonPicker,
  updateCannonPicker,
  updateCannonLive,
  renderCannon,
  renderFleetIssues,
  alignmentHtmlFor = c => alignmentCard(c, { isAdmin: isAdmin() }),
  ago,
  refreshQueue,
  onEmpty = () => {},
  onInstallHint = () => {},
}) {
  let cannonLoad = null;
  let cannonRevision = 0;
  let cannonReadSequence = 0;
  const baseline = new Map();
  const latest = new Map();
  const pending = new Map();
  const paintSequence = new Map();
  const busy = new Set();

  const cardOf = name => [...listEl.querySelectorAll('[data-cannon]')].find(
    el => el.dataset.cannon.toLowerCase() === name.toLowerCase(),
  );
  const cardProtected = (name, card = cardOf(name)) =>
    busy.has(card?.dataset.cannon || name) ||
    !!(card && (card.dataset.bindingDirty || card.querySelector('form[data-dirty]') || card.contains(documentImpl.activeElement)));

  function parentContainer() {
    if (!listEl.querySelector('.cannons')) listEl.innerHTML = '<div class="cannons"></div>';
    return listEl.querySelector('.cannons');
  }

  function renderCard(c, sequence) {
    const key = c.name.toLowerCase();
    if ((paintSequence.get(key) || 0) > sequence) return true;
    const old = cardOf(c.name);
    latest.set(c.name, c);
    paintSequence.set(key, sequence);
    cannonPicker?.update(c);
    if (old && cardProtected(c.name, old)) {
      const base = baseline.get(c.name);
      updateCannonPicker(old, c);
      updateCannonLive(old, c, {
        isAdmin: isAdmin(),
        busy: busy.has(c.name),
        sameAssignment: base?.assignment === c.assignment,
      });
      pending.set(c.name, { c, sequence });
      return true;
    }
    const template = documentImpl.createElement('template');
    template.innerHTML = renderCannon(c, {
      isAdmin: isAdmin(),
      alignmentHtml: alignmentHtmlFor(c),
      ago,
    });
    const next = template.content.firstElementChild;
    if (old) {
      old.querySelectorAll('details[data-section]').forEach(d => {
        const matching = [...next.querySelectorAll('details[data-section]')].find(n => n.dataset.section === d.dataset.section);
        if (matching) matching.open = d.open;
      });
      old.replaceWith(next);
    } else {
      const parent = parentContainer();
      parent.querySelector('.empty-cannons')?.remove();
      parent.append(next);
    }
    baseline.set(c.name, c);
    pending.delete(c.name);
    paintSequence.set(key, sequence);
    return true;
  }

  function removeCard(name, sequence) {
    const key = name.toLowerCase();
    if ((paintSequence.get(key) || 0) > sequence) return true;
    paintSequence.set(key, sequence);
    if (cardProtected(name)) {
      pending.set(name, { c: null, sequence });
      return true;
    }
    const old = cardOf(name);
    baseline.delete(old?.dataset.cannon || name);
    old?.remove();
    latest.delete(old?.dataset.cannon || name);
    pending.delete(name);
    paintSequence.set(key, sequence);
    const parent = parentContainer();
    if (!parent.querySelector('[data-cannon]')) {
      parent.innerHTML = '<p class="muted empty-cannons">Noch keine Kanone gemeldet. Sobald ein Computer das Script startet, erscheint er hier.</p>';
      onEmpty();
    }
    return true;
  }

  function flushPending() {
    for (const [name, { c, sequence }] of pending) {
      if (cardProtected(name)) continue;
      if (c) renderCard(c, sequence);
      else removeCard(name, sequence);
    }
  }

  async function refreshAll({ fresh = false } = {}) {
    const revision = cannonRevision;
    const sequence = ++cannonReadSequence;
    const url = fresh ? '/api/cannons?fresh=1' : '/api/cannons';
    let list;
    try {
      list = await api(url);
    } catch (error) {
      let faults = documentImpl.getElementById?.('fleet-connection-faults');
      if (!faults) {
        faults = documentImpl.createElement('section');
        faults.id = 'fleet-connection-faults';
        parentContainer().before?.(faults);
      }
      faults.innerHTML = '<p class="notice error c-notice c-notice--danger" role="status">Verbindung zur Status-API unterbrochen. Angezeigte Stationsdaten sind nicht live; Stromzustand unbekannt.</p>';
      for (const card of parentContainer().querySelectorAll('[data-cannon]')) {
        const slot = card.querySelector('[data-connection-faults]');
        if (slot) slot.innerHTML = faults.innerHTML;
      }
      throw error;
    }
    if (revision !== cannonRevision) return false;
    onInstallHint();
    if (!list.length) onEmpty();
    const parent = parentContainer();
    let faults = documentImpl.getElementById?.('fleet-connection-faults');
    if (!faults) {
      faults = documentImpl.createElement('section');
      faults.id = 'fleet-connection-faults';
      parent.before?.(faults);
    }
    faults.innerHTML = isErebor() ? '' : renderFleetIssues(list);
    for (const c of list) {
      if (!renderCard(c, sequence)) refreshQueue?.request('cannon:' + c.name);
    }
    for (const old of [...parent.querySelectorAll('[data-cannon]')]) {
      if (!list.some(c => c.name === old.dataset.cannon) && !removeCard(old.dataset.cannon, sequence)) {
        refreshQueue?.request('cannon:' + old.dataset.cannon);
      }
    }
    if (!parent.querySelector('[data-cannon]')) {
      parent.innerHTML = '<p class="muted empty-cannons">Noch keine Kanone gemeldet. Sobald ein Computer das Script startet, erscheint er hier.</p>';
    }
    return true;
  }

  async function refreshOne(name, { fresh = false } = {}) {
    if (cannonLoad) await cannonLoad;
    const revision = cannonRevision;
    const sequence = ++cannonReadSequence;
    const url = '/api/cannons/' + encodeURIComponent(name) + (fresh ? '?fresh=1' : '');
    try {
      const c = await api(url);
      return revision === cannonRevision && renderCard(c, sequence);
    } catch (error) {
      if (error.status === 404 && revision === cannonRevision) return removeCard(name, sequence);
      throw error;
    }
  }

  return {
    baseline,
    latest,
    pending,
    busy,
    cardOf,
    cardProtected,
    bumpRevision() { cannonRevision++; },
    setLoad(promise) { cannonLoad = promise; },
    getLoad() { return cannonLoad; },
    dirty() { return !!documentImpl.querySelector?.('.cannon form[data-dirty], .cannon[data-binding-dirty]'); },
    renderCard,
    removeCard,
    flushPending,
    refreshAll,
    refreshOne,
  };
}
